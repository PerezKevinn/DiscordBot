/**
 * Tiempos de los videos cortos diarios (30 fps). Sin React: lo usan la composición `Short`
 * y `scripts/daily.ts` (para sincronizar el audio).
 */

/** Escenas reutilizables como «demostración» y su duración en fotogramas */
export const PAYOFF_DUR = {
  ping: 120, // /ping → asistente → Publicar
  roster: 240, // ping publicado, mención al rol, roster que se llena y banca
  mando: 130, // Mando del Caller: ¡A voz! y GG que limpia voz e hilo
  gg: 90, // GG → Repartir loot
  plata: 120, // formulario «Plata y descuentos»
  reparto: 235, // mensaje público del reparto y pagos marcados
  log: 100, // 💎 Importar log de AO Loot Logger
  hora: 180, // ⏰ Cambiar hora desde el Mando
  swaps: 150, // tarjeta de builds con swaps
  lootcorto: 160, // reparto compacto
  tickets: 180, // ticket de reclutamiento con ficha de Albion → Aceptar
  panel: 140, // panel web: tema claro/oscuro y borrador recuperado
  vincular: 135, // /vincular → «¿Eres …?» → vinculado y roles del gremio
  killboard: 150, // canal #killboard con kills y muertes del gremio
  regear: 200, // 🩹 elegir la muerte → solicitud → Aprobar → Marcar entregado
  regearpillo: 150, // regear con armadura de menor tier → ⚠️ Revisar → Rechazar
  killcard: 165, // kill con su tarjeta: equipo, valor, daño e inventario
  rutas: 180, // /ruta buscar → ruta por los portales de Avalon
  compos: 165, // compo compartida con un código → 📥 Importar
  temporada: 150, // fin de temporada: podio final y temporada nueva
  prueba: 165, // bienvenida → 🎁 Probar Premium 7 días → prueba activada
  panelloot: 165, // panel rediseñado: Reparto de loot con resumen y pagos que se marcan
  red: 170, // /red: anuncio de la red de gremios en otro servidor → Me interesa → aviso por privado
  rival: 175, // /rival → informe del gremio rival: horas, estilo, armas, peligrosos y cara a cara
} as const;

export type PayoffKey = keyof typeof PAYOFF_DUR;

/**
 * Las demostraciones se reproducen más lentas que en los videos largos y se quedan quietas al
 * final, para que en el móvil dé tiempo a leer lo que hace el bot.
 */
export const DEMO_SPEED = 0.6;
/** Fotogramas con la escena quieta al final (1,5 s) */
export const DEMO_HOLD = 45;
/** Duración en el corto de una escena de `base` fotogramas */
export const demoDur = (base: number) => Math.ceil(base / DEMO_SPEED) + DEMO_HOLD;

export type ChatLine = { who: string; text: string };

export type ShortProps = {
  /** Gancho: texto grande arriba y chat de Discord con el problema */
  hook: { kicker?: string; title: string; sub?: string; channel?: string; chat: ChatLine[] };
  /** Golpe de giro a pantalla completa, p. ej. «Hasta que llegó *MassUp*» */
  turn: string;
  /** Escenas de demostración, en orden (máx. ~10 s en total) */
  payoff: PayoffKey[];
  /** Cierre */
  tagline: string;
  chips: string[];
  footer?: string;
};

// Ritmo TikTok: el primer mensaje ya está en el fotograma 0 (el inicio no puede verse vacío) y el
// cierre dura 1,5 s y enlaza con el inicio para que el video se repita sin corte.
export const HOOK_CHAT_START = 0;
export const HOOK_CHAT_STEP = 11;
export const TURN_DUR = 34;
export const OUTRO_DUR = 45;
/** Fotogramas finales que funden con el primer fotograma (bucle) */
export const LOOP_DUR = 8;

export function shortTimeline(p: Pick<ShortProps, 'hook' | 'payoff'>) {
  const chat = p.hook.chat.map((_, i) => HOOK_CHAT_START + i * HOOK_CHAT_STEP);
  const hookDur = Math.max(75, (chat[chat.length - 1] ?? 40) + 36);
  const turn = hookDur;
  let t = turn + TURN_DUR;
  const scenes = p.payoff.map((key) => {
    const s = { key, from: t, dur: demoDur(PAYOFF_DUR[key]) };
    t += s.dur;
    return s;
  });
  const outro = t;
  return { chat, hookDur, turn, scenes, outro, total: outro + OUTRO_DUR };
}
