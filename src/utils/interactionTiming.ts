/**
 * Diagnóstico de las interacciones caducadas ("Unknown interaction", código 10062).
 *
 * Discord da 3 s para responder a una interacción. Si la respuesta llega más tarde, la interacción
 * ya no existe y la API devuelve 10062. Cuando pasa, se avisa con lo necesario para saber por qué:
 * - cuánto tardó en llegar al bot (si llegó tarde, el proceso estaba ocupado o la red iba lenta),
 * - cuánto tardó el bot en responder,
 * - el mayor bloqueo del proceso (event loop) en el último minuto.
 */
import { monitorEventLoopDelay } from 'perf_hooks';

/** Plazo de Discord para la primera respuesta a una interacción. */
export const INTERACTION_DEADLINE_MS = 3000;

const histogram = monitorEventLoopDelay({ resolution: 20 });
histogram.enable();
let previousMaxMs = 0;
setInterval(() => {
  previousMaxMs = histogram.max / 1e6;
  histogram.reset();
}, 60_000).unref();

/** Mayor bloqueo del proceso, en ms, entre el minuto anterior y el actual. */
export function maxEventLoopBlockMs(): number {
  return Math.round(Math.max(previousMaxMs, histogram.max / 1e6));
}

/** ¿Es el error de una interacción caducada o desconocida? */
export function isExpiredInteractionError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 10062;
}

/**
 * Texto del aviso. receivedAfterMs = cuánto tardó en llegar al bot desde que se pulsó;
 * totalMs = desde que se pulsó hasta que falló la respuesta.
 */
export function describeExpired(where: string, receivedAfterMs: number, totalMs: number, blockMs: number, wsPingMs = -1): string {
  const cause =
    receivedAfterMs >= INTERACTION_DEADLINE_MS
      ? 'llegó al bot cuando el plazo ya había pasado: el proceso estaba ocupado, la conexión con Discord iba lenta o el reloj del servidor está desfasado'
      : blockMs >= 1000
        ? 'el proceso estuvo bloqueado (ver el bloqueo máximo)'
        : totalMs < INTERACTION_DEADLINE_MS
          ? 'se respondió a tiempo: puede que otra instancia del bot con el mismo token respondiera antes'
          : 'la respuesta tardó demasiado';
  return (
    `Interacción caducada en ${where}: llegó al bot a los ${receivedAfterMs} ms y falló la respuesta a los ${totalMs} ms ` +
    `(límite ${INTERACTION_DEADLINE_MS} ms). Bloqueo máximo del proceso en el último minuto: ${blockMs} ms. ` +
    `Latencia con Discord: ${wsPingMs >= 0 ? `${wsPingMs} ms` : 'desconocida'}. Causa probable: ${cause}.`
  );
}
