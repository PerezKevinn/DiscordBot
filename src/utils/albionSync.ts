/**
 * Roles automáticos de los vinculados de Albion: los da al verificar un vínculo, los quita al
 * desvincular y los revisa periódicamente según el gremio y la alianza de cada personaje.
 *
 * Revisión de un servidor:
 *  1. Pide la lista de miembros de cada gremio configurado (una petición por gremio, no por jugador).
 *  2. Pide la lista de gremios de cada alianza configurada.
 *  3. Los vinculados que no salen en esas listas se consultan uno a uno, como mucho
 *     MAX_PLAYER_LOOKUPS por revisión y empezando por los consultados hace más tiempo.
 *  4. Aplica los cambios con planRoleChanges: dar es inmediato y quitar necesita dos revisiones
 *     confirmadas seguidas. Si una revisión quitaría demasiados roles de golpe, no quita ninguno y
 *     avisa en el canal de registro.
 *
 * Todas las peticiones a la API van por la cola en segundo plano del cliente (src/utils/albion.ts).
 * Los servidores se revisan de uno en uno.
 */
import { ChannelType, Client, DiscordAPIError, EmbedBuilder, Guild, GuildMember, MessageCreateOptions, PermissionFlagsBits } from 'discord.js';
import { AlbionSettings, GuildConfig } from '../types/ping';
import { AlbionServer, getAllianceInfo, getGuildMembers, getPlayerStatus, PlayerStatus } from './albion';
import {
  AlbionLink,
  albionSettings,
  deleteLink,
  desiredRoleIds,
  getLink,
  listLinks,
  looksTruncated,
  MemberState,
  planRoleChanges,
  removalLimit,
  saveLink,
  saveLinks,
  saveSyncState,
  SyncSummary,
  syncState,
} from './albionLinks';
import { ConfigManager } from './configManager';
import { getLimits } from './plans';
import { reportError } from './alerts';
import { dangerousRoleText, isDangerousRole, splitGrantable } from './roleSafety';

const TICK_MS = 5 * 60 * 1000;
// Primera revisión unos minutos después de arrancar, cuando Discord ya entregó los servidores.
const FIRST_TICK_MS = 3 * 60 * 1000;
/** Consultas de jugadores sueltos por revisión (los que no salen en las listas de miembros). */
export const MAX_PLAYER_LOOKUPS = 40;
/** Tiempo mínimo entre dos revisiones manuales desde el panel. */
export const MANUAL_SYNC_COOLDOWN_MS = 10 * 60 * 1000;
const UNKNOWN_MEMBER = 10007;
/** Tope de Discord al pedir miembros por ids. */
const MEMBERS_PER_REQUEST = 100;

/** Reglas que se aplican según el plan: las primeras que caben en el límite. */
export function activeRules(config: GuildConfig) {
  return albionSettings(config).rules.slice(0, getLimits(config).albionRoleRules);
}

/** Roles que gestiona el bot en el servidor: los de las reglas activas y el de vinculado. */
function managedRoles(config: GuildConfig): Set<string> {
  const s = albionSettings(config);
  const out = new Set(activeRules(config).map((r) => r.roleId));
  if (s.linkedRoleId) out.add(s.linkedRoleId);
  return out;
}

/**
 * Problemas de permisos para dar los roles configurados, en texto para el panel. Lista vacía si
 * está todo bien.
 */
export function albionRoleIssues(guild: Guild, settings: AlbionSettings): string[] {
  const me = guild.members.me;
  if (!me) return [];
  const issues: string[] = [];
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) issues.push('Al bot le falta el permiso Gestionar roles.');
  if (settings.setNickname && !me.permissions.has(PermissionFlagsBits.ManageNicknames)) issues.push('Al bot le falta el permiso Gestionar apodos.');
  const ids = new Set([...settings.rules.map((r) => r.roleId), ...(settings.linkedRoleId ? [settings.linkedRoleId] : [])]);
  for (const id of ids) {
    const role = guild.roles.cache.get(id);
    if (!role) issues.push('Uno de los roles configurados ya no existe.');
    else if (isDangerousRole(role)) issues.push(dangerousRoleText(role.name));
    else if (role.position >= me.roles.highest.position) issues.push(`El rol «${role.name}» está por encima del rol del bot: súbelo en Ajustes del servidor > Roles.`);
  }
  if (settings.logChannelId) {
    const ch = guild.channels.cache.get(settings.logChannelId);
    if (!ch) issues.push('El canal de registro ya no existe.');
    else if (!ch.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      issues.push(`El bot no puede escribir en #${ch.name}.`);
    }
  }
  return issues;
}

/** Envía un mensaje al canal de registro del vínculo, si hay. Devuelve el mensaje o null. */
export async function postAlbionLog(client: Client, config: GuildConfig, payload: MessageCreateOptions) {
  const id = albionSettings(config).logChannelId;
  if (!id) return null;
  const channel = await client.channels.fetch(id).catch(() => null);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) return null;
  return channel.send({ allowedMentions: { parse: [] }, ...payload }).catch(() => null);
}

async function fetchMember(guild: Guild, userId: string): Promise<GuildMember | 'gone' | null> {
  try {
    // force: sin el intent de miembros, la caché no se entera de los cambios de roles.
    return await guild.members.fetch({ user: userId, force: true });
  } catch (err) {
    if (err instanceof DiscordAPIError && err.code === UNKNOWN_MEMBER) return 'gone';
    return null;
  }
}

/**
 * Miembros de varios usuarios, pedidos a Discord de 100 en 100 (por ids no hace falta el intent de
 * miembros). Los que no vienen en el lote, o todos si falla, se consultan uno a uno: así un fallo de
 * Discord no se confunde con que el usuario se fue.
 */
async function fetchMembers(guild: Guild, userIds: string[]): Promise<Map<string, GuildMember | 'gone' | null>> {
  const out = new Map<string, GuildMember | 'gone' | null>();
  for (let i = 0; i < userIds.length; i += MEMBERS_PER_REQUEST) {
    const ids = userIds.slice(i, i + MEMBERS_PER_REQUEST);
    const found = await guild.members.fetch({ user: ids, time: 30_000 }).catch(() => null);
    for (const id of ids) out.set(id, found?.get(id) ?? (await fetchMember(guild, id)));
  }
  return out;
}

// Ids de los gremios de cada alianza de las reglas. Si una falla, no aparece en el mapa.
async function allianceGuildMap(server: AlbionServer, config: GuildConfig, background: boolean): Promise<Map<string, Set<string>>> {
  const map = new Map<string, Set<string>>();
  const ids = [...new Set(activeRules(config).filter((r) => r.kind === 'alliance').map((r) => r.albionId))];
  for (const id of ids) {
    const a = await getAllianceInfo(server, id, { background }).catch(() => null);
    if (a) map.set(id, new Set(a.guildIds));
  }
  return map;
}

function applyStatus(link: AlbionLink, st: PlayerStatus, now: number) {
  link.name = st.name || link.name;
  link.guildId = st.guildId;
  link.guildName = st.guildName;
  link.allianceId = st.allianceId;
  link.allianceTag = st.allianceTag;
  link.checkedAt = now;
}

/**
 * Da al miembro los roles que le tocan según el estado actual de su personaje, consultado al
 * momento. Solo da roles: quitar es cosa de la revisión periódica o de unlinkMember. Guarda el
 * gremio visto en el vínculo.
 * @returns problemas para mostrar al oficial o al jugador (lista vacía si todo fue bien).
 */
export async function grantLinkRoles(guild: Guild, config: GuildConfig, link: AlbionLink): Promise<string[]> {
  const s = albionSettings(config);
  const problems: string[] = [];
  const member = await fetchMember(guild, link.userId);
  if (!member || member === 'gone') return ['El usuario ya no está en el servidor.'];

  const st = await getPlayerStatus(link.server, link.playerId, { fresh: true }).catch(() => null);
  if (st) {
    applyStatus(link, st, Date.now());
    saveLink(guild.id, link);
  } else {
    problems.push('No pude consultar su gremio ahora; los roles de gremio llegarán en la próxima revisión.');
  }
  const desired = desiredRoleIds(activeRules(config), { guildId: link.guildId, allianceId: link.allianceId }, await allianceGuildMap(link.server, config, false));
  if (s.linkedRoleId) desired.add(s.linkedRoleId);
  const grant = splitGrantable(guild, [...desired].filter((r) => !member.roles.cache.has(r)));
  problems.push(...grant.problems);
  const add = grant.ok;
  if (add.length) await member.roles.add(add, `Vínculo de Albion: ${link.name}`).catch(() => problems.push('No pude dar los roles (revisa que el rol del bot esté por encima).'));
  if (s.setNickname && member.nickname !== link.name) {
    await member.setNickname(link.name, 'Nombre del personaje de Albion').catch(() => problems.push('No pude cambiar el apodo (el dueño del servidor y los roles por encima del bot no se pueden cambiar).'));
  }
  return problems;
}

/**
 * Borra el vínculo de un usuario y le quita los roles que gestiona el bot.
 * @returns el vínculo borrado, o undefined si no tenía.
 */
export async function unlinkMember(guild: Guild, config: GuildConfig, userId: string, reason: string): Promise<AlbionLink | undefined> {
  const link = deleteLink(guild.id, userId);
  if (!link) return undefined;
  const member = await fetchMember(guild, userId);
  if (member && member !== 'gone') {
    const remove = [...managedRoles(config)].filter((r) => member.roles.cache.has(r));
    if (remove.length) await member.roles.remove(remove, reason).catch(() => null);
  }
  return link;
}

// ---------- Revisión periódica ----------

let running = false;

/**
 * Revisa los roles de todos los vinculados verificados de un servidor. No lanza: los fallos de la
 * API o de Discord se anotan en problems y no quitan roles.
 * @param opts.allowMassRemoval quitar aunque se pase del tope (lo confirma un oficial desde el panel).
 */
export async function syncGuildRoles(client: Client, guildId: string, opts: { allowMassRemoval?: boolean } = {}): Promise<SyncSummary> {
  const now = Date.now();
  const summary: SyncSummary = { at: now, checked: 0, added: 0, removed: 0, held: 0, left: 0, problems: [] };
  const guild = client.guilds.cache.get(guildId);
  const config = ConfigManager.peekConfig(guildId);
  if (!guild || !config) return summary;
  const s = albionSettings(config);
  const links = listLinks(guildId).filter((l) => l.status === 'verified');
  const managed = managedRoles(config);
  if (!s.enabled || links.length === 0 || managed.size === 0) {
    saveSyncState(guildId, summary, {});
    return summary;
  }

  // Cada servidor de Discord juega en un servidor de Albion, pero un vínculo puede ser de otro:
  // las reglas se buscan en el servidor por defecto y los demás se consultan uno a uno.
  const server = s.server;
  const rules = activeRules(config);
  const prevCounts = syncState(guildId).guildCounts;
  const counts: Record<string, number> = {};

  // 1. Miembros de los gremios configurados.
  const known = new Map<string, PlayerStatus>();
  let allGuildListsOk = true;
  for (const gid of [...new Set(rules.filter((r) => r.kind === 'guild').map((r) => r.albionId))]) {
    const members = await getGuildMembers(server, gid).catch(() => undefined);
    if (!members || looksTruncated(members.length, prevCounts[gid])) {
      allGuildListsOk = false;
      const name = rules.find((r) => r.albionId === gid)?.name ?? gid;
      summary.problems.push(members ? `La lista de miembros de ${name} llegó incompleta; no se quitó ningún rol de ese gremio.` : `No pude leer los miembros de ${name}.`);
      continue;
    }
    counts[gid] = members.length;
    for (const m of members) known.set(m.id, m);
  }

  // 2. Gremios de las alianzas configuradas.
  const allianceIds = [...new Set(rules.filter((r) => r.kind === 'alliance').map((r) => r.albionId))];
  const allianceGuilds = await allianceGuildMap(server, config, true);
  const allAlliancesOk = allianceIds.every((id) => allianceGuilds.has(id));
  if (!allAlliancesOk) summary.problems.push('No pude leer una de las alianzas configuradas; no se quitó ningún rol de alianza.');

  // 3. Estado de cada vinculado. confident: los datos son de esta revisión y fiables.
  const confidentOf = new Map<string, boolean>();
  // Estado con el que se calculan los roles si no es el guardado en el vínculo.
  const stateOf = new Map<string, MemberState>();
  const pending = links
    .filter((l) => !(l.server === server && known.has(l.playerId)))
    .sort((a, b) => (a.checkedAt ?? 0) - (b.checkedAt ?? 0));
  let lookups = 0;
  for (const l of pending) {
    if (lookups >= MAX_PLAYER_LOOKUPS) break;
    lookups++;
    const st = await getPlayerStatus(l.server, l.playerId, { background: true }).catch(() => undefined);
    if (st) {
      applyStatus(l, st, now);
      confidentOf.set(l.userId, l.server === server ? allAlliancesOk : false);
    }
  }
  for (const l of links) {
    const st = l.server === server ? known.get(l.playerId) : undefined;
    if (st) {
      applyStatus(l, st, now);
      confidentOf.set(l.userId, allAlliancesOk);
    } else if (!confidentOf.has(l.userId)) {
      // No se consultó (tope de consultas o fallo). Si todas las listas de gremios están bien y no
      // hay reglas de alianza, no estar en ninguna basta para saber que no le toca ningún rol,
      // aunque el gremio guardado en el vínculo sea de una revisión anterior.
      const absent = l.server === server && allGuildListsOk && allianceIds.length === 0;
      confidentOf.set(l.userId, absent);
      if (absent) stateOf.set(l.userId, {});
    }
  }

  // 4. Plan de cambios por miembro.
  const plans: Array<{ link: AlbionLink; member: GuildMember; add: string[]; remove: string[] }> = [];
  const gone: string[] = [];
  const members = await fetchMembers(guild, links.map((l) => l.userId));
  for (const l of links) {
    const member = members.get(l.userId);
    if (member === 'gone') {
      gone.push(l.userId);
      continue;
    }
    if (!member) continue;
    summary.checked++;
    const desired = desiredRoleIds(rules, stateOf.get(l.userId) ?? { guildId: l.guildId, allianceId: l.allianceId }, allianceGuilds);
    if (s.linkedRoleId) desired.add(s.linkedRoleId);
    const held = new Set([...managed].filter((r) => member.roles.cache.has(r)));
    const plan = planRoleChanges(managed, desired, held, l.misses, confidentOf.get(l.userId) ?? false);
    l.misses = Object.keys(plan.misses).length ? plan.misses : undefined;
    plans.push({ link: l, member, add: splitGrantable(guild, plan.add).ok, remove: plan.remove });
  }

  const totalRemovals = plans.reduce((n, p) => n + p.remove.length, 0);
  const holdRemovals = !opts.allowMassRemoval && totalRemovals > removalLimit(links.length);
  if (holdRemovals) {
    summary.held = totalRemovals;
    summary.problems.push(`Se iban a quitar ${totalRemovals} roles de golpe y se retuvieron por si es un fallo de la API. Revísalo en el panel.`);
  }

  for (const p of plans) {
    if (p.add.length) {
      const ok = await p.member.roles.add(p.add, 'Revisión de vínculos de Albion').then(() => true, () => false);
      if (ok) summary.added += p.add.length;
      else summary.problems.push(`No pude dar roles a ${p.link.userName}.`);
    }
    if (p.remove.length && !holdRemovals) {
      const ok = await p.member.roles.remove(p.remove, `Ya no está en el gremio o la alianza en Albion (${p.link.name})`).then(() => true, () => false);
      if (ok) {
        summary.removed += p.remove.length;
        p.link.misses = undefined;
      } else {
        summary.problems.push(`No pude quitar roles a ${p.link.userName}.`);
      }
    }
  }

  saveLinks(guildId, links);
  for (const userId of gone) deleteLink(guildId, userId);
  summary.left = gone.length;
  saveSyncState(guildId, summary, counts);

  if (summary.removed || summary.held) {
    const lines = plans
      .filter((p) => p.remove.length)
      .slice(0, 20)
      .map((p) => `• <@${p.link.userId}> (**${p.link.name}**${p.link.guildName ? ` · ahora en ${p.link.guildName}` : ' · sin gremio'}): ${p.remove.map((r) => `<@&${r}>`).join(' ')}`);
    await postAlbionLog(client, config, {
      embeds: [
        new EmbedBuilder()
          .setColor(holdRemovals ? 0xe67e22 : 0x95a5a6)
          .setTitle(holdRemovals ? '⚠️ Retirada de roles retenida' : '🔄 Roles de Albion quitados')
          .setDescription(
            `${holdRemovals ? `Se iban a quitar **${totalRemovals}** roles de golpe. Puede ser un fallo de la API de Albion, así que no se quitó ninguno. Si es correcto, pulsa **Revisar ahora** en el panel y confirma.\n\n` : ''}${lines.join('\n')}`.slice(0, 4000)
          ),
      ],
    });
  }
  return summary;
}

/** Revisa los servidores cuya última revisión es más antigua que el intervalo de su plan. */
async function tick(client: Client) {
  if (running) return;
  running = true;
  try {
    for (const guildId of client.guilds.cache.keys()) {
      const config = ConfigManager.peekConfig(guildId);
      if (!config?.albion?.enabled) continue;
      const every = getLimits(config).albionSyncHours * 60 * 60 * 1000;
      const last = syncState(guildId).lastAt ?? 0;
      if (Date.now() - last < every) continue;
      try {
        await syncGuildRoles(client, guildId);
      } catch (err) {
        void reportError(`Revisión de roles de Albion (${guildId})`, err);
      }
    }
  } finally {
    running = false;
  }
}

/**
 * Revisión manual desde el panel. Lanza un Error con el motivo si hay otra en curso o si la
 * anterior fue hace menos de MANUAL_SYNC_COOLDOWN_MS (salvo para confirmar una retirada retenida).
 */
export async function syncNow(client: Client, guildId: string, allowMassRemoval: boolean): Promise<SyncSummary> {
  if (running) throw new Error('Hay una revisión en curso. Prueba en unos minutos.');
  const last = syncState(guildId).last;
  if (!allowMassRemoval && last && Date.now() - last.at < MANUAL_SYNC_COOLDOWN_MS) {
    throw new Error('La última revisión fue hace menos de 10 minutos.');
  }
  running = true;
  try {
    return await syncGuildRoles(client, guildId, { allowMassRemoval });
  } finally {
    running = false;
  }
}

/** Arranca la revisión periódica de roles. */
export function startAlbionSync(client: Client) {
  const run = () => void tick(client).catch((err) => reportError('Revisión de roles de Albion', err));
  setTimeout(run, FIRST_TICK_MS).unref();
  setInterval(run, TICK_MS).unref();
}

/** Indica si el usuario tiene un vínculo verificado en el servidor. */
export function isVerifiedLink(guildId: string, userId: string): boolean {
  return getLink(guildId, userId)?.status === 'verified';
}
