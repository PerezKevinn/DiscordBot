/**
 * Presentación de un evento del killboard: el embed (en todos los planes) y la tarjeta en imagen
 * con el equipo de los dos lados (Premium), con los colores de MassUp. La tarjeta también la usa
 * el regear para mostrar el equipo perdido.
 */
import { createCanvas, SKRSContext2D } from '@napi-rs/canvas';
import { EmbedBuilder, escapeMarkdown } from 'discord.js';
import { apiItemIconUrl, itemFromApiType } from '../data/items';
import { GuildConfig } from '../types/ping';
import { AlbionServer, EVENT_SLOTS, EventItem, EventPlayer, EventSlot, itemTierLabel, KillEvent, killboardBattleUrl, killboardEventUrl, serverLabel, shortNumber } from './albion';
import { getApiItemIcon } from './buildCard';
import { FONT_STACK } from './fonts';
import { Lang, langOf, t } from './i18n';
import { EventValue } from './marketPrices';
import { kdRatio, StatEvent, StatSummary, summarize } from './killStats';
import { baseEmbed, UI_COLORS } from './ui';

// Materiales que no están en el catálogo (que solo tiene equipo, comida y pociones).
const MATERIAL_NAMES: Record<string, string> = {
  RUNE: 'Runa',
  SOUL: 'Alma',
  RELIC: 'Reliquia',
  SHARD_AVALONIAN: 'Fragmento avaloniano',
  ORE: 'Mineral',
  WOOD: 'Madera',
  ROCK: 'Piedra',
  FIBER: 'Fibra',
  HIDE: 'Piel',
  METALBAR: 'Lingote',
  PLANKS: 'Tablones',
  STONEBLOCK: 'Bloque de piedra',
  CLOTH: 'Tela',
  LEATHER: 'Cuero',
  ESSENCE: 'Esencia',
  SKILLBOOK_STANDARD: 'Tomo de conocimiento',
};

/**
 * Nombre legible de un ítem que no está en el catálogo: los materiales conocidos en español y el
 * resto con el id en minúsculas ("T4_JOURNAL_WARRIOR" → "Journal warrior").
 */
export function fallbackItemName(type: string): string {
  const base = type.replace(/^T\d+_/, '').replace(/@\d+$/, '').replace(/_LEVEL\d+$/, '');
  if (MATERIAL_NAMES[base]) return MATERIAL_NAMES[base];
  if (base.startsWith('JOURNAL')) return 'Diario';
  const words = base.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Nombre de un ítem de la API con su tier: "Espada ancha 8.2". Si no está en el catálogo, un nombre aproximado. */
export function eventItemName(item: EventItem | undefined): string {
  if (!item) return '—';
  const name = itemFromApiType(item.type)?.name ?? fallbackItemName(item.type);
  const tier = itemTierLabel(item.type);
  return tier ? `${name} ${tier}` : name;
}

const esc = (s: string | undefined) => escapeMarkdown(s ?? '');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const items = (n: number, lang: Lang) => plural(n, t(lang, 'ítem', 'item'), t(lang, 'ítems', 'itens'));
const andMore = (n: number, lang: Lang) => t(lang, `y ${n} más`, `e mais ${n}`);

function sideLine(p: EventPlayer, lang: Lang): string {
  const guild = p.guildName ? `${p.allianceTag ? `[${esc(p.allianceTag)}] ` : ''}${esc(p.guildName)}` : t(lang, 'Sin gremio', 'Sem guilda');
  return `**${esc(p.name)}** · ${guild} · IP **${p.ip}**`;
}

/** Cantidad de plata estimada: "≈ 1,2 M". */
export function silverLabel(n: number): string {
  return `≈ ${shortNumber(n)}`;
}

/** Texto del campo de valor: total y el desglose; "Sin datos" si ningún ítem tiene precio. */
export function valueFieldText(v: EventValue, lang: Lang = 'es'): string {
  if (v.total <= 0) return t(lang, 'Sin datos de mercado', 'Sem dados de mercado');
  const parts = [`**${silverLabel(v.total)}**`];
  if (v.inventory > 0) parts.push(`-# ${t(lang, 'equipo', 'equipamento')} ${shortNumber(v.equipment)} · bolsa ${shortNumber(v.inventory)}`);
  if (v.unpriced > 0) parts.push(`-# ${items(v.unpriced, lang)} ${t(lang, 'sin precio', 'sem preço')}`);
  return parts.join('\n');
}

/** Lista del inventario para el embed: los más valiosos primero, como mucho `max` líneas. */
export function inventoryFieldText(e: KillEvent, v: EventValue | null, max = 8, lang: Lang = 'es'): string {
  const list = v?.inventoryItems ?? e.inventory.map((it) => ({ ...it, unit: 0, total: 0 }));
  const lines = list.slice(0, max).map((it) => `${it.count > 1 ? `${it.count}× ` : ''}${eventItemName(it)}${it.total > 0 ? ` · ${shortNumber(it.total)}` : ''}`);
  if (list.length > max) lines.push(`-# ${andMore(list.length - max, lang)}`);
  let text = '';
  for (const l of lines) {
    if (text.length + l.length + 1 > 1024) break;
    text += (text ? '\n' : '') + l;
  }
  return text;
}

/** Título del embed; los destacados llevan delante «Gran kill» o «Gran pérdida». */
export function killTitle(e: KillEvent, kind: 'kill' | 'death', highlight = false, lang: Lang = 'es'): string {
  if (kind === 'kill') return `${highlight ? t(lang, '🔥 Gran kill: ', '🔥 Grande kill: ') : '⚔️ '}${e.killer.name} ${t(lang, 'mató a', 'matou')} ${e.victim.name}`;
  return `${highlight ? t(lang, '🔥 Gran pérdida: ', '🔥 Grande perda: ') : '💀 '}${e.victim.name} ${t(lang, 'cayó ante', 'caiu para')} ${e.killer.name}`;
}

/** Participantes con daño o curación, de más a menos aporte (incluido el asesino). */
export function topParticipants(e: KillEvent, max = 6): EventPlayer[] {
  return e.participants
    .filter((p) => (p.damage ?? 0) > 0 || (p.healing ?? 0) > 0)
    .sort((a, b) => (b.damage ?? 0) + (b.healing ?? 0) - ((a.damage ?? 0) + (a.healing ?? 0)))
    .slice(0, max);
}

/** "12,3 K daño · 4 K curación" (solo lo que no es cero). */
export function contributionLabel(p: EventPlayer, lang: Lang = 'es'): string {
  const parts: string[] = [];
  if (p.damage) parts.push(`${shortNumber(p.damage)} ${t(lang, 'daño', 'dano')}`);
  if (p.healing) parts.push(`${shortNumber(p.healing)} ${t(lang, 'curación', 'cura')}`);
  return parts.join(' · ');
}

/**
 * Embed de un evento. kind dice si es una kill o una muerte de los nuestros (cambia el color y el título).
 * @param value valor estimado de lo que perdió la víctima, si se pudo calcular.
 * @param withCard el mensaje lleva la tarjeta en imagen: el embed se reduce a lo esencial y el
 *   detalle (equipo, inventario, daño) va en la imagen.
 */
export function buildKillEmbed(config: GuildConfig, e: KillEvent, kind: 'kill' | 'death', value: EventValue | null = null, highlight = false, withCard = false): EmbedBuilder {
  const lang = langOf(config);
  const group = `${e.groupSize} ${e.groupSize === 1 ? t(lang, 'jugador', 'jogador') : t(lang, 'jugadores', 'jogadores')}`;
  if (withCard) {
    const stats = [`✨ ${shortNumber(e.fame)} de fama`];
    if (value && value.total > 0) stats.push(`💰 ${silverLabel(value.total)}`);
    stats.push(`👥 ${group}`);
    return baseEmbed(config, 'Killboard')
      .setColor(highlight ? UI_COLORS.brand : kind === 'kill' ? UI_COLORS.success : UI_COLORS.danger)
      .setTitle(killTitle(e, kind, highlight, lang))
      .setURL(killboardEventUrl(e.id))
      .setDescription(`🗡️ ${sideLine(e.killer, lang)}\n🩸 ${sideLine(e.victim, lang)}\n${stats.join(' · ')}`)
      .setTimestamp(e.at);
  }
  const top = topParticipants(e, 5);
  // Sin datos de daño (eventos viejos), los que ayudaron sin cifras como antes.
  const helpers = top.length
    ? top.map((p) => `**${esc(p.name)}** · ${contributionLabel(p, lang)}`)
    : e.participants.filter((p) => p.id !== e.killer.id).slice(0, 5).map((p) => esc(p.name));
  const embed = baseEmbed(config, 'Killboard')
    .setColor(highlight ? UI_COLORS.brand : kind === 'kill' ? UI_COLORS.success : UI_COLORS.danger)
    .setTitle(killTitle(e, kind, highlight, lang))
    .setURL(killboardEventUrl(e.id))
    .setDescription(`🗡️ ${sideLine(e.killer, lang)}\n🩸 ${sideLine(e.victim, lang)}`)
    .addFields(
      { name: '✨ Fama', value: shortNumber(e.fame), inline: true },
      { name: '👥 Grupo', value: group, inline: true },
      { name: '🌍 Servidor', value: serverLabel(e.server, lang), inline: true },
      { name: t(lang, '⚔️ Arma del asesino', '⚔️ Arma do assassino'), value: eventItemName(e.killer.equipment.MainHand), inline: true },
      { name: t(lang, '🛡️ Arma de la víctima', '🛡️ Arma da vítima'), value: eventItemName(e.victim.equipment.MainHand), inline: true }
    )
    .setTimestamp(e.at);
  if (value) embed.addFields({ name: '💰 Valor estimado', value: valueFieldText(value, lang), inline: true });
  if (e.inventory.length) {
    embed.addFields({ name: `🎒 ${t(lang, 'Inventario', 'Inventário')} (${e.inventory.length})`, value: inventoryFieldText(e, value, 8, lang) });
  }
  if (helpers.length) embed.addFields({ name: top.length ? t(lang, '🤝 Daño y curación', '🤝 Dano e cura') : t(lang, '🤝 Asistencias', '🤝 Assistências'), value: helpers.join(top.length ? '\n' : ', ').slice(0, 1024) });
  const weapon = (kind === 'kill' ? e.killer : e.victim).equipment.MainHand;
  if (weapon) embed.setThumbnail(apiItemIconUrl(weapon.type, weapon.quality, 128));
  return embed;
}

// ---------- Batallas y resumen semanal ----------

const rankLines = (rows: Array<[string, number]>, unit: (n: number) => string, medals = true) =>
  rows.map(([name, n], i) => `${(medals && ['🥇', '🥈', '🥉'][i]) || '▫️'} **${esc(name)}** · ${unit(n)}`).join('\n') || '—';
const deaths = (n: number, lang: Lang) => plural(n, t(lang, 'muerte', 'morte'), t(lang, 'muertes', 'mortes'));

/** Líneas de totales comunes a la batalla y al resumen semanal. */
function totalsText(s: StatSummary, lang: Lang): string {
  const lines = [
    `⚔️ Kills **${s.kills}** · 💀 ${t(lang, 'Muertes', 'Mortes')} **${s.deaths}** · K/D **${kdRatio(s.kills, s.deaths)}**`,
    `✨ Fama ${t(lang, 'ganada', 'ganha')} **${shortNumber(s.fameWon)}** · perdida **${shortNumber(s.fameLost)}**`,
  ];
  if (s.valueWon || s.valueLost) lines.push(`💰 ${t(lang, 'Plata ganada', 'Prata ganha')} **${silverLabel(s.valueWon)}** · perdida **${silverLabel(s.valueLost)}**`);
  return lines.join('\n');
}

/** Una kill o muerte en una línea, para el mejor y el peor evento. */
function eventLine(e: StatEvent, lang: Lang): string {
  const amount = e.value ? silverLabel(e.value) : `${shortNumber(e.fame)} de fama`;
  const text = e.kind === 'kill' ? `**${esc(e.ourName)}** ${t(lang, 'mató a', 'matou')} ${esc(e.otherName)}` : `**${esc(e.ourName)}** ${t(lang, 'cayó ante', 'caiu para')} ${esc(e.otherName)}`;
  return `[${text}](${killboardEventUrl(e.id)}) · ${amount}`;
}

/**
 * Mensaje de una batalla: totales y los que más destacaron. Se edita a medida que llegan más
 * kills y muertes de la misma batalla.
 */
export function buildBattleEmbed(config: GuildConfig, battleId: number, server: AlbionServer, events: StatEvent[]): EmbedBuilder {
  const lang = langOf(config);
  const s = summarize(events);
  const won = s.kills > s.deaths ? UI_COLORS.success : s.kills < s.deaths ? UI_COLORS.danger : UI_COLORS.brand;
  const from = Math.min(...events.map((e) => e.at));
  const to = Math.max(...events.map((e) => e.at));
  const embed = baseEmbed(config, 'Killboard')
    .setColor(won)
    .setTitle(`🏰 ${t(lang, 'Batalla', 'Batalha')} · ${plural(s.kills, 'kill', 'kills')} ${t(lang, 'y', 'e')} ${deaths(s.deaths, lang)}`)
    .setURL(killboardBattleUrl(battleId))
    .setDescription(`${totalsText(s, lang)}\n🕒 <t:${Math.floor(from / 1000)}:t> – <t:${Math.floor(to / 1000)}:t> · ${serverLabel(server, lang)}`);
  if (s.topKillers.length) embed.addFields({ name: t(lang, '🏆 Más kills', '🏆 Mais kills'), value: rankLines(s.topKillers, (n) => plural(n, 'kill', 'kills')), inline: true });
  if (s.fallen.length) embed.addFields({ name: '🪦 Caídos', value: rankLines(s.fallen, (n) => deaths(n, lang), false), inline: true });
  if (s.rivals.length) embed.addFields({ name: t(lang, '🛡️ Rivales', '🛡️ Rivais'), value: rankLines(s.rivals, (n) => plural(n, 'evento', 'eventos'), false), inline: true });
  if (s.bestKill) embed.addFields({ name: t(lang, '💎 Mejor kill', '💎 Melhor kill'), value: eventLine(s.bestKill, lang) });
  if (s.worstDeath) embed.addFields({ name: t(lang, '🩸 Peor muerte', '🩸 Pior morte'), value: eventLine(s.worstDeath, lang) });
  return embed.setFooter({ text: t(lang, `Batalla ${battleId} · se actualiza mientras dure`, `Batalha ${battleId} · atualiza enquanto durar`) });
}

/** Resumen de una semana [from, to) del killboard. */
export function buildWeeklyEmbed(config: GuildConfig, events: StatEvent[], from: number, to: number): EmbedBuilder {
  const lang = langOf(config);
  const s = summarize(events);
  const day = (ms: number) => `<t:${Math.floor(ms / 1000)}:d>`;
  const embed = baseEmbed(config, 'Killboard')
    .setColor(UI_COLORS.brand)
    .setTitle(t(lang, '📊 Resumen semanal del killboard', '📊 Resumo semanal do killboard'))
    .setDescription(events.length ? `${day(from)} – ${day(to - 1)}\n\n${totalsText(s, lang)}` : `${day(from)} – ${day(to - 1)}\n\n${t(lang, 'Sin kills ni muertes esta semana.', 'Sem kills nem mortes nesta semana.')}`);
  if (!events.length) return embed;
  if (s.topKillers.length) embed.addFields({ name: t(lang, '🏆 Top asesinos', '🏆 Top assassinos'), value: rankLines(s.topKillers, (n) => plural(n, 'kill', 'kills')), inline: true });
  if (s.fallen.length) embed.addFields({ name: t(lang, '🪦 Más caídas', '🪦 Mais quedas'), value: rankLines(s.fallen, (n) => deaths(n, lang), false), inline: true });
  if (s.rivals.length) embed.addFields({ name: t(lang, '🛡️ Rivales', '🛡️ Rivais'), value: rankLines(s.rivals, (n) => plural(n, 'evento', 'eventos'), false), inline: true });
  if (s.bestKill) embed.addFields({ name: t(lang, '💎 Mejor kill', '💎 Melhor kill'), value: eventLine(s.bestKill, lang) });
  if (s.worstDeath) embed.addFields({ name: t(lang, '🩸 Peor muerte', '🩸 Pior morte'), value: eventLine(s.worstDeath, lang) });
  return embed;
}

// ---------- Tarjeta en imagen ----------

function truncate(ctx: SKRSContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > max) cut = cut.slice(0, -1);
  return `${cut}…`;
}

const ICON = 72;
const GAP = 6;
const COLS = 5;
const SIDE_W = COLS * ICON + (COLS - 1) * GAP;

/**
 * Dibuja el equipo de un jugador en una rejilla de 5 × 2, con un marco del color de la calidad.
 * @param highlight huecos que se marcan en rojo (p. ej. los que no coinciden con la build en el regear).
 */
export async function drawEquipment(ctx: SKRSContext2D, p: EventPlayer, x: number, y: number, highlight: Set<EventSlot> = new Set()) {
  const icons = await Promise.all(EVENT_SLOTS.map((s) => (p.equipment[s] ? getApiItemIcon(p.equipment[s]!.type, p.equipment[s]!.quality) : Promise.resolve(null))));
  EVENT_SLOTS.forEach((slot, i) => {
    const cx = x + (i % COLS) * (ICON + GAP);
    const cy = y + Math.floor(i / COLS) * (ICON + GAP);
    const item = p.equipment[slot];
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(cx, cy, ICON, ICON);
    if (icons[i]) ctx.drawImage(icons[i]!, cx, cy, ICON, ICON);
    if (item && item.count > 1) drawCount(ctx, item.count, cx + ICON - 6, cy + ICON - 7, 13);
    // El icono oficial ya trae el marco de la calidad; solo se dibuja borde en los huecos vacíos o
    // en los marcados.
    if (highlight.has(slot)) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#e63946';
      ctx.strokeRect(cx + 1.5, cy + 1.5, ICON - 3, ICON - 3);
    } else if (!item || !icons[i]) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.strokeRect(cx + 0.5, cy + 0.5, ICON - 1, ICON - 1);
    }
  });
}

function drawSide(ctx: SKRSContext2D, p: EventPlayer, x: number, label: string, color: string, lang: Lang) {
  ctx.textAlign = 'left';
  ctx.font = `bold 13px ${FONT_STACK}`;
  ctx.fillStyle = color;
  ctx.fillText(label, x, 78);
  ctx.font = `bold 24px ${FONT_STACK}`;
  ctx.fillStyle = '#f2efe6';
  ctx.fillText(truncate(ctx, p.name, SIDE_W), x, 106);
  ctx.font = `15px ${FONT_STACK}`;
  ctx.fillStyle = '#b9b2a0';
  const guild = p.guildName ? `${p.allianceTag ? `[${p.allianceTag}] ` : ''}${p.guildName}` : t(lang, 'Sin gremio', 'Sem guilda');
  ctx.fillText(truncate(ctx, `${guild} · IP ${p.ip}`, SIDE_W), x, 130);
}

/** Cantidad de un montón en la esquina de su icono, con contorno para que se lea sobre cualquier fondo. */
function drawCount(ctx: SKRSContext2D, count: number, right: number, bottom: number, size: number) {
  const align = ctx.textAlign;
  const base = ctx.textBaseline;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `bold ${size}px ${FONT_STACK}`;
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#08080b';
  ctx.strokeText(String(count), right, bottom);
  ctx.fillStyle = '#f2efe6';
  ctx.fillText(String(count), right, bottom);
  ctx.textAlign = align;
  ctx.textBaseline = base;
}

const PART_ROW = 26;
const PART_COLS = 2;

/** Dibuja el daño y la curación de los participantes en dos columnas, con una barra proporcional. */
function drawParticipants(ctx: SKRSContext2D, parts: EventPlayer[], x: number, y: number, width: number, lang: Lang) {
  const colW = (width - 24) / PART_COLS;
  const maxDmg = Math.max(1, ...parts.map((p) => p.damage ?? 0));
  const maxHeal = Math.max(1, ...parts.map((p) => p.healing ?? 0));
  const NAME_W = 140;
  const TEXT_W = 200;
  const barW = colW - NAME_W - TEXT_W - 16;
  parts.forEach((p, i) => {
    const cx = x + (i % PART_COLS) * (colW + 24);
    const cy = y + Math.floor(i / PART_COLS) * PART_ROW;
    ctx.textAlign = 'left';
    ctx.font = `bold 14px ${FONT_STACK}`;
    ctx.fillStyle = '#f2efe6';
    ctx.fillText(truncate(ctx, p.name, NAME_W - 8), cx, cy + 9);
    // Barra de daño (dorada) y, debajo, la de curación (verde).
    const bx = cx + NAME_W;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(bx, cy + 2, barW, 8);
    ctx.fillRect(bx, cy + 12, barW, 4);
    ctx.fillStyle = '#D4AF37';
    ctx.fillRect(bx, cy + 2, Math.round((barW * (p.damage ?? 0)) / maxDmg), 8);
    ctx.fillStyle = '#2a9d8f';
    ctx.fillRect(bx, cy + 12, Math.round((barW * (p.healing ?? 0)) / maxHeal), 4);
    ctx.font = `13px ${FONT_STACK}`;
    ctx.fillStyle = '#b9b2a0';
    ctx.textAlign = 'right';
    ctx.fillText(truncate(ctx, contributionLabel(p, lang), TEXT_W - 8), cx + colW, cy + 9);
  });
  ctx.textAlign = 'left';
}

const INV_ICON = 48;
const INV_GAP = 4;
// La bolsa tiene 48 huecos: con 16 iconos por fila caben enteros en 3 filas.
const INV_ROWS = 3;

/** Dibuja el inventario en filas de iconos pequeños, con la cantidad de cada montón. Devuelve cuántos dibujó. */
async function drawInventory(ctx: SKRSContext2D, items: EventItem[], x: number, y: number, width: number): Promise<number> {
  const perRow = Math.floor((width + INV_GAP) / (INV_ICON + INV_GAP));
  const shown = items.slice(0, perRow * INV_ROWS);
  const icons = await Promise.all(shown.map((it) => getApiItemIcon(it.type, it.quality)));
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  shown.forEach((it, i) => {
    const cx = x + (i % perRow) * (INV_ICON + INV_GAP);
    const cy = y + Math.floor(i / perRow) * (INV_ICON + INV_GAP);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(cx, cy, INV_ICON, INV_ICON);
    if (icons[i]) ctx.drawImage(icons[i]!, cx, cy, INV_ICON, INV_ICON);
    if (it.count > 1) drawCount(ctx, it.count, cx + INV_ICON - 4, cy + INV_ICON - 5, 12);
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  return shown.length;
}

/**
 * Genera la tarjeta PNG de un evento: asesino a la izquierda, víctima a la derecha, con su equipo
 * y, debajo, el inventario de la víctima.
 * @param value valor estimado de lo que perdió la víctima, si se pudo calcular.
 * @param highlight evento destacado: marco más grueso y dorado, y «GRAN KILL» / «GRAN PÉRDIDA».
 * @param lang idioma del servidor donde se publica.
 */
export async function generateKillCard(e: KillEvent, kind: 'kill' | 'death', value: EventValue | null = null, highlight = false, lang: Lang = 'es'): Promise<Buffer> {
  const PAD = 28;
  const MID = 90;
  const width = PAD * 2 + SIDE_W * 2 + MID;
  // Inventario ordenado por valor si se conoce; si no, tal como viene.
  const inventory: EventItem[] = value?.inventoryItems ?? e.inventory;
  const innerW = width - PAD * 2;
  const perRow = Math.floor((innerW + INV_GAP) / (INV_ICON + INV_GAP));
  const invRows = Math.min(INV_ROWS, Math.ceil(inventory.length / perRow));
  const parts = topParticipants(e, 6);
  const partRows = Math.ceil(parts.length / PART_COLS);
  // Secciones bajo el equipo (que acaba en y = 306): participantes y luego inventario.
  let y = 312;
  const PART_Y = y + 34;
  if (partRows) y = PART_Y + partRows * PART_ROW;
  const INV_Y = y + 36;
  if (invRows) y = INV_Y + invRows * (INV_ICON + INV_GAP);
  const height = partRows || invRows ? y + 44 : 360;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#08080b');
  bg.addColorStop(1, '#14141a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  const accent = kind === 'kill' ? '#D4AF37' : '#e63946';
  ctx.strokeStyle = highlight ? '#D4AF37' : kind === 'kill' ? 'rgba(212,175,55,0.7)' : 'rgba(230,57,70,0.7)';
  ctx.lineWidth = highlight ? 5 : 2;
  ctx.strokeRect(6, 6, width - 12, height - 12);

  ctx.textBaseline = 'middle';
  ctx.font = `bold 20px ${FONT_STACK}`;
  ctx.fillStyle = accent;
  const heading =
    kind === 'kill'
      ? highlight ? t(lang, 'GRAN KILL', 'GRANDE KILL') : 'KILL'
      : highlight ? t(lang, 'GRAN PÉRDIDA', 'GRANDE PERDA') : t(lang, 'MUERTE', 'MORTE');
  ctx.fillText(heading, PAD, 38);
  ctx.textAlign = 'right';
  ctx.font = `bold 20px ${FONT_STACK}`;
  ctx.fillStyle = '#f2efe6';
  ctx.fillText(`${shortNumber(e.fame)} de fama`, width - PAD, 38);
  if (value && value.total > 0) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#D4AF37';
    ctx.fillText(`${silverLabel(value.total)} ${t(lang, 'de plata', 'de prata')}`, width / 2, 38);
  }
  ctx.textAlign = 'left';

  const leftX = PAD;
  const rightX = PAD + SIDE_W + MID;
  drawSide(ctx, e.killer, leftX, t(lang, 'ASESINO', 'ASSASSINO'), '#D4AF37', lang);
  drawSide(ctx, e.victim, rightX, t(lang, 'VÍCTIMA', 'VÍTIMA'), '#e63946', lang);

  ctx.textAlign = 'center';
  // Texto y no un símbolo: la fuente incluida no tiene ⚔ y saldría un cuadrado.
  ctx.font = `bold 30px ${FONT_STACK}`;
  ctx.fillStyle = accent;
  ctx.fillText('VS', PAD + SIDE_W + MID / 2, 104);
  ctx.textAlign = 'left';

  await drawEquipment(ctx, e.killer, leftX, 156);
  await drawEquipment(ctx, e.victim, rightX, 156);

  if (partRows) {
    ctx.font = `bold 13px ${FONT_STACK}`;
    ctx.fillStyle = '#D4AF37';
    ctx.fillText(`${t(lang, 'DAÑO Y CURACIÓN', 'DANO E CURA')} · ${e.participants.length} participante${e.participants.length === 1 ? '' : 's'}`, PAD, PART_Y - 16);
    drawParticipants(ctx, parts, PAD, PART_Y, innerW, lang);
  }

  if (invRows) {
    const count = inventory.length;
    ctx.font = `bold 13px ${FONT_STACK}`;
    ctx.fillStyle = '#e63946';
    const label = `${t(lang, 'INVENTARIO DE LA VÍCTIMA', 'INVENTÁRIO DA VÍTIMA')} · ${items(count, lang)}${value && value.inventory > 0 ? ` · ${silverLabel(value.inventory)}` : ''}`;
    ctx.fillText(label, PAD, INV_Y - 16);
    const drawn = await drawInventory(ctx, inventory, PAD, INV_Y, innerW);
    if (drawn < inventory.length) {
      ctx.textAlign = 'right';
      ctx.font = `13px ${FONT_STACK}`;
      ctx.fillStyle = '#8f8a7e';
      ctx.fillText(andMore(inventory.length - drawn, lang), width - PAD, INV_Y - 16);
      ctx.textAlign = 'left';
    }
  }

  ctx.font = `13px ${FONT_STACK}`;
  ctx.fillStyle = '#8f8a7e';
  const date = new Date(e.at).toISOString().replace('T', ' ').slice(0, 16);
  ctx.fillText(`${date} UTC · ${serverLabel(e.server, lang)} · grupo de ${e.groupSize} · evento ${e.id}`, PAD, height - 24);
  return canvas.encode('png'); // En otro hilo: toBuffer pararía el bot mientras comprime.
}
