/**
 * Anuncio automático de novedades: al arrancar (es decir, después de cada despliegue), el bot
 * publica en NEWS_CHANNEL_ID las entradas de data/novedades.ts que aún no ha publicado. Si el canal
 * es de anuncios, además las publica para los servidores que lo siguen (crosspost).
 *
 * Variables de entorno:
 *   NEWS_CHANNEL_ID  canal donde se publican (vacío = desactivado)
 *   NEWS_ROLE_ID     rol al que se menciona en cada novedad (opcional)
 *
 * Estado en data/novedades-publicadas.json: { ids: [...] }. La primera vez (sin estado) solo se
 * publican las entradas de los últimos FIRST_RUN_DAYS días según la fecha de su id (o la más
 * reciente si ninguna es tan nueva), y las anteriores se dan por publicadas, para no inundar el canal.
 */
import fs from 'fs';
import path from 'path';
import { ChannelType, Client, EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { Novedad, NOVEDADES } from '../data/novedades';
import { botBrandName } from './plans';
import { reportError, reportInfo } from './alerts';
import { UI_COLORS } from './ui';

const STATE_FILE = path.join(process.cwd(), 'data', 'novedades-publicadas.json');
/** Novedades que se publican como mucho en un arranque; el resto, en el siguiente. */
const MAX_PER_START = 3;
const SNOWFLAKE_RE = /^\d{15,25}$/;
const FIRST_RUN_DAYS = 14;

/**
 * Entradas pendientes de publicar, en orden. Sin estado previo (null), las de los últimos días
 * según la fecha del id ("2026-12-02-…"), o la última si ninguna es reciente.
 * @returns las que hay que publicar y las que se dan por publicadas sin publicarlas.
 */
export function pendingNovedades(all: Novedad[], announced: string[] | null, max = MAX_PER_START, now = Date.now()): { post: Novedad[]; skip: Novedad[] } {
  if (announced === null) {
    const since = now - FIRST_RUN_DAYS * 24 * 60 * 60 * 1000;
    const recent = all.filter((n) => {
      const at = Date.parse(n.id.slice(0, 10));
      return !Number.isNaN(at) && at >= since;
    });
    const post = (recent.length ? recent : all.slice(-1)).slice(-max);
    return { post, skip: all.filter((n) => !post.includes(n)) };
  }
  const done = new Set(announced);
  return { post: all.filter((n) => !done.has(n.id)).slice(0, max), skip: [] };
}

/** Errores de formato de la lista (ids repetidos o vacíos, textos demasiado largos). */
export function validateNovedades(all: Novedad[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const n of all) {
    if (!/^[a-z0-9][a-z0-9-]{2,80}$/.test(n.id)) errors.push(`id no válido: "${n.id}"`);
    if (seen.has(n.id)) errors.push(`id repetido: "${n.id}"`);
    seen.add(n.id);
    if (!n.title.trim() || n.title.length > 256) errors.push(`${n.id}: el título debe tener de 1 a 256 caracteres`);
    if (!n.body.trim() || n.body.length > 4000) errors.push(`${n.id}: el texto debe tener de 1 a 4000 caracteres`);
  }
  return errors;
}

function loadAnnounced(): string[] | null {
  try {
    if (!fs.existsSync(STATE_FILE)) return null;
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as { ids?: string[] };
    return Array.isArray(data.ids) ? data.ids : [];
  } catch (err) {
    // Estado dañado: mejor no publicar nada que repetir anuncios.
    console.error('Estado de las novedades dañado; no se publica nada hasta arreglarlo:', err);
    return NOVEDADES.map((n) => n.id);
  }
}

function saveAnnounced(ids: string[]) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(`${STATE_FILE}.tmp`, JSON.stringify({ ids }), 'utf-8');
    fs.renameSync(`${STATE_FILE}.tmp`, STATE_FILE);
  } catch (err) {
    console.error('No se pudo guardar el estado de las novedades:', err);
  }
}

/** Publica las novedades pendientes. Se llama una vez al arrancar. */
export async function announceNovedades(client: Client): Promise<void> {
  const channelId = process.env.NEWS_CHANNEL_ID?.trim();
  if (!channelId) return;
  if (!SNOWFLAKE_RE.test(channelId)) {
    console.warn('NEWS_CHANNEL_ID no es un id de canal válido; no se publican novedades.');
    return;
  }
  const errors = validateNovedades(NOVEDADES);
  if (errors.length) {
    void reportError('Novedades', new Error(errors.join('; ')));
    return;
  }

  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    console.warn(`No encuentro el canal de novedades ${channelId}, o no es de texto ni de anuncios.`);
    return;
  }
  const me = channel.guild.members.me;
  if (me && !channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    console.warn(`El bot no puede publicar en #${channel.name} (necesita Ver canal, Enviar mensajes e Insertar enlaces).`);
    return;
  }

  const announced = loadAnnounced();
  const { post, skip } = pendingNovedades(NOVEDADES, announced);
  const ids = new Set([...(announced ?? []), ...skip.map((n) => n.id)]);
  if (skip.length) saveAnnounced([...ids]);

  const roleId = process.env.NEWS_ROLE_ID?.trim();
  const mention = roleId && SNOWFLAKE_RE.test(roleId) ? roleId : undefined;
  for (const n of post) {
    try {
      const embed = new EmbedBuilder()
        .setColor(UI_COLORS.brand)
        .setTitle(n.title)
        .setDescription(n.body)
        .setFooter({ text: `${botBrandName()} · novedades` })
        .setTimestamp();
      const msg = await channel.send({
        content: mention ? `<@&${mention}>` : undefined,
        embeds: [embed],
        allowedMentions: mention ? { roles: [mention] } : { parse: [] },
      });
      // Se marca como publicada antes del crosspost: si este falla, no se repite el mensaje.
      ids.add(n.id);
      saveAnnounced([...ids]);
      if (channel.type === ChannelType.GuildAnnouncement) {
        await msg.crosspost().catch((err) => console.warn(`No se pudo publicar la novedad ${n.id} para los seguidores:`, (err as Error).message));
      }
      void reportInfo(`📣 Novedad publicada en #${channel.name}: **${n.title}**`);
    } catch (err) {
      void reportError(`No se pudo publicar la novedad ${n.id}`, err);
      return;
    }
  }
}
