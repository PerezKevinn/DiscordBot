/**
 * Novedades que el bot anuncia automáticamente en el canal NEWS_CHANNEL_ID (ver utils/announcements.ts).
 *
 * Para anunciar algo, añade una entrada al final de la lista (se publican en orden) en el mismo PR
 * que el cambio. Al desplegar, el bot arranca, ve que esa entrada no se ha publicado y la publica
 * una sola vez.
 *
 * - id: único y que no cambie nunca (fecha y tema, p. ej. "2026-12-02-killboard"). Si cambias el
 *   id de una entrada ya publicada, se vuelve a publicar.
 * - Corregir el texto de una entrada ya publicada no la vuelve a publicar.
 * - Texto para Discord (admite **negrita**, listas y enlaces). Como mucho 4000 caracteres.
 */
export interface Novedad {
  id: string;
  title: string;
  body: string;
}

export const NOVEDADES: Novedad[] = [
  {
    id: '2026-12-02-killboard',
    title: '💀 Novedades del killboard',
    body: [
      '**Para todos**',
      '💰 Valor estimado de cada kill y muerte, con precios del mercado de tu región',
      '🎒 Lo que llevaba la víctima en la bolsa',
      '🤝 Quién hizo más daño y curación',
      '🔎 Nuevo filtro de valor mínimo: publica solo las kills que valen la pena',
      '🖼️ Cada kill sale con una tarjeta: equipo de los dos lados, valor, inventario y daño',
      '🩸 Arreglo: las muertes de tu gremio ya se publican',
      '',
      '**Premium** 💎',
      '🔥 Kills grandes destacadas en dorado, con aviso a un rol',
      '🏰 En las ZvZ, un solo mensaje por batalla que se actualiza solo: kills, muertes, plata, top jugadores y rivales',
      '📊 Resumen semanal cada lunes: K/D, plata ganada y perdida, top asesinos, mejor kill y peor muerte',
      '',
      'Actívalo en el panel → pestaña **Killboard**: https://panel.massup.shop',
    ].join('\n'),
  },
];
