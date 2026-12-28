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
  {
    id: '2026-12-02-rutas',
    title: '🧭 Nuevo: rutas por los Caminos de Avalon',
    body: [
      'Registra los portales de Avalon que encuentre tu gremio y deja que el bot calcule la ruta más corta.',
      '',
      '🌀 `/ruta portal`: apunta un portal y el tiempo que le queda (`3h20`, `45m`…)',
      '🧭 `/ruta buscar`: ruta de cualquier zona a otra, al **HO**, al **continente real**, a la **ciudad real** o a la **ciudad portal** más cercana',
      '🛡️ Opción para evitar zonas rojas y negras',
      '🗺️ Canal fijo con el tablero de portales activos, que se actualiza solo y borra los que se cierran',
      '📣 Publica una ruta para el gremio y se marca como caducada cuando se cierra un portal',
      '',
      'Un admin lo configura con `/ruta configurar`: canal, quién registra portales y la zona del HO.',
    ].join('\n'),
  },
  {
    id: '2026-12-02-prueba-premium',
    title: '🎁 Prueba Premium 7 días gratis',
    body: [
      'Si estás en este servidor, ya puedes probar **Premium** en el tuyo durante **7 días**, gratis y sin tarjeta.',
      '',
      '1️⃣ En tu servidor, escribe `/plan` (necesitas *Gestionar servidor*)',
      '2️⃣ Pulsa **🎁 Probar Premium 7 días**',
      '',
      'También desde el panel: https://panel.massup.shop → pestaña **Plan**.',
      'Una prueba por servidor. Al terminar vuelve a Gratis sin perder nada de lo configurado.',
    ].join('\n'),
  },  {
    id: '2026-12-02-compos-compartidas',
    title: '🔗 Comparte tus compos y builds con un código',
    body: [
      'Pasa una compo entera (roles, cupos, builds y swaps) a otro gremio con un código corto.',
      '',
      '📤 `/compo compartir`: genera el código de uno de tus contenidos, por ejemplo `MU-7KQ3-PX9A`',
      '👀 `/compo ver`: mira la compo de un código, con la tarjeta de builds, antes de importarla',
      '📥 `/compo importar`: la añade a tu servidor como contenido nuevo o sustituyendo uno',
      '',
      'También en el panel → **Contenidos**: botón **🔗 Compartir** en cada contenido e **Importar con código**.',
      '¿Tienes una compo que funciona? ¡Compártela en el servidor! 👇',
    ].join('\n'),
  },
  {
    id: '2026-12-05-limite-voz',
    title: '🔊 Límite de personas en la voz temporal',
    body: [
      'Ahora eliges si la voz de cada ping tiene límite de personas o no:',
      '',
      '♾️ **Sin límite**: como hasta ahora',
      '👥 **Tamaño de la party**: si la compo es de 7, la voz admite 7',
      '🔢 **Un número**: de 1 a 99 personas',
      '',
      'Se configura por contenido en el panel → **Contenidos** → editar → **Opciones del ping**: https://panel.massup.shop',
      '-# El staff con el permiso *Mover miembros* puede entrar aunque la voz esté llena.',
    ].join('\n'),
  },
  {
    id: '2026-12-07-panel-idiomas',
    title: '🌎 El panel, en inglés y portugués',
    body: [
      'El panel web ya está en **español**, **inglés** y **portugués**: cámbialo con el selector de idioma de la cabecera.',
      '',
      '🇬🇧 Ideal si en tu gremio hay oficiales que no hablan español',
      '🇧🇷 La web massup.shop también está en los tres idiomas',
      '',
      'Panel: https://panel.massup.shop',
      '-# Los comandos y mensajes del bot en Discord siguen en español.',
    ].join('\n'),
  },
  {
    id: '2026-12-07-paypal',
    title: '💳 Premium desde cualquier país con PayPal',
    body: [
      'Ahora puedes pagar Premium desde cualquier país, en dólares:',
      '',
      '🌎 **PayPal o tarjeta**: con tu cuenta PayPal o con cualquier tarjeta de débito o crédito, sin crear cuenta',
      '💵 **US$4.99** al mes · US$12.99 por 3 meses · US$44.99 por 12 meses',
      '🇨🇴 En Colombia sigues pagando en pesos con **Mercado Pago** (tarjeta, PSE o Efecty)',
      '',
      'Pago único y sin renovación automática: los días se suman al Premium que ya tengas.',
      'Cómpralo en el panel → pestaña **Plan**: https://panel.massup.shop',
    ].join('\n'),
  },
  {
    id: '2026-12-15-planes',
    title: '🛡️ Nuevos planes: Aprendiz, Adepto, Maestro y Anciano',
    body: [
      'Lo básico sigue siendo **gratis para siempre**. Ahora hay más formas de mejorar tu servidor:',
      '',
      '🪵 **Aprendiz** · gratis: pings, tickets, puntos, loot, regear, banco, killboard y alertas',
      '⚔️ **Adepto** · $7.000 COP o US$1.99 al mes: tu marca y logo, sin «Creado con MassUp», más pings y contenidos, loot logger y transcripciones HTML',
      '🛡️ **Maestro** · $15.000 COP o US$4.99 al mes: todo lo de Adepto, temporadas de ranking, killboard de 3 gremios, banco y regear completos',
      '👑 **Anciano** · $30.000 COP o US$8.99 al mes: los límites más altos para gremios grandes y alianzas',
      '',
      '💸 3 y 12 meses salen con hasta **30 % de descuento**.',
      '🔄 ¿Cambias de plan? Los días que te queden se convierten según su valor; no pierdes nada.',
      '✅ Si ya tenías Premium, ahora es **Maestro**, con los mismos días.',
      '',
      'Compáralos en el panel → pestaña **Plan**: https://panel.massup.shop',
    ].join('\n'),
  },
  {
    id: '2026-12-16-banco-loot',
    title: '🏦 El banco ahora tiene dos economías: plata y loot',
    body: [
      'Cada miembro tiene ahora dos saldos en `/banco saldo`:',
      '',
      '🪙 **Plata**: depósitos, regears pagados en plata y ajustes. Sus retiros salen de la **tesorería** del gremio.',
      '🎒 **Loot**: lo acredita un banquero con `/banco loot jugador +5m` (o `-1m` para restar). Se paga con **items** en el juego y no toca la tesorería.',
      '',
      '📤 `/banco retirar` y `/banco transferir` tienen la opción **tipo**: plata o loot.',
      '🔄 El efectivo y el banco que ya tenías se juntaron en tu saldo de plata; no se perdió nada.',
      '🗑️ `/banco guardar` desaparece: ya no hace falta.',
      '',
      'Gratis para todos los servidores. Gestiónalo en el panel → pestaña **Banco**: https://panel.massup.shop',
    ].join('\n'),
  },
  {
    id: '2026-12-16-canal-por-contenido',
    title: '📺 Cada contenido, su canal',
    body: [
      'Tirar un ping ahora es más rápido: en `/ping` solo eliges el **contenido** y la **hora**, y se publica.',
      '',
      '📺 El canal se configura por contenido en el panel → **Contenidos** → Opciones del ping (ZvZ en #zvz, gankeo en #gank…)',
      '🧭 Sin canal propio, el ping sale en el canal de pings por defecto (Ajustes) y, si tampoco hay, donde usaste `/ping`',
      '⚠️ El panel avisa si un canal ya no existe o si al bot le faltan permisos para publicar',
      '🔓 Los canales elegidos en el panel pueden ser de solo lectura para los jugadores: basta con que el Caller los vea',
      '👀 El asistente de `/ping` avisa antes de publicar si el canal ya no existe o si al bot le faltan permisos',
      '🎨 Los roles de la compo admiten cualquier emoji, también los de tu servidor',
      '♻️ Restablecer las plantillas ya no borra los canales de los contenidos que siguen',
      '',
      'Disponible en todos los planes. Configúralo en https://panel.massup.shop',
    ].join('\n'),
  },
  {
    id: '2026-12-16-canal-alertas',
    title: '📢 Elige dónde se publican las alertas',
    body: [
      'Las alertas rápidas ya no tienen que salir en el canal donde se lanzan:',
      '',
      '📢 **Canal general de alertas** · gratis: todas las alertas del gremio salen en el canal que elijas',
      '🎯 **Canal por tipo de alerta** · desde ⚔️ Adepto: cada alerta guardada puede ir a su propio canal (la de defensa a #defensa, la de gank a #pvp…), que manda sobre el general',
      '🔗 Si la alerta sale en otro canal, quien la lanzó recibe en privado el enlace al mensaje',
      '⚠️ El panel avisa si el bot no puede ver el canal, escribir en él o mencionar a @everyone',
      '',
      'Si no eliges canal, todo sigue como antes: la alerta sale donde se lanza.',
      'Configúralo en el panel → pestaña **Alertas**: https://panel.massup.shop',
    ].join('\n'),
  },
  {
    id: '2026-12-16-ajuste-planes',
    title: '⚖️ Ajuste de planes y precios',
    body: [
      'Para mantener MassUp en marcha y seguir mejorándolo, ajustamos los planes. Lo básico sigue siendo gratis.',
      '',
      '🪵 **Aprendiz** · gratis: 2 pings a la vez, 3 contenidos, 2 tipos de ticket, 2 alertas guardadas, roles de Albion revisados una vez al día y 7 días de historial de loot, regear y banco',
      '⚔️ **Adepto** · $9.000 COP o US$2.99 al mes: 5 pings, 8 contenidos, tu marca, 5 alertas y 90 días de historial de regear y banco',
      '🛡️ **Maestro** · $18.000 COP o US$5.99 al mes: 15 pings, los 16 tipos de contenido de Albion y todas las herramientas',
      '👑 **Anciano** · $32.000 COP o US$9.99 al mes: 25 pings, 25 contenidos y los límites más altos',
      '',
      '✅ Si ya tienes más contenidos o tipos de ticket de los que permite tu plan, no pierdes nada: se conservan y los puedes editar. Las alertas guardadas de más quedan guardadas, pero solo se usan las que permite tu plan.',
      '💳 Los planes ya pagados y los códigos entregados se respetan hasta que venzan.',
      'Compara los planes en https://www.massup.shop/#planes',
    ].join('\n'),
  },
  {
    id: '2026-12-16-contenidos-albion',
    title: '🧩 Plantillas para todo Albion y rol de aviso en cada contenido',
    body: [
      '🗺️ **16 plantillas**, una por cada tipo de contenido de grupo de Albion. Nuevas: Small scale / roaming, Liga de Cristal, Profundidades, Jefes de mundo, Núcleos y esferas de poder, y Transporte de carga. Las reciben los servidores nuevos y quien restablece sus plantillas',
      '🔔 **Rol a mencionar** en el editor de cada contenido: elige a quién avisa cada salida desde el mismo sitio donde armas la compo y las builds',
      '',
      'Tipos de contenido por plan: 🪵 Aprendiz 3 · ⚔️ Adepto 8 · 🛡️ Maestro los 16 · 👑 Anciano 25, con variantes. Si ya tienes más, se conservan.',
      'Configúralo en el panel → **Contenidos y builds**: https://panel.massup.shop',
    ].join('\n'),
  },
  {
    id: '2026-12-18-rival',
    title: '🛡️ Nuevo: /rival, conoce a tu enemigo',
    body: [
      'Escribe `/rival` y el nombre de un gremio de Albion y MassUp te arma su informe con sus últimas kills del killboard:',
      '🕒 **Cuándo salen**: sus horas de más actividad (hora del juego)',
      '🗡️ **Qué usan**: las armas que más llevan',
      '☠️ **Quién es peligroso**: sus jugadores con más kills',
      '🎯 **Cómo juegan**: gankeo, grupos o masa, IP media y a qué gremios cazan',
      '⚖️ **Cómo les va contra ellos**: si tienes el killboard activo, kills, muertes, plata y quién los caza más en el último mes',
    ].join('\n'),
  },
  {
    id: '2026-12-18-red-de-gremios',
    title: '🌐 Nuevo: la red de gremios MassUp',
    body: [
      'Todos los servidores con MassUp ahora comparten un tablón. Busca mercenarios para tu ZvZ, ofrece a tu gente, propone alianzas o NAP, o recluta jugadores, y tu anuncio llega a los gremios de tu servidor de Albion.',
      '',
      '⚙️ Un admin elige el canal de la red con `/red configurar canal` (y qué tipos de anuncio quiere recibir)',
      '📢 Publica con `/red publicar`: tipo, mensaje y, si quieres, hora, IP mínima, plazas y pago',
      '📨 Quien pulse **Me interesa** te llega por privado para que hablen',
      '🛡️ Sin enlaces ni invitaciones, los anuncios duran 24 h y se pueden reportar',
      '',
      'Anuncios abiertos a la vez: 🪵 Aprendiz 1 · ⚔️ Adepto 2 · 🛡️ Maestro 3 · 👑 Anciano 5.',
    ].join('\n'),
  },
  {
    id: '2026-12-18-portugues',
    title: '🇧🇷 MassUp ahora habla portugués',
    body: [
      'Un admin escribe `/idioma` y elige **Português**, y el bot responde en portugués en ese servidor:',
      '📣 El mensaje del ping, el banner, el menú de roles y los botones',
      '👑 El Mando del Caller y el asistente de `/ping`',
      '🖥️ El panel fijo de Callers y la bienvenida',
      '',
      'Los servidores nuevos con Discord en portugués de Brasil ya empiezan en portugués. Los contenidos y roles que creaste en el panel no cambian.',
      '¿Conoces un gremio brasileño? Pásales el bot. 🙌',
    ].join('\n'),
  },
  {
    id: '2026-12-27-limites-al-bajar-de-plan',
    title: '🔒 Cambia lo que pasa al terminar un plan',
    body: [
      'Hasta ahora, los contenidos y tickets creados con un plan de pago se podían seguir usando y editando al volver a uno menor. Desde hoy se aplican los límites de cada plan:',
      '',
      '🧩 **Contenidos activos**: 🪵 Aprendiz 3 · ⚔️ Adepto 8 · 🛡️ Maestro 16 · 👑 Anciano 25',
      '🎫 **Tipos de ticket activos**: 2 · 5 · 10 · 15',
      '📋 **Paneles de tickets activos**: 1 · 2 · 5 · 10',
      '',
      '✅ **No se borra nada.** Lo que pasa del límite queda guardado y bloqueado, y vuelve entero al subir de plan',
      '🔁 **Tú eliges qué queda activo**: en el panel, pulsa «Usar en lugar de…» en lo que esté bloqueado. Si cambias los tickets, pulsa después «Actualizar en Discord»',
      '📨 Los pings publicados y los tickets ya abiertos siguen funcionando igual',
      '',
      'Esto también afecta a los servidores que ya tenían más de lo que permite su plan. Revísalo en https://panel.massup.shop',
    ].join('\n'),
  },
];
