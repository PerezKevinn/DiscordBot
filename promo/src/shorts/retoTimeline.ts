/**
 * Formato «reto»: videos cortos que piden una respuesta en los comentarios (encuesta, adivinanza,
 * encontrar el error, ranking, juzgar). Sin React: lo usan la composición `Reto` y `scripts/daily.ts`.
 */
import { ChatLine, LOOP_DUR, OUTRO_DUR, PAYOFF_DUR, PayoffKey, TURN_DUR, demoDur } from './timeline';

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
  /** Escena real del bot; `skip` salta fotogramas del principio. `dur` ya no se usa: la escena se ve entera, hasta su resultado */
  | { type: 'escena'; key: PayoffKey; skip?: number; dur?: number }
  /** Respuesta revelada */
  | { type: 'respuesta'; kicker?: string; title: string; sub?: string }
  /**
   * «Haz pausa»: las opciones pasan muy rápido y quien pausa el video se queda con la que salga
   * («esa es tu build del próximo ZvZ»). Se vuelve a ver para pausar en otra y se comenta qué tocó.
   * `icon`: id de ítem de Albion (2H_CLAYMORE…); `scripts/itemIcons.ts` baja el icono a public/items.
   */
  | { type: 'ruleta'; kicker?: string; title: string; items: RuletaItem[]; secs?: number }
  /** ¿Qué prefieres?: pantalla partida roja / azul con «VS»; se comenta 🔴 o 🔵 */
  | { type: 'versus'; kicker?: string; title: string; a: RuletaItem; b: RuletaItem; countdown?: number };

export type RuletaItem = { name: string; icon?: string; emoji?: string };

export type RetoProps = {
  segs: RetoSeg[];
  tagline: string;
  chips: string[];
  /** Llamada a comentar en el cierre, p. ej. «¿1, 2 o 3? Comenta 👇» */
  ask: string;
  /** Video de respuesta: pegatina «Respuesta a @usuario» con su comentario durante el primer segmento */
  replyTo?: { user: string; text: string };
  /** Serie: etiqueta «Parte N» arriba durante todo el video */
  parte?: number;
};

export const Q_ITEM_START = 14;
export const Q_OPTION_STEP = 9;
export const Q_CHAT_STEP = 12;
export const RANK_START = 16;
export const RANK_STEP = 26;
export const ANSWER_DUR = 62;
/** Ruleta: fotogramas que dura cada opción (3 → 10 por segundo: hay que tener suerte para pausar) */
export const SPIN_STEP = 3;
export const SPIN_INTRO = 4;
export const VERSUS_BODY = 70;

/** Orden de la ruleta: barajado fijo para que no se vea la lista en orden */
export const spinOrder = (n: number, count: number) => {
  const out: number[] = [];
  let prev = -1;
  let x = 7;
  for (let k = 0; k < count; k++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    let i = x % n;
    if (i === prev) i = (i + 1) % n;
    out.push(i);
    prev = i;
  }
  return out;
};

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
      return demoDur(PAYOFF_DUR[s.key] - (s.skip ?? 0));
    case 'respuesta':
      return ANSWER_DUR;
    case 'ruleta':
      return SPIN_INTRO + (s.secs ?? 5) * 30;
    case 'versus':
      return VERSUS_BODY + (s.countdown ?? 0) * 30;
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
  const spins: number[] = [];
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
    } else if (s.type === 'ruleta') {
      const d = segDur(s);
      for (let k = SPIN_INTRO; k < d; k += SPIN_STEP) spins.push(from + k);
    } else if (s.type === 'versus') {
      reveals.push(from + 8);
      for (let k = 0; k < (s.countdown ?? 0); k++) ticks.push(from + VERSUS_BODY + k * 30);
    } else scenes.push(from);
  }
  if (turn < 0) turn = segs[1]?.from ?? 0;
  return { segs, outro, total, audio: { total, chat, ticks, reveals, spins, turn, turnDur: TURN_DUR, scenes, outro } };
}

export { LOOP_DUR };
