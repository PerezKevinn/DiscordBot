# MassUp — Bot de Discord para gremios de Albion Online

MassUp es el centro de mando de tu gremio en Discord. Organiza, convoca y conquista.

🌐 **Web:** [massup.shop](https://www.massup.shop) · ⚙️ **Panel:** [panel.massup.shop](https://panel.massup.shop) · 📖 [Comandos](https://www.massup.shop/comandos) · 💬 [Soporte](https://discord.gg/PwePmR8gak)

**Módulos:**
- **Pings de contenido**, con roster por roles para **Gankeo, Grupales, Azules, Dorados, Ava, Facciones, ZvZ/CTA, Hellgate, Rastreo, Escolta** y los que cada servidor cree.
- **Puntos de actividad** con ranking.
- **Tickets** (reclutamiento, soporte…) con la **ficha de Albion** del aspirante: PvP, PvE, recolección y gremios anteriores.

Más módulos de gestión de gremio irán sumándose.

## Cómo funciona

- `/ping` (o el botón del panel) abre un asistente privado: el Caller elige el contenido, la hora de salida y a quién avisar (botón 🔔: el rol, @everyone, @here o nadie), y publica. El resto sale del contenido en el panel web: lugar de maseo, IP/tier, montura, compo de roles y **canal de publicación**.
- Canal del ping: el del contenido (Contenidos → Opciones del ping); si no tiene, el canal de pings por defecto (Ajustes) y, si tampoco hay, el canal donde se usó `/ping` o el panel de Callers. El panel avisa si el canal ya no existe o al bot le faltan permisos (Ver canal, Enviar mensajes, Insertar enlaces y Adjuntar archivos).
- El ping sale con banner, roster por rol (los jugadores se anotan desde el menú), banca si el rol está lleno, voz temporal e hilo de builds.
  Cada contenido elige en el panel si su voz temporal tiene límite de personas: sin límite, el tamaño de la party o un número (1 a 99).
- El Caller tiene el **Mando Caller** en privado (al publicar y con `/mando`): *En ruta*, *¡Todos a voz!*, *GG* y *Cancelar*. GG y Cancelar borran la voz y el hilo.
- Limpieza automática: si la party usó la voz y la deja vacía 10 min, el ping se cierra y se borran voz e hilo.
  Si nadie entró nunca a la voz, se borra 30 min después de la salida. Cualquier ping abierto se cierra a las 6 h.
- **Tickets:** el panel de tickets (se publica desde el panel web) tiene un botón por tipo. Cada ticket abre un canal o hilo
  privado con el autor y el staff, con *Atender*, *Cerrar* (transcripción al canal de registro), *Reabrir* y *Borrar*.
  En los de reclutamiento el bot pide el personaje y el servidor de Albion, publica su ficha y el staff puede
  *Aceptar* (roles y apodo automáticos) o *Rechazar*.
- **Vínculo de Albion:** cada jugador conecta su Discord con su personaje (`/vincular`). Si el servidor lo pide, un oficial
  lo aprueba en el canal de registro o en el panel. El bot da roles por gremio o alianza del juego y los revisa cada pocas
  horas con una petición de miembros por gremio; un rol solo se quita tras dos revisiones confirmadas seguidas y una
  retirada masiva se retiene hasta que la confirme un oficial.
- **Killboard:** cada 3 min el bot pide las kills de los gremios que sigue el servidor (`/events?guildId`) y, para las
  muertes (que esa ruta no da), revisa la fama de muertes de sus miembros y pide las muertes de quien haya muerto.
  Cada evento sale con un embed corto y una tarjeta en imagen con el equipo de los dos lados, el inventario de la
  víctima, el daño y la curación de los participantes y el valor estimado de lo que perdió (precios del
  [Albion Online Data Project](https://www.albion-online-data.com), orientativos), con filtros de tipo, fama y valor
  mínimo. En Premium, además: canal aparte para muertes; IP mínima; los vinculados que juegan fuera del gremio; destacar las kills
  grandes con mención a un rol; agrupar las peleas grandes en un resumen de batalla que se va editando, y un resumen
  semanal los lunes a las 12:00 UTC.
- **Rutas:** el mapa del mundo sale de `src/data/zoneCatalog.json` (843 zonas y sus conexiones fijas, generado con
  `npm run zones:update` desde ao-bin-dumps). Los portales de los Caminos de Avalon los registra el gremio con
  `/ruta portal` y caducan al cerrarse. `/ruta buscar` calcula la ruta con menos saltos a una zona, al HO, al continente
  real, a la ciudad real o a la ciudad portal más cercana, con opción de evitar zonas rojas y negras. En el canal fijo
  hay un tablero de portales activos que se actualiza solo, y las rutas publicadas se marcan como caducadas.
- **Regear:** el jugador vinculado pulsa *🩹 Regear* en el ping (desde *En ruta*) o usa `/regear`. El bot busca sus
  muertes en el killboard que caen en la salida (de 30 min antes de la hora de salida a 30 min después del GG), compara
  el equipo perdido con la build de su rol y sus swaps y con el tier del ping, y manda la solicitud al canal de regear.
  Los oficiales la aprueban o rechazan y la marcan como entregada en Discord o en el panel. La API no da el mapa de la muerte.
- **Gremios rivales (`/rival`):** pide las últimas kills del gremio (hasta 153, la misma ruta `/events?guildId` del
  killboard) y saca sus horas de actividad en UTC, armas más usadas, jugadores con más kills, tamaño de grupo, IP media
  y los gremios a los que caza. Si el servidor tiene el killboard activo, añade el cara a cara de los últimos 35 días
  (sale de `killstats`). La API solo da las kills del gremio, no sus muertes. Cada gremio se guarda 20 min en memoria;
  no se escribe nada en la base.
- **Red de gremios (`/red`):** tablón compartido entre los servidores con MassUp. Un servidor elige su canal de la
  red con `/red configurar` (y qué tipos recibe) y desde entonces puede publicar con `/red publicar`: busco
  mercenarios, ofrezco mercenarios, alianza o NAP, o reclutamiento. Cada anuncio llega al canal de la red de los
  servidores del mismo servidor de Albion (el de los vínculos de Albion), dura 24 h y sale con *Me interesa*, que
  avisa por privado a quien publicó con el usuario y el servidor del interesado, y *Reportar*. El texto se limpia de
  enlaces, invitaciones y menciones. Anuncios abiertos a la vez: 1 gratis, 2 Adepto, 3 Maestro y 5 Anciano, con 10 min
  entre dos anuncios del mismo servidor. Con reportes de 3 servidores distintos el anuncio se retira solo, y cada reporte
  llega a `ALERT_WEBHOOK_URL`. El dueño del bot modera con `/red-admin vetar|permitir|quitar`. Al cerrarse, caducar o
  retirarse, el bot quita los botones de todas las copias. Tablas `network_*` de la base (esquema v3).
- **Ficha de Albion:** sale de la API pública del juego (gameinfo). Los gremios anteriores se sacan de los últimos
  kills y muertes del jugador y de lo que el bot ha visto en consultas anteriores (`data/albion/players.json`).

## Comandos

Discord es para **usar** el bot (tirar pings, anotarse, mandar la party). Toda la **configuración** (contenidos, compos, builds, avisos, canales, marca y logo) se hace en el [panel web](https://panel.massup.shop).


| Comando | Quién | Qué hace |
|---|---|---|
| `/ping` | Callers | Arma un ping |
| `/alerta` | Callers | Alerta rápida con @everyone, @here o un rol. Alertas guardadas de un clic en `/panel-ping` (2 gratis; 5, 15 o 25 según el plan), tiempos de espera y canal de publicación (general gratis; por tipo de alerta desde Adepto; sin canal, donde se lanza); se configura en la pestaña Alertas del panel |
| `/panel-ping` | Gestionar mensajes | Pone el panel fijo de Callers en un canal (se personaliza en el panel web; color, imagen y emojis con Premium) |
| `/panel` | Gestionar servidor | Enlace al panel web, donde se configura **todo** |
| `/plan` | Todos | Plan del servidor y qué incluye |
| `/ranking [temporada]` | Todos | Ranking de la temporada actual o de una anterior (su clasificación final) |
| `/puntos [jugador]` | Todos | Puntos y puesto de un jugador |
| `/loot repartir salida` | Caller, tesorería u oficial | Reparte el loot de una salida terminada a partes iguales (importar el log del loot logger: Premium) |
| `/loot pendientes [jugador]` | Todos | Plata de loot que te deben |
| `/loot historial` | Todos | Últimos repartos de loot (Premium: todo el historial) |
| `/loot guia [publicar]` | Todos | Cómo instalar y usar AO Loot Logger |
| `/banco saldo\|ranking\|historial\|retirar\|transferir\|tesoreria` | Todos | Banco del gremio con dos saldos: 🪙 plata (sus retiros salen de la tesorería) y 🎒 loot (se paga con items en el juego). `retirar` y `transferir` tienen la opción `tipo` (plata o loot) |
| `/banco depositar\|loot\|ajustar` | Banqueros | Depósito de plata, loot con signo (`+5m`, `-1m`) y ajuste de plata |
| `/stats personaje [servidor]` | Todos | Ficha de Albion de un jugador |
| `/rival gremio [servidor]` | Todos | Informe de un gremio rival: horas de actividad, armas, jugadores peligrosos, a quién caza y, con el killboard activo, cómo nos va contra él |
| `/red publicar\|cerrar\|configurar` | Gestionar servidor o Caller (configurar: Gestionar servidor) | Red de gremios MassUp: anuncios entre servidores con el bot |
| `/vincular personaje [servidor]` | Todos | Vincula tu Discord con tu personaje de Albion (roles automáticos del gremio) |
| `/desvincular` | Todos | Quita tu vínculo y los roles de Albion |
| `/regear [salida] [evento]` | Vinculados | Pide el regear de una muerte (también con el botón 🩹 del ping) |
| `/compo compartir\|ver\|importar` | Callers y admins (importar: Gestionar servidor) | Comparte una compo con sus builds con un código (`MU-XXXX-XXXX`) y la importa en otro servidor |
| `/ruta buscar\|portal\|quitar\|portales\|configurar` | Todos (configurar: Gestionar servidor) | Rutas por el mapa con los portales de Avalon que registra el gremio |
| `/ticket añadir\|quitar\|renombrar\|cerrar` | Staff del ticket (cerrar: también el autor) | Gestiona el ticket del canal |
| `/votar` | Todos | Enlaces para votar por el bot en top.gg y otros directorios, y cuándo puedes volver a votar |
| `/canjear` | Gestionar servidor | Canjea un código de Premium |
| `/plan-admin` | Solo `BOT_OWNER_ID`, solo en tu servidor | Da o quita Premium a un servidor |
| `/red-admin vetar\|permitir\|quitar` | Solo `BOT_OWNER_ID`, solo en tu servidor | Saca o devuelve un servidor a la red de gremios y retira anuncios |

`@here` / `@everyone` solo aparecen en el asistente para quien ya tiene ese permiso en Discord.

## Gratis vs Premium

Los límites están en `src/utils/plans.ts` (`PLAN_LIMITS`). Ahora mismo:

Cuatro planes, de menos a más (`PLAN_LIMITS` en `src/utils/plans.ts`). Lo básico es siempre gratis.

| | 🪵 Aprendiz (gratis) | ⚔️ Adepto | 🛡️ Maestro | 👑 Anciano |
|---|---|---|---|---|
| Pings abiertos a la vez | 2 | 5 | 15 | 25 |
| Tipos de contenido | 3 | 8 | 16 (todos los de Albion) | 25 (con variantes) |
| Marca propia (logo, nombre, siglas, lema, color) | — | ✅ | ✅ | ✅ |
| Pie "Creado con MassUp" | Sí | No | No | No |
| Ranking de puntos | Top 10 | Top 15 | Temporadas, ajustes, top 25 | Temporadas, ajustes, top 25 |
| Paneles / tipos de ticket | 1 / 2 | 2 / 5 | 5 / 10 | 10 / 15 |
| Gremios anteriores en la ficha y transcripción HTML | — | ✅ | ✅ | ✅ |
| Loot logger, historial y CSV del loot | — | ✅ | ✅ | ✅ |
| Reglas de rol de Albion / revisión | 1 / 24 h | 2 / 6 h | 5 / 1 h | 10 / 1 h |
| Killboard | 1 gremio | 1 gremio | 3 gremios y extras | 6 gremios y extras |
| Historial de loot, regear y banco sin su función pro | 7 días | 90 días (el loot, completo) | Completo | Completo |
| Regear y banco pro (historial, CSV, plata) | — | — | ✅ | ✅ |
| Panel de Callers con estilo / alertas guardadas | — / 2 | ✅ / 5 | ✅ / 15 | ✅ / 25 |
| Canal de alertas: general / por tipo | ✅ / — | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ |

Precios por defecto (1 mes): Adepto $9.000 COP o US$2.99, Maestro $18.000 o US$5.99, Anciano $32.000 o US$9.99; 3 y
12 meses salen con ~15 % y ~25-30 % de descuento. Si un servidor ya tiene más contenidos, tipos de ticket o alertas
guardadas que su plan (porque bajó de plan o bajaron los límites), conserva lo que tiene, pero no puede añadir más. Los contenidos de más quedan bloqueados (se pueden borrar, no publicar ni editar), los tipos y paneles de tickets de más no abren tickets nuevos (los abiertos siguen) y las alertas de más no se usan hasta subir de plan. Quedan activos los primeros de cada lista, y en el panel se elige cuáles. Al cambiar de plan, los días que quedan se convierten por su valor
(precio mensual en USD de cada plan) y luego se suman los comprados; un reembolso descuenta los días de la orden
convertidos al plan actual. Los servidores con Premium de antes quedan en Maestro (`premiumTier` vacío = Maestro).

Formas de tener un plan de pago (todas pasan por `getEffectiveTier()`, que da el plan más alto vigente):

- **Mercado Pago** (Checkout Pro, COP), para Colombia: paquetes de pago único por plan desde el panel. Los precios se
  cambian con `ADEPT_PRICE_*`, `PREMIUM_PRICE_*` (Maestro) y `ELDER_PRICE_*` (`_1M`, `_3M`, `_12M`). Credenciales en
  `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` y `MP_TEST` (ver `.env.example`).
- **Polar** (polar.sh, USD), para el resto del mundo: Polar cobra con tarjeta como vendedor registrado (incluye los
  impuestos de cada país) y paga a una cuenta bancaria de Colombia. Un solo producto de pago único (`POLAR_PRODUCT_ID`)
  y el precio de cada plan y paquete sale de `*_PRICE_USD_*`. Token en `POLAR_ACCESS_TOKEN`, avisos firmados en
  `<PANEL_URL>/webhooks/polar` con `POLAR_WEBHOOK_SECRET`, y `POLAR_TEST` (sandbox salvo `false`). El cobro se
  comprueba al volver de Polar, por webhook y en una revisión cada 20 min, siempre consultando la orden a la API.
  Los precios en dólares se cambian con `ADEPT_PRICE_USD_*`, `PREMIUM_PRICE_USD_*` y `ELDER_PRICE_USD_*`. Con las dos
  pasarelas activas, el panel muestra un selector y destaca Mercado Pago a quien parece estar en Colombia.
- **Suscripción de Discord** (App Subscriptions), si se configura `PREMIUM_SKU_ID`: da Maestro.
- **Códigos** que se canjean con `/canjear` (cada código lleva su plan), y activación manual con `/plan-admin`.
- **Prueba de 7 días de Maestro** por unirse al servidor de soporte (`SUPPORT_GUILD_ID`, por defecto `GUILD_ID`): botón en la
  bienvenida, en `/plan` y en la pestaña Plan del panel. Una por servidor y por usuario, y solo en servidores que nunca
  han tenido un plan de pago (se comprueba en el historial).

Al añadir el bot a un servidor nuevo, envía una bienvenida (al canal de sistema o, si no puede, por privado al dueño)
con los primeros pasos, el enlace al soporte (`SUPPORT_INVITE_URL`), cómo seguir `#novedades` y la prueba de Premium.

## Instalación

1. `npm install`
2. Copia `.env.example` a `.env` y rellena `DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_ID`, `BOT_OWNER_ID`.
3. `npm run dev` (con `DEV_MODE=true` los comandos aparecen al instante en tu servidor).
4. El enlace de invitación sale en consola al arrancar, con permisos mínimos (sin Administrador).

Para producción: `DEV_MODE=false`, `npm run build` y `npm run start:prod` (o `npm start`) en un VPS.
Los comandos globales pueden tardar un rato en aparecer la primera vez.

Opcionales en el `.env` (ver `deploy/README-despliegue.md`): `ALERT_WEBHOOK_URL` para alertas de errores,
`NEWS_CHANNEL_ID` y `NEWS_ROLE_ID` para publicar las novedades de `src/data/novedades.ts` tras cada despliegue, y
`STATUS_CHANNEL_ID` para un mensaje de estado del bot que se actualiza cada minuto.

## Datos

Todo lo persistente está en una base SQLite, `data/massup.db` (con sus archivos `-wal` y `-shm`; el
esquema está en `src/utils/db.ts`):

- Tabla `guild_configs`: config de cada servidor (se crea sola al entrar el bot).
- Tabla `pings`: pings de cada servidor, uno por fila. Los cerrados se limpian a los 3 días.
- Tabla `documents`: el resto, un documento JSON por espacio y servidor (`src/utils/docStore.ts`):
  - `points`: puntos de actividad de cada servidor y las temporadas terminadas (nombre, fechas y la clasificación final, hasta 100 jugadores; se guardan las 50 últimas).
  - `regears`: solicitudes de regear con la muerte, el equipo perdido y la salida copiados. Las cerradas se borran a los 180 días, o antes si hay más de 2000; las abiertas no se borran.
  - `loot` y `bank`: repartos de loot y banco del gremio.
  - `killfeed`: último evento publicado de cada fuente del killboard y los ids recientes, para no repetir, y los resúmenes de batalla abiertos (se cierran a las 2 h sin eventos).
  - `killstats`: kills y muertes de los gremios seguidos (jugador, rival, fama y valor) para el resumen semanal. Se guardan 35 días y se borran al purgar el killboard.
  - `compos-compartidas`: compos compartidas con `/compo` o el panel (roles, cupos, builds, swaps y el nombre del servidor que la compartió) por código. Se borran a los 180 días sin usarse.
  - `routes`: portales de Avalon activos del servidor (zonas, cierre e id y apodo de quien lo registró), el mensaje del tablero y las rutas publicadas. Los portales se borran al cerrarse.
  - `novedades` y `status-message`: novedades ya publicadas y el mensaje de estado que se edita.
  - `albion-links`: vínculos Discord–personaje de cada servidor y el resultado de la última revisión de roles.
  - `tickets`: tickets de cada servidor. Los cerrados se borran a los 30 días; la transcripción queda en el canal de registro.
  - `albion-players`: gremios en los que el bot ha visto a cada jugador de Albion (como mucho 20 000 jugadores).
  - `memberships`: códigos, órdenes e historial de Premium.
  - `votes`: votos en los directorios de bots.
- Tablas `network_posts`, `network_deliveries`, `network_reports`, `network_interest` y `network_bans`: la red de gremios.
  Los anuncios abiertos duran 24 h y los cerrados o caducados se borran a los 7 días.

Fuera de la base quedan solo archivos binarios: `data/logos/<id>.png` (logo propio del servidor, Premium) y
`data/cache/` (iconos, se regenera sola).

Hasta diciembre de 2026 cada cosa era un JSON en `data/` (`data/guilds/<id>.json`, `data/points/<id>.json`,
`data/memberships.json`…). Al arrancar, el bot importa los que queden y mueve los originales a
`data/json-migrado/`; también se puede hacer a mano con `npm run db:migrate`. Ver la base:
`sqlite3 data/massup.db` o cualquier visor de SQLite.

La transcripción de los tickets necesita el **Message Content Intent** activado en el Developer Portal
(Bot > Privileged Gateway Intents). Sin él, Discord devuelve vacío el texto de los mensajes de los usuarios.

### Retención de datos (para la política de privacidad)

| Dato | Cuánto se guarda |
|---|---|
| Pings (IDs, nombres de usuario y apodos de los jugadores anotados) | Hasta 3 días después de cerrarse |
| Configuración, plantillas y logo de un servidor | Mientras el bot esté en él |
| Todo lo anterior si el servidor expulsa al bot | 30 días; si el bot vuelve antes, se conserva. Un plan pagado sin vencer se conserva hasta que venza |
| Borradores del asistente y editor de compo | Solo en memoria, 30-45 min |

El borrado lo hace `src/utils/dataRetention.ts` cada 6 horas, y también detecta expulsiones ocurridas con el bot apagado.
- Si existe el `data/config.json` antiguo (versión de un solo servidor), al arrancar se migra a `GUILD_ID`
  como Premium y el original queda renombrado a `.migrated`.


## Web (inicio, privacidad y términos)

`web/` es lo que se publica: HTML, CSS y JavaScript estáticos, sin dependencias. Para verla en local: `node scripts/serveWeb.js` y abre http://localhost:4321.

La portada de los tres idiomas y la cabecera y el pie de todas las páginas salen de `web-src/`. Después de cambiar algo ahí, `npm run web:build` reescribe los HTML de `web/` (súbelos también al repositorio):

| Archivo | Qué hay |
|---|---|
| `web-src/texts/<idioma>.json` | Textos, planes y preguntas de la portada. Los tres tienen las mismas claves: si falta una, `web:build` lo dice y no escribe nada |
| `src/data/reviews.json` | Reseñas de top.gg: el texto tal cual lo escribió su autor, su idioma en `lang` y su id de Discord en `discordId` |
| `web-src/home.ts`, `demo.ts`, `layout.ts` | Plantillas de la portada, de la demostración y de la cabecera y el pie |
| `web-src/icons.ts` | Orden de la tira de iconos pintados y armas de los roles |
| `web/demo.js`, `web/demo.css` | Comportamiento y aspecto de los canales de ejemplo de la demostración |
| `web/commands.js`, `web/commands.css` | Canal donde se prueban los comandos |
| `web/demo/` | Zonas para el autocompletado y respuestas de ejemplo. Las genera `web:build` con el código del bot |

El contenido de comandos, privacidad y términos se edita directamente en `web/`.

La API de top.gg da la nota y el número de valoraciones, pero no el texto de las reseñas: las nuevas se añaden a mano en `src/data/reviews.json` (después, `npm run web:build`). La foto de cada autor no hay que tocarla: el bot la pide a Discord con su `discordId` y la web la muestra al día. Para copiar ese id, clic derecho sobre la persona en Discord con el modo desarrollador activado. La nota se pone al día sola si el bot tiene `TOPGG_V1_TOKEN` en el `.env` (la web la pide en `/api/topgg`, que Vercel reenvía al panel); sin él se ve la de `reviews.json`.

**Lo que la web le pide al bot** (`src/panel/routes/publicWeb.ts`, que Vercel reenvía desde `massup.shop/api/...`): la nota, las fotos y los comandos de la demostración. Los comandos (`/stats`, `/ruta buscar`, `/ping` y `/loot repartir`) los contesta el mismo código que en Discord, con un servidor de mentira en memoria (`src/panel/demoReplies.ts`): no guardan nada ni tocan ningún servidor. Hay un límite de 30 comandos por minuto y visita, y de 40 búsquedas de `/stats` por minuto entre todas. Si el bot no contesta, la web enseña un ejemplo marcado como tal. En las previsualizaciones de Vercel responde el bot publicado, así que un comando nuevo no funciona ahí hasta desplegarlo.

**Antes de publicarla**, busca y rellena lo marcado en rojo:
- `[TU NOMBRE O ALIAS]`, `[TU CORREO DE CONTACTO]`, `[TU PAÍS]`, `[PROVEEDOR]`, `[PAÍS DEL SERVIDOR]` en `privacidad.html` y `terminos.html`.
- `https://discord.gg/CAMBIAR` (en las 3 páginas): la invitación permanente de tu servidor de soporte.

**Publicarla gratis en Vercel** (`web/vercel.json` ya activa URLs limpias y cabeceras de seguridad):

```bash
npx vercel --cwd web          # primera vez: inicia sesión y crea el proyecto
npx vercel --cwd web --prod   # publicar / actualizar
```

DNS en Hostinger: `A @ 76.76.21.21` y `CNAME www cname.vercel-dns.com` (o los valores que muestre Vercel en Settings → Domains).

Luego pon en el Developer Portal (General Information) las URLs `https://massup.shop/terminos` y `https://massup.shop/privacidad`.

La política promete que los registros técnicos duran como máximo 14 días. En el VPS:
`pm2 install pm2-logrotate && pm2 set pm2-logrotate:retain 14`.

## Panel web (panel.massup.shop)

Corre **dentro del proceso del bot** (Fastify) y comparte su configuración en memoria: lo que se cambia en el panel se ve al instante en Discord. La interfaz es una app React en `dashboard/`.

- Login con Discord (scopes `identify` y `guilds`). Solo ves los servidores donde tienes **Gestionar servidor** y el bot está dentro; el permiso se comprueba de nuevo con los datos reales del servidor en cada petición.
- Pestañas: pings activos (cerrar / cancelar), contenidos con su compo, **builds por rol** y canal de publicación (buscador con los ítems e iconos oficiales), ajustes (rol de Caller, avisos por contenido, canal de pings por defecto, categoría de voz) y marca/logo (Premium).
- Las builds salen en Discord como imagen en el hilo de cada ping y con el botón **📋 Builds**.

### Puesta en marcha

1. **Developer Portal → OAuth2**: añade el redirect `https://panel.massup.shop/auth/callback` y copia el *Client Secret*.
2. **.env** del VPS: `PANEL_URL`, `PANEL_PORT=3000`, `DISCORD_CLIENT_SECRET` y `SESSION_SECRET` (ver `.env.example`). Sin ellas el panel simplemente no arranca.
3. **Compila el panel** (y repite al actualizar):
   ```bash
   npm run panel:install && npm run panel:build
   ```
4. **DNS**: registro `A` `panel` → IP del VPS (en Hostinger o donde gestiones el dominio).
5. **HTTPS con Caddy** en el VPS (certificado automático). `/etc/caddy/Caddyfile`:
   ```
   panel.massup.shop {
       reverse_proxy 127.0.0.1:3000
   }
   ```
   El panel solo escucha en `127.0.0.1`: no es accesible desde fuera sin Caddy.

### Seguridad del panel
Cookies firmadas `HttpOnly` + `SameSite=Lax` (+ `Secure` con HTTPS), comprobación de `Origin` en toda petición que cambia datos (CSRF), límite de peticiones, cabeceras CSP/HSTS, validación estricta con Zod (ítems del catálogo en su hueco, roles/canales que existan en el servidor, textos limpiados) y sesiones solo en memoria.

### Desarrollo
`npm run panel:dev` levanta la interfaz en http://localhost:5173 con recarga en caliente (redirige `/api` y `/auth` al bot en el puerto 3000; pon `PANEL_URL=http://localhost:5173` y ese redirect en el portal).

### Catálogo de ítems
`src/data/itemCatalog.json` sale de los datos públicos del juego. Para actualizarlo tras un parche: `npm run items:update`.

## Contribuir

Comprobaciones antes de un PR y guía de estilo de los comentarios: [CONTRIBUTING.md](CONTRIBUTING.md).

## Vista previa del banner

`npm run samples` genera en `samples/` un banner y una tarjeta de builds de ejemplo (sirve para comprobar fuentes e iconos en un servidor nuevo).

`npm run web:images` vuelve a generar las imágenes con texto de la web (banner, imagen para redes y cabecera del ping de ejemplo) en español, inglés y portugués, en `web/img/`, `web/img/en/` y `web/img/pt/`. `npm run web:art -- <carpeta>` genera el resto del arte: el paisaje, los personajes de la party y los iconos. Necesita Chrome y los paquetes originales, que no van en el repositorio; `scripts/webArt/render.mjs` dice cuáles son y dónde bajarlos.

| Arte de la web | Autor y licencia |
|---|---|
| Personajes (Adventurers) y castillo, pueblo y árboles (Medieval Hexagon Pack) | [KayKit](https://kaylousberg.com), CC0 |
| Iconos pintados | [Ravenmore](https://opengameart.org/content/fantasy-icon-pack-by-ravenmore-0), CC BY 3.0 |
| Armas de los roles, y botas, capa y montura del regear | Lorc y Delapouite en [Game-icons.net](https://game-icons.net), CC BY 3.0, adaptados |

Los de CC BY 3.0 obligan a nombrar a su autor: los créditos están en el pie de la web y no se pueden quitar mientras se usen.
