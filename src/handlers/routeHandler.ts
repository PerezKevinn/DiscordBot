/**
 * /ruta: rutas por el mapa de Albion con los portales de los Caminos de Avalon que registra el
 * gremio (ver utils/routes.ts).
 *
 *   /ruta buscar desde hasta [evitar_peligro] [publicar]  calcula la ruta con menos saltos
 *   /ruta portal desde hasta tiempo                       registra un portal y cuándo se cierra
 *   /ruta quitar portal                                   quita un portal mal registrado
 *   /ruta portales                                        lista los portales activos
 *   /ruta configurar [canal] [rol] [ho]                   ajustes (Gestionar servidor)
 *
 * En el canal fijo el bot mantiene un tablero con los portales activos, que se actualiza al
 * registrar o quitar uno y cada pocos minutos, y las rutas publicadas se marcan como caducadas
 * cuando se cierra su primer portal.
 */
import {
  ActionRowBuilder,
  AutocompleteInteraction,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ModalBuilder,
  ModalSubmitInteraction,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  escapeMarkdown,
  GuildMember,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import { GuildConfig, RouteSettings } from '../types/ping';
import { ConfigManager } from '../utils/configManager';
import { baseEmbed, UI_COLORS } from '../utils/ui';
import { allZones, resolveZone, searchZones, Zone, zoneById, zoneLabel } from '../data/zones';
import {
  activeConnections,
  addConnection,
  Connection,
  findRoute,
  getBoard,
  guildsWithRoutes,
  matchesTarget,
  parseDuration,
  parsePortalLines,
  removeConnection,
  Route,
  setBoard,
  SPECIAL_TARGETS,
  SpecialTarget,
  takeExpiredPublished,
  trackPublished,
} from '../utils/routes';

const BOARD_EVERY_MS = 3 * 60 * 1000;
/** Pasos que se muestran de una ruta antes de resumir la parte del medio. */
const MAX_STEP_LINES = 30;
const ts = (ms: number) => `<t:${Math.floor(ms / 1000)}:R>`;

/** Ajustes de rutas del servidor (vacíos si nunca se configuraron). */
export function routeSettings(config: GuildConfig): RouteSettings {
  return config.routes ?? {};
}

function canEdit(interaction: ChatInputCommandInteraction | AutocompleteInteraction | ButtonInteraction | ModalSubmitInteraction, s: RouteSettings): boolean {
  if (!s.editorRoleId) return true;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  const member = interaction.member;
  if (member instanceof GuildMember) return member.roles.cache.has(s.editorRoleId);
  return Array.isArray(member?.roles) && member.roles.includes(s.editorRoleId);
}

// ---------- Texto ----------

/** Líneas de una ruta: cada zona por la que se pasa, con el portal por el que se llega. */
export function routeLines(origin: string, route: Route): string[] {
  const zone = (id: string) => zoneById(id);
  const label = (id: string) => {
    const z = zone(id);
    return z ? `**${escapeMarkdown(z.name)}**` : id;
  };
  const emoji = (id: string) => (zone(id) ? zoneLabel(zone(id)!).split(' ')[0] : '❔');
  const lines = [`\`0.\` ${emoji(origin)} ${label(origin)} · salida`];
  route.steps.forEach((s, i) => {
    const via = s.conn ? ` · 🌀 portal, cierra ${ts(s.conn.expiresAt)}` : '';
    lines.push(`\`${i + 1}.\` ${emoji(s.to)} ${label(s.to)}${via}`);
  });
  if (lines.length <= MAX_STEP_LINES) return lines;
  const head = lines.slice(0, 15);
  const tail = lines.slice(-12);
  return [...head, `-# … ${lines.length - head.length - tail.length} zonas más …`, ...tail];
}

function routeEmbed(config: GuildConfig, origin: string, targetName: string, route: Route, avoid: boolean): EmbedBuilder {
  const portals = route.steps.filter((s) => s.conn).length;
  const meta = [`${route.steps.length} salto${route.steps.length === 1 ? '' : 's'}`, `${portals} portal${portals === 1 ? '' : 'es'} de Avalon`];
  if (avoid) meta.push('sin zonas rojas ni negras');
  const validity = route.expiresAt ? `\n⏳ Válida hasta que se cierre el primer portal: ${ts(route.expiresAt)}` : '';
  return baseEmbed(config, 'Rutas')
    .setColor(UI_COLORS.brand)
    .setTitle(`🧭 Ruta a ${targetName}`.slice(0, 256))
    .setDescription(`${meta.join(' · ')}${validity}\n\n${routeLines(origin, route).join('\n')}`.slice(0, 4096));
}

function connLine(c: Connection): string {
  const a = zoneById(c.a);
  const b = zoneById(c.b);
  const name = (z: Zone | undefined, id: string) => (z ? zoneLabel(z) : id);
  return `${name(a, c.a)} ↔ ${name(b, c.b)} · cierra ${ts(c.expiresAt)} · ${escapeMarkdown(c.addedByName)}`;
}

/** Embed del tablero de portales activos del canal fijo. */
export function boardEmbed(config: GuildConfig, conns: Connection[], withButton = true): EmbedBuilder {
  const lines = conns.map(connLine);
  let text = '';
  let shown = 0;
  for (const l of lines) {
    if (text.length + l.length + 60 > 4000) break;
    text += `${l}\n`;
    shown++;
  }
  if (shown < lines.length) text += `-# y ${lines.length - shown} portales más (/ruta portales)`;
  const ho = routeSettings(config).hoZoneId ? zoneById(routeSettings(config).hoZoneId!) : undefined;
  return baseEmbed(config, 'Rutas')
    .setColor(UI_COLORS.brand)
    .setTitle(`🗺️ Portales activos (${conns.length})`)
    .setDescription(
      (conns.length ? text : 'No hay portales registrados ahora mismo.') +
        `\n\nRegistra portales con ${withButton ? 'el botón de abajo o con ' : ''}\`/ruta portal\`, y busca una ruta con \`/ruta buscar\`.${ho ? `\n🏠 HO: ${zoneLabel(ho)}` : ''}\n-# Actualizado ${ts(Date.now())}`
    );
}

// ---------- Tablero ----------

const ADD_BUTTON = 'rt_add';
const ADD_MODAL = 'rt_add_modal';
const ADD_FIELD = 'portales';
/** Portales que se registran como mucho de una vez desde el formulario. */
const MAX_LINES = 20;

/** Botón del tablero para registrar varios portales de una vez. */
function boardButtons() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(ADD_BUTTON).setLabel('Registrar portales').setEmoji('🌀').setStyle(ButtonStyle.Primary)
  );
}

async function routesChannel(client: Client, s: RouteSettings) {
  if (!s.channelId) return null;
  const channel = await client.channels.fetch(s.channelId).catch(() => null);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) return null;
  const me = channel.guild.members.me;
  if (me && !channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory])) return null;
  return channel;
}

/** Publica o actualiza el tablero de portales del servidor en su canal fijo. */
async function refreshBoard(client: Client, config: GuildConfig) {
  const s = routeSettings(config);
  const channel = await routesChannel(client, s);
  if (!channel) return;
  const payload = { embeds: [boardEmbed(config, activeConnections(config.guildId))], components: [boardButtons()], allowedMentions: { parse: [] as [] } };
  const board = getBoard(config.guildId);
  if (board?.channelId === channel.id) {
    const ok = await channel.messages.edit(board.messageId, payload).then(
      () => true,
      () => false
    );
    if (ok) return;
  }
  const msg = await channel.send(payload);
  setBoard(config.guildId, { channelId: channel.id, messageId: msg.id });
}

/** Marca como caducadas las rutas publicadas cuyo primer portal ya se cerró. */
async function expirePublished(client: Client, config: GuildConfig) {
  for (const p of takeExpiredPublished(config.guildId)) {
    const channel = await client.channels.fetch(p.channelId).catch(() => null);
    if (!channel?.isTextBased()) continue;
    const msg = await channel.messages.fetch(p.messageId).catch(() => null);
    const old = msg?.embeds[0];
    if (!msg || !old) continue;
    const embed = EmbedBuilder.from(old)
      .setColor(UI_COLORS.muted)
      .setTitle(`❌ Caducada · ${(old.title ?? '').replace(/^🧭 /, '')}`.slice(0, 256));
    await msg.edit({ embeds: [embed] }).catch(() => undefined);
  }
}

/** Repaso periódico: tableros de los servidores con rutas y rutas publicadas caducadas. */
export function startRoutes(client: Client) {
  const run = async () => {
    for (const guildId of guildsWithRoutes()) {
      if (!client.guilds.cache.has(guildId)) continue;
      const config = ConfigManager.peekConfig(guildId);
      if (!config) continue;
      await refreshBoard(client, config).catch((err) => console.warn(`[${guildId}] No se pudo actualizar el tablero de rutas:`, (err as Error).message));
      await expirePublished(client, config).catch(() => undefined);
    }
  };
  setInterval(() => void run(), BOARD_EVERY_MS).unref();
}

// ---------- Comando ----------

/** Resuelve el destino de /ruta buscar: una zona o un destino especial. */
function resolveTarget(value: string, s: RouteSettings): { name: string; isTarget: (id: string) => boolean } | string {
  if (value.startsWith('special:')) {
    const t = value.slice(8) as SpecialTarget;
    if (t === 'ho') {
      if (!s.hoZoneId) return 'Este servidor no tiene HO configurado. Un admin puede ponerlo con `/ruta configurar ho`.';
      const ho = zoneById(s.hoZoneId);
      return { name: `el HO (${ho?.name ?? '?'})`, isTarget: (id) => id === s.hoZoneId };
    }
    if (!(t in SPECIAL_TARGETS)) return 'Destino no válido.';
    const names: Record<Exclude<SpecialTarget, 'ho'>, string> = { royal: 'el continente real', city: 'una ciudad real', portal: 'una ciudad portal', outlands: 'la zona negra' };
    return {
      name: names[t as Exclude<SpecialTarget, 'ho'>],
      isTarget: (id) => {
        const z = zoneById(id);
        return Boolean(z && matchesTarget(z, t as Exclude<SpecialTarget, 'ho'>));
      },
    };
  }
  const z = resolveZone(value);
  if (!z) return `No conozco la zona «${value}». Elígela de la lista.`;
  return { name: z.name, isTarget: (id) => id === z.id };
}

function resolveOrigin(value: string, s: RouteSettings): Zone | string {
  if (value === 'special:ho') {
    if (!s.hoZoneId) return 'Este servidor no tiene HO configurado. Un admin puede ponerlo con `/ruta configurar ho`.';
    return zoneById(s.hoZoneId) ?? 'La zona del HO ya no existe en el catálogo.';
  }
  return resolveZone(value) ?? `No conozco la zona «${value}». Elígela de la lista.`;
}

/** Respuesta de /ruta buscar: el embed con la ruta o, si no hay, el motivo. También la usa la demo de la web. */
export function routeAnswer(
  config: GuildConfig,
  q: { from: string; to: string; avoid: boolean },
  conns: Connection[]
): string | { embed: EmbedBuilder; route: Route } {
  const s = routeSettings(config);
  const origin = resolveOrigin(q.from, s);
  if (typeof origin === 'string') return origin;
  const target = resolveTarget(q.to, s);
  if (typeof target === 'string') return target;
  const route = findRoute(origin.id, target.isTarget, conns, { avoidDangerous: q.avoid });
  if (!route) {
    return (
      `🧭 No encuentro ruta de **${escapeMarkdown(origin.name)}** a ${target.name} con los portales registrados${q.avoid ? ' sin pasar por zonas rojas ni negras' : ''}.\n` +
      '-# Si conoces algún portal de Avalon que falte, regístralo con `/ruta portal`.'
    );
  }
  if (!route.steps.length) return `📍 Ya estás en ${target.name}.`;
  return { embed: routeEmbed(config, origin.id, target.name, route, q.avoid), route };
}

/** Atiende /ruta y sus subcomandos. */
export async function handleRouteCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const sub = interaction.options.getSubcommand();
  const s = routeSettings(config);
  const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

  if (sub === 'buscar') {
    const answer = routeAnswer(
      config,
      {
        from: interaction.options.getString('desde', true),
        to: interaction.options.getString('hasta', true),
        avoid: interaction.options.getBoolean('evitar_peligro') ?? false,
      },
      activeConnections(config.guildId)
    );
    if (typeof answer === 'string') return reply(answer);
    const { embed, route } = answer;
    const publish = interaction.options.getBoolean('publicar') ?? false;
    if (!publish) return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });

    const channel = (await routesChannel(interaction.client, s)) ?? (interaction.channel?.isSendable() ? interaction.channel : null);
    if (!channel) return reply('No puedo publicar la ruta en este canal.');
    const msg = await channel.send({ content: `🧭 Ruta compartida por <@${interaction.user.id}>`, embeds: [embed], allowedMentions: { parse: [] } });
    if (route.expiresAt) trackPublished(config.guildId, { channelId: msg.channelId, messageId: msg.id, expiresAt: route.expiresAt });
    return reply(`✅ Ruta publicada: ${msg.url}`);
  }

  if (sub === 'portal') {
    if (!canEdit(interaction, s)) return reply(`⛔ Solo <@&${s.editorRoleId}> puede registrar portales.`);
    const a = resolveZone(interaction.options.getString('desde', true));
    const b = resolveZone(interaction.options.getString('hasta', true));
    if (!a || !b) return reply('No conozco alguna de las dos zonas. Elígelas de la lista.');
    if (a.id === b.id) return reply('Las dos zonas son la misma.');
    const ms = parseDuration(interaction.options.getString('tiempo', true));
    if (!ms) return reply('No entiendo el tiempo. Escríbelo como lo ves en el portal: `3h20`, `3:20` o `45m` (como mucho 24 h).');
    const name = interaction.member instanceof GuildMember ? interaction.member.displayName : interaction.user.username;
    let conn: Connection;
    try {
      conn = addConnection(config.guildId, { a: a.id, b: b.id, expiresAt: Date.now() + ms, addedBy: interaction.user.id, addedByName: name });
    } catch (err) {
      return reply(`⚠️ ${(err as Error).message}`);
    }
    await reply(`🌀 Portal registrado: ${connLine(conn)}`);
    return refreshBoard(interaction.client, config).catch(() => undefined);
  }

  if (sub === 'quitar') {
    if (!canEdit(interaction, s)) return reply(`⛔ Solo <@&${s.editorRoleId}> puede quitar portales.`);
    const removed = removeConnection(config.guildId, interaction.options.getString('portal', true));
    if (!removed) return reply('Ese portal ya no está (puede que se haya cerrado). Elígelo de la lista.');
    await reply(`🗑️ Portal quitado: ${connLine(removed)}`);
    return refreshBoard(interaction.client, config).catch(() => undefined);
  }

  if (sub === 'portales') {
    return interaction.reply({ embeds: [boardEmbed(config, activeConnections(config.guildId), false)], flags: MessageFlags.Ephemeral });
  }

  if (sub === 'configurar') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return reply('⛔ Necesitas el permiso **Gestionar servidor**.');
    const channel = interaction.options.getChannel('canal');
    const role = interaction.options.getRole('rol');
    const hoValue = interaction.options.getString('ho');
    const next: RouteSettings = { ...s };
    if (channel) next.channelId = channel.id;
    if (role) next.editorRoleId = role.id === interaction.guildId ? undefined : role.id;
    if (hoValue) {
      const ho = resolveZone(hoValue);
      if (!ho) return reply(`No conozco la zona «${hoValue}». Elígela de la lista.`);
      next.hoZoneId = ho.id;
    }
    config.routes = next;
    ConfigManager.saveConfig(config);
    const hoZone = next.hoZoneId ? zoneById(next.hoZoneId) : undefined;
    await reply(
      [
        '✅ Rutas configuradas:',
        `• Canal fijo: ${next.channelId ? `<#${next.channelId}>` : 'ninguno'}`,
        `• Registran portales: ${next.editorRoleId ? `<@&${next.editorRoleId}>` : 'todos'} (y quien gestiona el servidor)`,
        `• HO: ${hoZone ? zoneLabel(hoZone, true) : 'sin configurar'}`,
        next.channelId ? '-# Si no ves el tablero, revisa que el bot pueda ver, escribir, insertar enlaces y leer el historial en ese canal.' : '',
      ]
        .filter(Boolean)
        .join('\n')
    );
    return refreshBoard(interaction.client, config).catch(() => undefined);
  }
}

/**
 * Botón «Registrar portales» del tablero y su formulario: varios portales de una vez, uno por línea
 * ("Origen > Destino 3h20"). Responde con lo registrado y el motivo de cada línea que no entiende.
 */
export async function handleRouteInteraction(interaction: ButtonInteraction | ModalSubmitInteraction, config: GuildConfig) {
  const s = routeSettings(config);
  if (!canEdit(interaction, s)) {
    return interaction.reply({ content: `⛔ Solo <@&${s.editorRoleId}> puede registrar portales.`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }

  if (interaction.isButton() && interaction.customId === ADD_BUTTON) {
    const input = new TextInputBuilder()
      .setCustomId(ADD_FIELD)
      .setLabel(`Un portal por línea (máximo ${MAX_LINES})`)
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Qiitun-Et-Vynsom > Qiitun-Vietis 3h20\nQiitun-Vietis > Haytor 45m')
      .setRequired(true)
      .setMaxLength(2000);
    return interaction.showModal(
      new ModalBuilder().setCustomId(ADD_MODAL).setTitle('Registrar portales de Avalon').addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input))
    );
  }

  if (interaction.isModalSubmit() && interaction.customId === ADD_MODAL) {
    const lines = parsePortalLines(interaction.fields.getTextInputValue(ADD_FIELD)).slice(0, MAX_LINES);
    const name = interaction.member instanceof GuildMember ? interaction.member.displayName : interaction.user.username;
    const ok: string[] = [];
    const bad: string[] = [];
    for (const l of lines) {
      if ('error' in l) {
        bad.push(`❌ \`${l.line.slice(0, 80)}\`: ${l.error}`);
        continue;
      }
      try {
        const c = addConnection(config.guildId, { a: l.a.id, b: l.b.id, expiresAt: Date.now() + l.ms, addedBy: interaction.user.id, addedByName: name });
        ok.push(`🌀 ${connLine(c)}`);
      } catch (err) {
        bad.push(`❌ \`${l.line.slice(0, 80)}\`: ${(err as Error).message}`);
      }
    }
    const text = [
      ok.length ? `✅ **${ok.length} portal${ok.length === 1 ? '' : 'es'} registrado${ok.length === 1 ? '' : 's'}**` : '⚠️ No se registró ningún portal.',
      ...ok,
      ...(bad.length ? ['', ...bad, '-# Corrige esas líneas y vuelve a pulsar el botón.'] : []),
    ].join('\n');
    await interaction.reply({ content: text.slice(0, 2000), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    if (ok.length) await refreshBoard(interaction.client, config).catch(() => undefined);
  }
}

/** Autocompletado de /ruta: zonas, destinos especiales y portales activos. */
export async function handleRouteAutocomplete(interaction: AutocompleteInteraction) {
  if (!interaction.guildId) return interaction.respond([]);
  const config = ConfigManager.getConfig(interaction.guildId);
  const s = routeSettings(config);
  const focused = interaction.options.getFocused(true);
  const sub = interaction.options.getSubcommand(false);
  const q = String(focused.value);

  if (focused.name === 'portal') {
    const choices = activeConnections(interaction.guildId)
      .map((c) => ({ name: `${zoneById(c.a)?.name ?? c.a} ↔ ${zoneById(c.b)?.name ?? c.b}`.slice(0, 100), value: c.id }))
      .filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
    return interaction.respond(choices.slice(0, 25));
  }

  const specials: Array<{ name: string; value: string }> = [];
  if (sub === 'buscar') {
    const lower = q.toLowerCase();
    const wanted: SpecialTarget[] = focused.name === 'hasta' ? ['ho', 'royal', 'city', 'portal', 'outlands'] : ['ho'];
    for (const t of wanted) {
      if (t === 'ho' && !s.hoZoneId) continue;
      if (!lower || SPECIAL_TARGETS[t].toLowerCase().includes(lower)) specials.push({ name: SPECIAL_TARGETS[t], value: `special:${t}` });
    }
  }
  // En el HO van primero los Caminos de Avalon que lo admiten; sin texto, solo esos.
  const found =
    focused.name === 'ho'
      ? q
        ? [...searchZones(q, 50)].sort((x, y) => Number(Boolean(y.hideout)) - Number(Boolean(x.hideout))).slice(0, 25)
        : allZones().filter((z) => z.hideout).slice(0, 25)
      : searchZones(q, 25 - specials.length);
  const zones = found.map((z) => ({ name: zoneLabel(z, true).slice(0, 100), value: z.id }));
  return interaction.respond([...specials, ...zones].slice(0, 25));
}
