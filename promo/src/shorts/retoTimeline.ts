/**
 * Formato «reto»: videos cortos que piden una respuesta en los comentarios (encuesta, adivinanza,
 * encontrar el error, ranking, juzgar). Sin React: lo usan la composición `Reto` y `scripts/daily.ts`.
 */
import { ChatLine, LOOP_DUR, OUTRO_DUR, PAYOFF_DUR, PayoffKey, TURN_DUR } from './timeline';

export type RetoSeg =
  /** Pregunta a pantalla completa: titular, y opciones, chat o imagen; con cuenta atrás opcional */
  | {
      type: 'pregunta';
      kicker?: string;
      title: string;
      sub?: string;
      options?: string[];
      chat?: ChatLine[];
      channel?: string;
      /** Imagen de public/ con el valor tapado (solo `kill-card` por ahora) */
      image?: 'kill-card';
      /** Segundos de cuenta atrás al final de la pregunta */
      countdown?: number;
    }
  /** Top N: los puestos se revelan del último al primero */
  | { type: 'ranking'; kicker?: string; title: string; items: string[] }
  /** Golpe a pantalla completa (como el giro de los cortos diarios) */
  | { type: 'giro'; text: string }
  /** Escena real del bot; `skip` salta fotogramas del principio y `dur` la recorta */
  | { type: 'escena'; key: PayoffKey; skip?: number; dur?: number }
  /** Respuesta revelada */
  | { type: 'respuesta'; kicker?: string; title: string; sub?: string };

export type RetoProps = {
  segs: RetoSeg[];
  tagline: string;
  chips: string[];
  /** Llamada a comentar en el cierre, p. ej. «¿1, 2 o 3? Comenta 👇» */
  ask: string;
};

export const Q_ITEM_START = 14;
export const Q_OPTION_STEP = 9;
export const Q_CHAT_STEP = 12;
export const RANK_START = 16;
export const RANK_STEP = 26;
export const ANSWER_DUR = 62;

/** Momentos (relativos al segmento) en que entra cada mensaje del chat y luego cada opción */
export const questionItems = (s: Extract<RetoSeg, { type: 'pregunta' }>) => {
  const chat = (s.chat ?? []).map((_, i) => Q_ITEM_START + i * Q_CHAT_STEP);
  const after = chat.length ? chat[chat.length - 1] + 18 : Q_ITEM_START;
  const options = (s.options ?? []).map((_, i) => after + i * Q_OPTION_STEP);
  return { chat, options, all: [...chat, ...options] };
};

/** Duración del contenido de la pregunta, sin la cuenta atrás (con opciones y sin cuenta atrás, da tiempo a leerlas) */
export const questionBody = (s: Extract<RetoSeg, { type: 'pregunta' }>) => {
  const { all } = questionItems(s);
  const last = all[all.length - 1] ?? 0;
  const read = s.countdown ? 24 : s.options?.length ? 66 : 40;
  return Math.max(s.image ? 70 : 66, last + read);
};

export const segDur = (s: RetoSeg): number => {
  switch (s.type) {
    case 'pregunta':
      return questionBody(s) + (s.countdown ?? 0) * 30;
    case 'ranking':
      return RANK_START + s.items.length * RANK_STEP + 26;
    case 'giro':
      return TURN_DUR;
    case 'escena':
      return s.dur ?? PAYOFF_DUR[s.key] - (s.skip ?? 0);
    case 'respuesta':
      return ANSWER_DUR;
  }
};

export function retoTimeline(p: Pick<RetoProps, 'segs'>) {
  let t = 0;
  const segs = p.segs.map((s) => {
    const r = { seg: s, from: t, dur: segDur(s) };
    t += r.dur;
    return r;
  });
  const outro = t;
  const total = outro + OUTRO_DUR;
  // Tiempos para el audio (mismo formato que los cortos diarios + ticks y revelaciones)
  const chat: number[] = [];
  const ticks: number[] = [];
  const reveals: number[] = [];
  const scenes: number[] = [];
  let turn = -1;
  for (const { seg: s, from } of segs) {
    if (s.type === 'pregunta') {
      questionItems(s).all.forEach((a) => chat.push(from + a));
      const body = questionBody(s);
      for (let k = 0; k < (s.countdown ?? 0); k++) ticks.push(from + body + k * 30);
    } else if (s.type === 'ranking') {
      s.items.forEach((_, i) => reveals.push(from + RANK_START + i * RANK_STEP));
    } else if (s.type === 'giro') {
      if (turn < 0) turn = from;
      else scenes.push(from);
    } else if (s.type === 'respuesta') {
      reveals.push(from);
    } else scenes.push(from);
  }
  if (turn < 0) turn = segs[1]?.from ?? 0;
  return { segs, outro, total, audio: { total, chat, ticks, reveals, turn, turnDur: TURN_DUR, scenes, outro } };
}

export { LOOP_DUR };
