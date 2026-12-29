/**
 * Respuestas del bot para la demo de la web (massup.shop): los comandos que se pueden probar sin
 * instalarlo. Cada respuesta sale del mismo código que usa en Discord, con un servidor de mentira que
 * solo existe en memoria: aquí no se guarda nada ni se escribe en ningún servidor.
 */
import type { APIActionRowComponent, APIComponentInMessageActionRow, APIEmbed } from 'discord.js';
import { cloneDefaultContentTypes } from '../data/defaultTemplates';
import { publicMessage } from '../handlers/lootHandler';
import { buildProfileEmbed, pickRow } from '../handlers/tickets/profile';
import { routeAnswer } from '../handlers/routeHandler';
import { ActivePing, GuildConfig, RosterSlotUser } from '../types/ping';
import { ALBION_NAME_RE, ALBION_SERVERS, AlbionServer, exactMatch, getPlayerProfile, PlayerProfile, searchPlayers, SERVER_LABEL } from '../utils/albion';
import { DEFAULT_COLORS } from '../utils/configManager';
import { Lang } from '../utils/i18n';
import { LootError, LootSplit, parsePct, parseSilver, validateParams } from '../utils/loot';
import { buildPingMessagePayload } from '../utils/pingBuilder';
import { defaultUtcSlot, formatUtc, nextUtcStartUnix } from '../utils/pingTime';

/** Mensaje del bot en el formato de la API de Discord, que la web pinta como lo pintaría Discord. */
export interface DemoReply {
  content?: string;
  embeds?: APIEmbed[];
  components?: APIActionRowComponent<APIComponentInMessageActionRow>[];
  /** Nombres de las menciones <@id> del mensaje. */
  users?: Record<string, string>;
  /** Imagen adjunta del embed, como data URL: la web no puede cargar imágenes de otros sitios. */
  image?: string;
}

/** Jugadores inventados que llenan los ejemplos. Los mismos nombres que en la portada. */
export const DEMO_PLAYERS = ['Nyx', 'Tormund', 'Aurelia', 'Draven', 'Kaelis', 'Brann', 'Sorin', 'Ysolde', 'Garrik', 'Mirela', 'Oswin', 'Thalia', 'Rurik', 'Eira', 'Cedric', 'Lunara', 'Bjorn', 'Isolde', 'Varek', 'Selene'];
/** Id de quien visita la web en los mensajes. */
const VISITOR = '0';
const VISITOR_NAME: Record<Lang, string> = { es: 'Tú', pt: 'Você' };
const playerId = (i: number) => String(i + 1);

function users(lang: Lang): Record<string, string> {
  return { [VISITOR]: VISITOR_NAME[lang], ...Object.fromEntries(DEMO_PLAYERS.map((name, i) => [playerId(i), name])) };
}

/** Servidor de ejemplo, en el plan gratis: lo que ve la web es lo que hace el bot recién instalado. */
function demoGuild(lang: Lang): GuildConfig {
  return {
    guildId: 'web',
    guildName: lang === 'pt' ? 'Sua guilda' : 'Tu gremio',
    guildTag: '',
    motto: '',
    colors: { ...DEFAULT_COLORS },
    pingRoles: {},
    plan: 'free',
    contentTypes: cloneDefaultContentTypes(),
    language: lang,
    createdAt: 0,
  };
}

/** Embed de la ficha de un personaje. Aparte para poder generar el ejemplo de la web sin llamar a la API. */
export function profileReply(profile: PlayerProfile): DemoReply {
  return { embeds: [buildProfileEmbed(demoGuild('es'), profile).toJSON()] };
}

/** /stats: datos reales de la API de Albion. No guarda el personaje en el historial del bot. */
export async function demoStats(name: string, server: string): Promise<DemoReply> {
  const wanted = name.trim();
  if (!ALBION_NAME_RE.test(wanted)) return { content: '❌ Los nombres de Albion tienen de 3 a 16 letras o números, sin espacios.' };
  const srv: AlbionServer = ALBION_SERVERS.includes(server as AlbionServer) ? (server as AlbionServer) : 'americas';
  const matches = await searchPlayers(srv, wanted);
  const exact = exactMatch(matches, wanted);
  if (exact) return profileReply(await getPlayerProfile(srv, exact.id, false, false));
  if (!matches.length) return { content: `🔎 No encontré a **${wanted}** en ${SERVER_LABEL[srv]}.` };
  // En Discord el menú lleva el id de cada personaje; en la web se vuelve a buscar por su nombre.
  const row = pickRow('stats', matches).toJSON();
  for (const menu of row.components) for (const o of menu.options) o.value = o.label;
  return { content: `🔎 No hay nadie llamado exactamente **${wanted}** en ${SERVER_LABEL[srv]}. ¿Es alguno de estos?`, components: [row] };
}

/** /ruta buscar: con el mapa fijo, porque los portales los registra cada gremio. */
export function demoRoute(from: string, to: string, avoid: boolean): DemoReply {
  const answer = routeAnswer(demoGuild('es'), { from: from.slice(0, 60), to: to.slice(0, 60), avoid }, []);
  return typeof answer === 'string' ? { content: answer } : { embeds: [answer.embed.toJSON()] };
}

/** /ping: banner y mensaje de una de las plantillas. Con `roleId`, quien visita la web sale anotado en ese rol. */
export async function demoPing(typeId: string, roleId: string | undefined, lang: Lang, now = Date.now()): Promise<DemoReply | null> {
  const config = demoGuild(lang);
  const content = config.contentTypes.find((c) => c.id === typeId);
  if (!content || (roleId && !content.roles.some((r) => r.id === roleId))) return null;

  const user = (userId: string, displayName: string): RosterSlotUser => ({ userId, username: displayName, displayName, joinedAt: now });
  let next = 0;
  const roster: ActivePing['roster'] = {};
  for (const r of content.roles) {
    // Queda una plaza libre en cada rol, para que quien visita la web se pueda anotar en cualquiera.
    const taken = Math.min(r.maxSlots > 0 ? r.maxSlots - 1 : 2, DEMO_PLAYERS.length - next);
    roster[r.id] = Array.from({ length: taken }, () => user(playerId(next), DEMO_PLAYERS[next++]));
    if (r.id === roleId) roster[r.id].push(user(VISITOR, VISITOR_NAME[lang]));
  }
  const slot = defaultUtcSlot(now);
  const ping: ActivePing = {
    id: Math.floor(now / 1000).toString(36).toUpperCase(),
    messageId: '',
    channelId: '',
    callerId: playerId(0),
    callerName: DEMO_PLAYERS[0],
    contentTypeId: content.id,
    contentName: content.name,
    title: content.name,
    departureLocation: content.defaultZone,
    gearTier: content.defaultGearTier,
    mountRequired: content.defaultMount,
    startTimeUnix: nextUtcStartUnix(slot, now),
    timeLabel: formatUtc(slot),
    notes: '',
    roles: content.roles,
    ...(content.partySize ? { partySize: content.partySize } : {}),
    roster,
    bench: [],
    absent: [],
    status: 'OPEN',
    createdAt: now,
  };
  const msg = await buildPingMessagePayload(ping, content, config);
  return {
    embeds: msg.embeds.map((e) => e.toJSON()),
    components: msg.components.map((c) => c.toJSON()),
    users: users(lang),
    image: `data:image/webp;base64,${(msg.files[0].attachment as Buffer).toString('base64')}`,
  };
}

/** /loot repartir: el reparto ya publicado. Las cantidades se escriben como en Discord: 28m, 12.500.000, 800k. */
export function demoLoot(q: { total: string; tax: string; seller: string; players: string }, now = Date.now()): DemoReply {
  const total = parseSilver(q.total.slice(0, 20));
  const guildTaxPct = parsePct(q.tax.slice(0, 8));
  const sellerPct = parsePct(q.seller.slice(0, 8));
  const players = Number(q.players);
  if (!total) return { content: '❌ No entiendo el total. Escríbelo como `28m`, `12.500.000` u `800k`.' };
  if (guildTaxPct === null || sellerPct === null) return { content: '❌ Los porcentajes van en número: `10` o `2,5`.' };
  if (!Number.isInteger(players) || players < 1 || players > DEMO_PLAYERS.length) return { content: `❌ En esta demo caben de 1 a ${DEMO_PLAYERS.length} jugadores.` };

  const config = demoGuild('es');
  const split: LootSplit = {
    id: 'WEB',
    title: 'Gankeo en Caminos de Avalon',
    callerId: playerId(0),
    channelId: '',
    at: now,
    createdBy: playerId(0),
    createdAt: now,
    total,
    repairs: 0,
    guildTaxPct,
    sellerPct,
    sellerId: playerId(Math.min(1, players - 1)),
    roundTo: 1,
    members: DEMO_PLAYERS.slice(0, players).map((name, i) => ({ userId: playerId(i), name, paid: false })),
  };
  try {
    validateParams(split);
  } catch (err) {
    if (err instanceof LootError) return { content: `❌ ${err.message}` };
    throw err;
  }
  const msg = publicMessage(config, split, false);
  return { embeds: msg.embeds.map((e) => e.toJSON()), components: msg.components.map((c) => c.toJSON()), users: users('es') };
}
