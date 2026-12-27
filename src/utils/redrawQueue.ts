/**
 * Agrupa los redibujos de un mismo mensaje. Cuando 20 jugadores se anotan a la vez no hacen falta 20
 * imágenes y 20 ediciones: mientras una está en marcha, todos los cambios que llegan comparten la
 * siguiente, que ya sale con el estado final. Además evita que una edición antigua llegue tarde y
 * pise a una más nueva.
 */
interface Slot {
  current: Promise<void>;
  next?: Promise<void>;
}

const slots = new Map<string, Slot>();

/**
 * Ejecuta `draw` para `key`, nunca dos a la vez. Si ya hay uno esperando turno, devuelve ese en vez
 * de añadir otro; por eso `draw` tiene que leer el estado al ejecutarse, no al pedirse.
 * La promesa se rechaza si falla el redibujo que cubre esta petición.
 */
export function coalesceRedraw(key: string, draw: () => Promise<void>): Promise<void> {
  const slot = slots.get(key);
  if (slot?.next) return slot.next;

  if (slot) {
    const next = slot.current
      .catch(() => undefined) // El fallo del anterior ya lo recibió quien lo pidió.
      .then(() => start(key, draw));
    slot.next = next;
    return next;
  }
  return start(key, draw);
}

function start(key: string, draw: () => Promise<void>): Promise<void> {
  const current = Promise.resolve().then(draw);
  const slot: Slot = { current };
  slots.set(key, slot);
  const release = () => {
    if (slots.get(key) === slot && !slot.next) slots.delete(key);
  };
  current.then(release, release);
  return current;
}

/** Mensajes con un redibujo en marcha (para los tests). */
export function pendingRedraws(): number {
  return slots.size;
}
