/**
 * Formato «clip»: una grabación real del juego a pantalla completa, una pregunta desde el primer
 * fotograma y la cifra del bot como remate. Sin pantalla de logo. Sin React: lo usa scripts/clip.ts.
 */
export type ClipProps = {
  /** Archivo dentro de public/ */
  clip: string;
  /** Segundo del clip en el que empieza y segundos que se ven */
  desde: number;
  dur: number;
  /** Qué parte se ve al recortar a vertical: 0 izquierda, 0.5 centro, 1 derecha */
  foco: number;
  /** Titular; *palabras* en recuadro dorado */
  title: string;
  options: string[];
  /** Valor en plata que se revela */
  valor: number;
  /** Tarjeta del killboard (archivo dentro de public/) */
  tarjeta?: string;
  /** Pregunta final */
  ask: string;
  /** Efectos y voz (archivos dentro de public/). Con voz, el sonido del clip baja. */
  sfx?: string;
  voz?: string;
};

export const COUNTDOWN_SECS = 3;
/** Revelación: cifra, tarjeta y pregunta final, todo en la misma pantalla */
export const REVEAL_DUR = 120;

export function clipTimeline(p: Pick<ClipProps, 'dur'>) {
  const reveal = Math.round(p.dur * 30);
  const countdown = Math.max(30, reveal - COUNTDOWN_SECS * 30);
  const secs = Math.floor((reveal - countdown) / 30);
  const total = reveal + REVEAL_DUR;
  const ticks = Array.from({ length: secs }, (_, i) => countdown + i * 30);
  return {
    countdown,
    secs,
    reveal,
    total,
    audio: { total, chat: [], ticks, reveals: [reveal + 22], turn: reveal, turnDur: 0, scenes: [], outro: total - 45 },
  };
}
