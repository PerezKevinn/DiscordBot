/**
 * Tarjeta del GG: imagen de 1200x630 para compartir al terminar una salida, con el gremio, la
 * salida, la party, la duración, el MVP y, si el killboard está activado, las kills y muertes.
 * Lleva la marca del bot en el pie: cada tarjeta que se comparte fuera de Discord es publicidad.
 *
 * ggCardData() reúne los datos (sin Discord ni canvas, para poder probarlo) y generateGgCard()
 * dibuja la imagen.
 */
import { createCanvas, SKRSContext2D } from '@napi-rs/canvas';
import { ButtonBuilder, ButtonStyle } from 'discord.js';
import { ActivePing, GuildConfig } from '../types/ping';
import { shortNumber } from './albion';
import { drawBeveledRect, drawGuildLogo, drawKingdomEmblem, getInitials, truncateText } from './canvasGenerator';
import { FONT_STACK } from './fonts';
import { StatEvent, summarize } from './killStats';
import { getGuildLogo } from './logo';
import { PointsAward, participantsOf } from './points';
import { PING_MARGIN_MS } from './regear';
import { Lang, t } from './i18n';

/** customId del botón de la tarjeta: ggc:<pingId>. */
export const GG_CARD_PREFIX = 'ggc:';

/** Botón de la tarjeta para una salida terminada con GG, o null si no lo está. */
export function ggCardButton(ping: ActivePing, lang: Lang = 'es'): ButtonBuilder | null {
  if (ping.status !== 'CLOSED') return null;
  return new ButtonBuilder().setCustomId(`${GG_CARD_PREFIX}${ping.id}`).setLabel(t(lang, 'Tarjeta del GG', 'Card do GG')).setEmoji('📸').setStyle(ButtonStyle.Secondary);
}

export const GG_CARD_WIDTH = 1200;
export const GG_CARD_HEIGHT = 630;
/** Nombres de la party que caben en la columna de la derecha. */
const MAX_ROSTER_LINES = 12;

/** Lo que muestra la tarjeta. */
export interface GgCardData {
  guildName: string;
  title: string;
  contentName: string;
  callerName: string;
  players: number;
  /** Duración en minutos; null si no se puede calcular. */
  minutes: number | null;
  /** Kills y muertes de la salida; null si no hay datos del killboard. */
  combat: { kills: number; deaths: number; fame: number; value: number } | null;
  mvp: { name: string; reason: string } | null;
  /** Party por rol: [rol, nombres]. */
  roster: Array<{ role: string; names: string[] }>;
  brand: string;
  site: string;
  lang: Lang;
}

/** Ventana de la salida para el killboard: la misma que usan los regears. */
export function pingWindow(ping: ActivePing, now = Date.now()): { from: number; to: number } {
  const start = Math.max(ping.createdAt || 0, ping.startTimeUnix * 1000 - PING_MARGIN_MS);
  return { from: start, to: (ping.closedAt ?? now) + PING_MARGIN_MS };
}

/**
 * Eventos del killboard que cuentan para la salida. Si algún participante tiene su cuenta de Albion
 * vinculada, solo los de esos personajes; si no, todos los del gremio en esa ventana.
 */
export function eventsForPing(events: StatEvent[], linkedNames: string[]): StatEvent[] {
  if (!linkedNames.length) return events;
  const names = new Set(linkedNames.map((n) => n.toLowerCase()));
  return events.filter((e) => names.has(e.ourName.toLowerCase()));
}

/** Duración de la salida en minutos, desde la hora de salida (o la publicación) hasta el GG. */
export function durationMinutes(ping: ActivePing): number | null {
  if (!ping.closedAt) return null;
  const start = ping.startTimeUnix * 1000 <= ping.closedAt ? ping.startTimeUnix * 1000 : ping.createdAt;
  if (!start || start > ping.closedAt) return null;
  return Math.max(1, Math.round((ping.closedAt - start) / 60_000));
}

/** "1 h 25 min", "40 min". */
export function durationLabel(minutes: number | null, _lang: Lang = 'es'): string {
  if (minutes === null) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Reúne los datos de la tarjeta. `events` ya son los de la salida (ver eventsForPing). */
export function ggCardData(
  config: GuildConfig,
  ping: ActivePing,
  events: StatEvent[],
  award: PointsAward | undefined,
  brand: string,
  site = 'massup.shop',
  lang: Lang = 'es'
): GgCardData {
  const participants = participantsOf(ping);
  const s = events.length ? summarize(events, 1) : null;

  let mvp: GgCardData['mvp'] = null;
  if (s?.topKillers.length) {
    const [name, kills] = s.topKillers[0];
    mvp = { name, reason: `${kills} kill${kills === 1 ? '' : 's'}` };
  } else if (award?.entries.length) {
    const best = [...award.entries].sort((a, b) => b.points - a.points)[0];
    const tied = award.entries.filter((e) => e.points === best.points).length;
    // Si todos tienen lo mismo no hay MVP por puntos.
    if (best.points > 0 && tied === 1) mvp = { name: best.name, reason: `${best.points} ${t(lang, 'puntos', 'pontos')}` };
  }

  const roster: GgCardData['roster'] = [];
  for (const role of ping.roles) {
    const names = (ping.roster[role.id] ?? []).map((u) => u.displayName || u.username);
    if (names.length) roster.push({ role: role.label, names });
  }
  if (ping.bench.length) roster.push({ role: t(lang, 'Banca', 'Reserva'), names: ping.bench.map((u) => u.displayName || u.username) });

  return {
    guildName: config.guildName,
    title: ping.title,
    contentName: ping.contentName,
    callerName: ping.callerName,
    players: participants.length,
    minutes: durationMinutes(ping),
    combat: s ? { kills: s.kills, deaths: s.deaths, fame: s.fameWon, value: s.valueWon } : null,
    mvp,
    roster,
    brand,
    site,
    lang,
  };
}

/** Líneas de la columna de la party: "Rol" seguido de sus nombres, recortado a `max` líneas. */
export function rosterLines(roster: GgCardData['roster'], max = MAX_ROSTER_LINES, lang: Lang = 'es'): Array<{ text: string; head: boolean }> {
  const lines: Array<{ text: string; head: boolean }> = [];
  const total = roster.reduce((n, r) => n + r.names.length, 0);
  let shown = 0;
  for (const r of roster) {
    if (lines.length >= max - 1) break;
    lines.push({ text: `${r.role} (${r.names.length})`, head: true });
    for (const name of r.names) {
      if (lines.length >= max - 1) break;
      lines.push({ text: name, head: false });
      shown++;
    }
  }
  if (shown < total) lines.push({ text: t(lang, `y ${total - shown} más`, `e mais ${total - shown}`), head: true });
  return lines;
}

function statBox(ctx: SKRSContext2D, x: number, y: number, w: number, label: string, value: string, accent = '#FFFFFF') {
  drawBeveledRect(ctx, x, y, w, 96, 10);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = `bold 14px ${FONT_STACK}`;
  ctx.fillStyle = '#B8B8C8';
  ctx.fillText(label.toUpperCase(), x + w / 2, y + 30);
  let size = 36;
  ctx.font = `bold ${size}px ${FONT_STACK}`;
  while (size > 20 && ctx.measureText(value).width > w - 20) {
    size -= 2;
    ctx.font = `bold ${size}px ${FONT_STACK}`;
  }
  ctx.fillStyle = accent;
  ctx.fillText(value, x + w / 2, y + 74);
}

/** Dibuja la tarjeta. Recibe la config ya filtrada por plan (brandForRender) para el logo. */
export async function generateGgCard(data: GgCardData, config: GuildConfig): Promise<Buffer> {
  const L = (es: string, pt: string) => t(data.lang, es, pt);
  const W = GG_CARD_WIDTH;
  const H = GG_CARD_HEIGHT;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Fondo, resplandor y rayado, como el banner del ping.
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070709');
  bg.addColorStop(0.5, '#111117');
  bg.addColorStop(1, '#09090C');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.3, H * 0.2, 20, W * 0.3, H * 0.25, 650);
  glow.addColorStop(0, 'rgba(212, 175, 55, 0.18)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.035)';
  ctx.lineWidth = 1;
  for (let i = -H; i < W + H; i += 30) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + H, H);
    ctx.stroke();
  }

  const gold = ctx.createLinearGradient(0, 0, W, H);
  gold.addColorStop(0, '#FFF1A8');
  gold.addColorStop(0.25, '#D4AF37');
  gold.addColorStop(0.5, '#8A6D1B');
  gold.addColorStop(0.75, '#D4AF37');
  gold.addColorStop(1, '#FFF1A8');
  drawBeveledRect(ctx, 14, 14, W - 28, H - 28, 22);
  ctx.lineWidth = 3;
  ctx.strokeStyle = gold;
  ctx.stroke();
  drawBeveledRect(ctx, 24, 24, W - 48, H - 48, 18);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.stroke();

  // Cabecera: logo, gremio, "¡GG!" y la salida.
  const logo = await getGuildLogo(config);
  if (logo) drawGuildLogo(ctx, logo, 110, 120, 62);
  else drawKingdomEmblem(ctx, 110, 120, 62, getInitials(config));

  const left = 200;
  const leftWidth = 600;
  ctx.textAlign = 'left';
  ctx.font = `bold 18px ${FONT_STACK}`;
  ctx.fillStyle = '#D4AF37';
  ctx.fillText(truncateText(ctx, data.guildName.toUpperCase(), leftWidth), left, 78);

  ctx.font = `bold 64px ${FONT_STACK}`;
  ctx.fillStyle = '#FFE57F';
  const gg = L('¡GG!', 'GG!');
  ctx.fillText(gg, left, 144);
  const ggWidth = ctx.measureText(`${gg} `).width;
  let size = 34;
  ctx.font = `bold ${size}px ${FONT_STACK}`;
  const title = data.title.toUpperCase();
  while (size > 22 && ctx.measureText(title).width > leftWidth - ggWidth) {
    size -= 2;
    ctx.font = `bold ${size}px ${FONT_STACK}`;
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(truncateText(ctx, title, leftWidth - ggWidth), left + ggWidth, 142);

  ctx.font = `17px ${FONT_STACK}`;
  ctx.fillStyle = '#B8B8C8';
  ctx.fillText(truncateText(ctx, `${data.contentName}  •  Caller: ${data.callerName}`, leftWidth), left, 178);

  // Cifras: party y duración siempre; kills, muertes y fama si hay datos del killboard.
  const boxes: Array<[string, string, string?]> = [
    [L('Jugadores', 'Jogadores'), String(data.players)],
    [L('Duración', 'Duração'), durationLabel(data.minutes)],
  ];
  if (data.combat) {
    boxes.push(['Kills', String(data.combat.kills), '#7CFC9A']);
    boxes.push([L('Muertes', 'Mortes'), String(data.combat.deaths), '#FF8A8A']);
    boxes.push([L('Fama', 'Fama'), shortNumber(data.combat.fame), '#FFE57F']);
  }
  const areaX = 52;
  const areaW = 760;
  const gap = 14;
  const boxW = (areaW - gap * (boxes.length - 1)) / boxes.length;
  boxes.forEach(([label, value, accent], i) => statBox(ctx, areaX + i * (boxW + gap), 230, boxW, label, value, accent));

  // MVP.
  drawBeveledRect(ctx, areaX, 350, areaW, 130, 14);
  const mvpBg = ctx.createLinearGradient(areaX, 350, areaX + areaW, 480);
  mvpBg.addColorStop(0, 'rgba(212, 175, 55, 0.20)');
  mvpBg.addColorStop(1, 'rgba(212, 175, 55, 0.04)');
  ctx.fillStyle = mvpBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = gold;
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.font = `bold 16px ${FONT_STACK}`;
  ctx.fillStyle = '#D4AF37';
  ctx.fillText(data.mvp ? L('MVP DE LA SALIDA', 'MVP DA SAÍDA') : 'CALLER', areaX + 30, 392);
  ctx.font = `bold 44px ${FONT_STACK}`;
  ctx.fillStyle = '#FFFFFF';
  const mvpName = data.mvp ? data.mvp.name : data.callerName;
  ctx.fillText(truncateText(ctx, mvpName, areaW - 300), areaX + 30, 448);
  if (data.mvp) {
    ctx.textAlign = 'right';
    ctx.font = `bold 28px ${FONT_STACK}`;
    ctx.fillStyle = '#FFE57F';
    ctx.fillText(data.mvp.reason, areaX + areaW - 30, 446);
  }

  // Party por rol, a la derecha.
  const colX = 850;
  const colW = W - colX - 52;
  drawBeveledRect(ctx, colX, 60, colW, 420, 14);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.font = `bold 16px ${FONT_STACK}`;
  ctx.fillStyle = '#D4AF37';
  ctx.fillText(L('LA PARTY', 'A PARTY'), colX + 24, 96);
  let y = 130;
  const lines = rosterLines(data.roster, MAX_ROSTER_LINES, data.lang);
  if (!lines.length) {
    ctx.font = `16px ${FONT_STACK}`;
    ctx.fillStyle = '#B8B8C8';
    ctx.fillText(L('Nadie se anotó', 'Ninguém se inscreveu'), colX + 24, y);
  }
  for (const line of lines) {
    ctx.font = line.head ? `bold 15px ${FONT_STACK}` : `17px ${FONT_STACK}`;
    ctx.fillStyle = line.head ? '#FFE57F' : '#E6E6EE';
    ctx.fillText(truncateText(ctx, line.head ? line.text : `  ${line.text}`, colW - 40), colX + 24, y);
    y += 28;
  }

  // Pie con la marca.
  ctx.textAlign = 'center';
  ctx.font = `bold 20px ${FONT_STACK}`;
  ctx.fillStyle = '#FFE57F';
  ctx.fillText(`${L('Organizado con', 'Organizado com')} ${data.brand}`, W / 2, H - 82);
  ctx.font = `16px ${FONT_STACK}`;
  ctx.fillStyle = 'rgba(255, 229, 127, 0.7)';
  ctx.fillText(`${L('El bot de gremios de Albion Online', 'O bot de guildas de Albion Online')}  •  ${data.site}`, W / 2, H - 54);

  return canvas.toBuffer('image/png');
}
