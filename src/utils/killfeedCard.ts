/**
 * Presentación de un evento del killboard: el embed (en todos los planes) y la tarjeta en imagen
 * con el equipo de los dos lados (Premium), con los colores de MassUp. La tarjeta también la usa
 * el regear para mostrar el equipo perdido.
 */
import { createCanvas, SKRSContext2D } from '@napi-rs/canvas';
import { EmbedBuilder, escapeMarkdown } from 'discord.js';
import { apiItemIconUrl, itemFromApiType } from '../data/items';
import { GuildConfig } from '../types/ping';
import { EVENT_SLOTS, EventItem, EventPlayer, EventSlot, itemTierLabel, KillEvent, killboardEventUrl, SERVER_LABEL, shortNumber } from './albion';
import { getApiItemIcon } from './buildCard';
import { FONT_STACK } from './fonts';
import { baseEmbed, UI_COLORS } from './ui';

/** Nombre de un ítem de la API con su tier: "Espada ancha 8.2". Si no está en el catálogo, el id. */
export function eventItemName(item: EventItem | undefined): string {
  if (!item) return '—';
  const name = itemFromApiType(item.type)?.name ?? item.type.replace(/^T\d+_/, '').replace(/@\d+$/, '');
  const tier = itemTierLabel(item.type);
  return tier ? `${name} ${tier}` : name;
}

const esc = (s: string | undefined) => escapeMarkdown(s ?? '');

function sideLine(p: EventPlayer): string {
  const guild = p.guildName ? `${p.allianceTag ? `[${esc(p.allianceTag)}] ` : ''}${esc(p.guildName)}` : 'Sin gremio';
  return `**${esc(p.name)}** · ${guild} · IP **${p.ip}**`;
}

/** Embed de un evento. kind dice si es una kill o una muerte de los nuestros (cambia el color y el título). */
export function buildKillEmbed(config: GuildConfig, e: KillEvent, kind: 'kill' | 'death'): EmbedBuilder {
  const helpers = e.participants
    .filter((p) => p.id !== e.killer.id)
    .sort((a, b) => (b.damage ?? 0) + (b.healing ?? 0) - ((a.damage ?? 0) + (a.healing ?? 0)))
    .slice(0, 5)
    .map((p) => esc(p.name));
  const embed = baseEmbed(config, 'Killboard')
    .setColor(kind === 'kill' ? UI_COLORS.success : UI_COLORS.danger)
    .setTitle(kind === 'kill' ? `⚔️ ${e.killer.name} mató a ${e.victim.name}` : `💀 ${e.victim.name} cayó ante ${e.killer.name}`)
    .setURL(killboardEventUrl(e.id))
    .setDescription(`🗡️ ${sideLine(e.killer)}\n🩸 ${sideLine(e.victim)}`)
    .addFields(
      { name: '✨ Fama', value: shortNumber(e.fame), inline: true },
      { name: '👥 Grupo', value: `${e.groupSize} jugador${e.groupSize === 1 ? '' : 'es'}`, inline: true },
      { name: '🌍 Servidor', value: SERVER_LABEL[e.server], inline: true },
      { name: '⚔️ Arma del asesino', value: eventItemName(e.killer.equipment.MainHand), inline: true },
      { name: '🛡️ Arma de la víctima', value: eventItemName(e.victim.equipment.MainHand), inline: true }
    )
    .setTimestamp(e.at);
  if (helpers.length) embed.addFields({ name: '🤝 Asistencias', value: helpers.join(', ').slice(0, 1024) });
  const weapon = (kind === 'kill' ? e.killer : e.victim).equipment.MainHand;
  if (weapon) embed.setThumbnail(apiItemIconUrl(weapon.type, weapon.quality, 128));
  return embed;
}

// ---------- Tarjeta en imagen ----------

function truncate(ctx: SKRSContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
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

function drawSide(ctx: SKRSContext2D, p: EventPlayer, x: number, label: string, color: string) {
  ctx.textAlign = 'left';
  ctx.font = `bold 13px ${FONT_STACK}`;
  ctx.fillStyle = color;
  ctx.fillText(label, x, 78);
  ctx.font = `bold 24px ${FONT_STACK}`;
  ctx.fillStyle = '#f2efe6';
  ctx.fillText(truncate(ctx, p.name, SIDE_W), x, 106);
  ctx.font = `15px ${FONT_STACK}`;
  ctx.fillStyle = '#b9b2a0';
  const guild = p.guildName ? `${p.allianceTag ? `[${p.allianceTag}] ` : ''}${p.guildName}` : 'Sin gremio';
  ctx.fillText(truncate(ctx, `${guild} · IP ${p.ip}`, SIDE_W), x, 130);
}

/** Genera la tarjeta PNG de un evento: asesino a la izquierda, víctima a la derecha, con su equipo. */
export async function generateKillCard(e: KillEvent, kind: 'kill' | 'death'): Promise<Buffer> {
  const PAD = 28;
  const MID = 90;
  const width = PAD * 2 + SIDE_W * 2 + MID;
  const height = 360;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#08080b');
  bg.addColorStop(1, '#14141a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  const accent = kind === 'kill' ? '#D4AF37' : '#e63946';
  ctx.strokeStyle = kind === 'kill' ? 'rgba(212,175,55,0.7)' : 'rgba(230,57,70,0.7)';
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 6, width - 12, height - 12);

  ctx.textBaseline = 'middle';
  ctx.font = `bold 20px ${FONT_STACK}`;
  ctx.fillStyle = accent;
  ctx.fillText(kind === 'kill' ? 'KILL' : 'MUERTE', PAD, 38);
  ctx.textAlign = 'right';
  ctx.font = `bold 20px ${FONT_STACK}`;
  ctx.fillStyle = '#f2efe6';
  ctx.fillText(`${shortNumber(e.fame)} de fama`, width - PAD, 38);
  ctx.textAlign = 'left';

  const leftX = PAD;
  const rightX = PAD + SIDE_W + MID;
  drawSide(ctx, e.killer, leftX, 'ASESINO', '#D4AF37');
  drawSide(ctx, e.victim, rightX, 'VÍCTIMA', '#e63946');

  ctx.textAlign = 'center';
  // Texto y no un símbolo: la fuente incluida no tiene ⚔ y saldría un cuadrado.
  ctx.font = `bold 30px ${FONT_STACK}`;
  ctx.fillStyle = accent;
  ctx.fillText('VS', PAD + SIDE_W + MID / 2, 104);
  ctx.textAlign = 'left';

  await drawEquipment(ctx, e.killer, leftX, 156);
  await drawEquipment(ctx, e.victim, rightX, 156);

  ctx.font = `13px ${FONT_STACK}`;
  ctx.fillStyle = '#8f8a7e';
  const date = new Date(e.at).toISOString().replace('T', ' ').slice(0, 16);
  ctx.fillText(`${date} UTC · ${SERVER_LABEL[e.server]} · grupo de ${e.groupSize} · evento ${e.id}`, PAD, height - 24);
  return canvas.toBuffer('image/png');
}
