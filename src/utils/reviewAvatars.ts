/**
 * Fotos de perfil de los autores de las reseñas de la web (src/data/reviews.json). La API de top.gg no
 * las da, así que se piden a Discord con el id de cada autor. Si alguien cambia de foto, la web la
 * cambia sola en un día como mucho.
 */
import type { Client } from 'discord.js';
import reviews from '../data/reviews.json';

const TTL_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
const MAX_BYTES = 200_000;

const cache = new Map<string, { image: Buffer | null; until: number }>();
const pending = new Map<string, Promise<Buffer | null>>();

/** Nombre del autor para la URL: /api/avatar/orimade. Así la web no publica su id de Discord. */
export const reviewSlug = (author: string) => author.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** Foto en WebP de 128 px, o null si no es un autor de la lista, no tiene foto o Discord no responde. */
export async function reviewAvatar(client: Client, slug: string, now = Date.now()): Promise<Buffer | null> {
  const author = reviews.items.find((r) => reviewSlug(r.author) === slug);
  if (!author) return null;
  const hit = cache.get(slug);
  if (hit && now < hit.until) return hit.image;
  let request = pending.get(slug);
  if (!request) {
    request = load(client, author.discordId)
      .then((image) => {
        cache.set(slug, { image, until: now + TTL_MS });
        return image;
      })
      .catch((err) => {
        console.warn(`⚠️ No se pudo leer la foto de ${author.author}:`, err instanceof Error ? err.message : err);
        cache.set(slug, { image: hit?.image ?? null, until: now + RETRY_MS }); // Mientras, la última que hubo.
        return hit?.image ?? null;
      })
      .finally(() => pending.delete(slug));
    pending.set(slug, request);
  }
  return request;
}

async function load(client: Client, discordId: string): Promise<Buffer | null> {
  const user = await client.users.fetch(discordId, { force: true });
  const url = user.avatarURL({ extension: 'webp', forceStatic: true, size: 128 });
  if (!url) return null; // Sin foto propia: la web deja la inicial.
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const image = Buffer.from(await res.arrayBuffer());
  if (image.length > MAX_BYTES) throw new Error('la imagen pesa demasiado');
  return image;
}
