# MassUp — Bot de Discord para gremios de Albion Online

MassUp es el centro de mando de tu gremio en Discord. Organiza, convoca y conquista.

🌐 **Web:** [massup.shop](https://www.massup.shop) · ⚙️ **Panel:** [panel.massup.shop](https://panel.massup.shop) · 📖 [Comandos](https://www.massup.shop/comandos) · 💬 [Soporte](https://discord.gg/PwePmR8gak)

**Módulos:**
- **Pings de contenido**, con roster por roles para **Gankeo, Grupales, Azules, Dorados, Ava, Facciones, ZvZ/CTA, Hellgate, Rastreo, Escolta** y los que cada servidor cree.
- **Puntos de actividad** con ranking.
- **Tickets** (reclutamiento, soporte…) con la **ficha de Albion** del aspirante: PvP, PvE, recolección y gremios anteriores.

Más módulos de gestión de gremio irán sumándose.

## Cómo funciona

- `/ping` (o el botón del panel) abre un asistente privado: contenido, hora de salida, lugar de masa, IP/tier, montura, compo de roles, canal y a quién avisar (botón 🔔: el rol, @everyone, @here o nadie).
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
- **Ficha de Albion:** sale de la API pública del juego (gameinfo). Los gremios anteriores se sacan de los últimos
  kills y muertes del jugador y de lo que el bot ha visto en consultas anteriores (`data/albion/players.json`).

## Comandos

Discord es para **usar** el bot (tirar pings, anotarse, mandar la party). Toda la **configuración** (contenidos, compos, builds, avisos, canales, marca y logo) se hace en el [panel web](https://panel.massup.shop).


| Comando | Quién | Qué hace |
|---|---|---|
| `/ping` | Callers | Arma un ping |
| `/alerta` | Callers | Alerta rápida con @everyone, @here o un rol. Alertas guardadas de un clic en `/panel-ping` (3 gratis, 15 Premium) y tiempos de espera; se configura en la pestaña Alertas del panel |
| `/panel-ping` | Gestionar mensajes | Pone el panel fijo de Callers en un canal (se personaliza en el panel web; color, imagen y emojis con Premium) |
| `/panel` | Gestionar servidor | Enlace al panel web, donde se configura **todo** |
| `/plan` | Todos | Plan del servidor y qué incluye |
| `/ranking [temporada]` | Todos | Ranking de la temporada actual o de una anterior (su clasificación final) |
| `/puntos [jugador]` | Todos | Puntos y puesto de un jugador |
| `/loot repartir salida` | Caller, tesorería u oficial | Reparte el loot de una salida terminada a partes iguales (importar el log del loot logger: Premium) |
| `/loot pendientes [jugador]` | Todos | Plata de loot que te deben |
| `/loot historial` | Todos | Últimos repartos de loot (Premium: todo el historial) |
| `/loot guia [publicar]` | Todos | Cómo instalar y usar AO Loot Logger |
| `/stats personaje [servidor]` | Todos | Ficha de Albion de un jugador |
| `/vincular personaje [servidor]` | Todos | Vincula tu Discord con tu personaje de Albion (roles automáticos del gremio) |
| `/desvincular` | Todos | Quita tu vínculo y los roles de Albion |
| `/regear [salida] [evento]` | Vinculados | Pide el regear de una muerte (también con el botón 🩹 del ping) |
| `/compo compartir\|ver\|importar` | Callers y admins (importar: Gestionar servidor) | Comparte una compo con sus builds con un código (`MU-XXXX-XXXX`) y la importa en otro servidor |
| `/ruta buscar\|portal\|quitar\|portales\|configurar` | Todos (configurar: Gestionar servidor) | Rutas por el mapa con los portales de Avalon que registra el gremio |
| `/ticket añadir\|quitar\|renombrar\|cerrar` | Staff del ticket (cerrar: también el autor) | Gestiona el ticket del canal |
| `/votar` | Todos | Enlaces para votar por el bot en top.gg y otros directorios, y cuándo puedes volver a votar |
| `/canjear` | Gestionar servidor | Canjea un código de Premium |
| `/plan-admin` | Solo `BOT_OWNER_ID`, solo en tu servidor | Da o quita Premium a un servidor |

`@here` / `@everyone` solo aparecen en el asistente para quien ya tiene ese permiso en Discord.

## Gratis vs Premium

Los límites están en `src/utils/plans.ts` (`PLAN_LIMITS`). Ahora mismo:

| | Gratis | Premium |
|---|---|---|
| Pings abiertos a la vez | 3 | 25 |
| Tipos de contenido | 12 | 25 |
| Logo en el banner | Icono del servidor | Logo propio |
| Marca propia (nombre/siglas/lema/color) | — | ✅ |
| Pie "Creado con MassUp" | Sí | No |
| Ranking de puntos | Temporada actual, top 10 | Temporadas con nombre e historial (podio final de cada una), ajustes; top 25 |
| Paneles / tipos de ticket | 1 / 3 | 5 / 10 |
| Gremios anteriores en la ficha de Albion | — | ✅ |
| Transcripción de tickets | Texto (.txt) | HTML con formato |
| Reglas de rol por gremio o alianza de Albion | 1 | 5 |
| Revisión de roles de Albion | Cada 6 h | Cada hora |
| Killboard | 1 gremio; tarjeta con equipo, valor, inventario y daño; filtros de fama y valor | 3 gremios, canal de muertes, IP mínima, vinculados, destacados con mención, resúmenes de batalla y resumen semanal |
| Regear | Solicitudes, comparación con la build, 30 días de historial | Historial completo, CSV y avisos por privado |

Formas de tener Premium (todas pasan por `getEffectiveTier()`):

- **Mercado Pago** (Checkout Pro, COP), para Colombia: paquetes de pago único desde el panel. Por defecto $15.000
  (1 mes), $40.000 (3 meses) y $150.000 (12 meses); se cambian con `PREMIUM_PRICE_1M`, `_3M` y `_12M`. Credenciales en
  `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` y `MP_TEST` (ver `.env.example`).
- **Polar** (polar.sh, USD), para el resto del mundo: Polar cobra con tarjeta como vendedor registrado (incluye los
  impuestos de cada país) y paga a una cuenta bancaria de Colombia. Un solo producto de pago único (`POLAR_PRODUCT_ID`)
  y el precio de cada paquete sale de `PREMIUM_PRICE_USD_*`. Token en `POLAR_ACCESS_TOKEN`, avisos firmados en
  `<PANEL_URL>/webhooks/polar` con `POLAR_WEBHOOK_SECRET`, y `POLAR_TEST` (sandbox salvo `false`). El cobro se
  comprueba al volver de Polar, por webhook y en una revisión cada 20 min, siempre consultando la orden a la API.
- **PayPal** (Orders v2, USD), alternativa para el resto del mundo: los mismos paquetes, pagados con cuenta PayPal o con tarjeta sin
  crear cuenta. Por defecto US$4.99, US$12.99 y US$44.99; se cambian con `PREMIUM_PRICE_USD_1M`, `_3M` y `_12M`.
  Credenciales en `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` y `PAYPAL_TEST`. El cobro se hace al
  volver de PayPal; el webhook (`<PANEL_URL>/webhooks/paypal`) y una revisión cada 20 min recogen los pagos pendientes,
  reembolsos y contracargos. Con las dos pasarelas activas, el panel muestra un selector y destaca Mercado Pago a quien
  parece estar en Colombia.
- **Suscripción de Discord** (App Subscriptions), si se configura `PREMIUM_SKU_ID`.
- **Códigos** que se canjean con `/canjear`, y activación manual con `/plan-admin`.
- **Prueba de 7 días** por unirse al servidor de soporte (`SUPPORT_GUILD_ID`, por defecto `GUILD_ID`): botón en la
  bienvenida, en `/plan` y en la pestaña Plan del panel. Una por servidor y por usuario, y solo en servidores que nunca
  han tenido Premium (se comprueba en el historial).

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

- `data/guilds/<id>.json`: config de cada servidor (se crea sola al entrar el bot).
- `data/pings/<id>.json`: pings de cada servidor. Los cerrados se limpian a los 3 días.
- `data/logos/<id>.png`: logo propio del servidor (Premium).
- `data/points/<id>.json`: puntos de actividad de cada servidor y las temporadas terminadas (nombre, fechas y la clasificación final, hasta 100 jugadores; se guardan las 50 últimas).
- `data/regears/<id>.json`: solicitudes de regear con la muerte, el equipo perdido y la salida copiados. Se guardan 2000 como máximo y las cerradas se borran a los 180 días.
- `data/albion/killfeed.json`: último evento publicado de cada fuente del killboard y los ids recientes, para no repetir, y los resúmenes de batalla abiertos (se cierran a las 2 h sin eventos).
- `data/albion/killstats/<id>.json`: kills y muertes de los gremios seguidos (jugador, rival, fama y valor) para el resumen semanal. Se guardan 35 días y se borran al purgar el killboard.
- `data/compos-compartidas.json`: compos compartidas con `/compo` o el panel (roles, cupos, builds, swaps y el nombre del servidor que la compartió) por código. Se borran a los 180 días sin usarse.
- `data/routes/<id>.json`: portales de Avalon activos del servidor (zonas, cierre e id y apodo de quien lo registró), el mensaje del tablero y las rutas publicadas. Los portales se borran al cerrarse.
- `data/novedades-publicadas.json` y `data/status-message.json`: novedades ya publicadas y el mensaje de estado que se edita.
- `data/albion/links/<id>.json`: vínculos Discord–personaje de cada servidor y el resultado de la última revisión de roles.
- `data/tickets/<id>.json`: tickets de cada servidor. Los cerrados se borran a los 30 días; la transcripción queda en el canal de registro.
- `data/albion/players.json`: gremios en los que el bot ha visto a cada jugador de Albion (como mucho 20 000 jugadores).

La transcripción de los tickets necesita el **Message Content Intent** activado en el Developer Portal
(Bot > Privileged Gateway Intents). Sin él, Discord devuelve vacío el texto de los mensajes de los usuarios.

### Retención de datos (para la política de privacidad)

| Dato | Cuánto se guarda |
|---|---|
| Pings (IDs, nombres de usuario y apodos de los jugadores anotados) | Hasta 3 días después de cerrarse |
| Configuración, plantillas y logo de un servidor | Mientras el bot esté en él |
| Todo lo anterior si el servidor expulsa al bot | 30 días; si el bot vuelve antes, se conserva |
| Borradores del asistente y editor de compo | Solo en memoria, 30-45 min |

El borrado lo hace `src/utils/dataRetention.ts` cada 6 horas, y también detecta expulsiones ocurridas con el bot apagado.
- Si existe el `data/config.json` antiguo (versión de un solo servidor), al arrancar se migra a `GUILD_ID`
  como Premium y el original queda renombrado a `.migrated`.

Con muchos servidores conviene pasar este almacenamiento a SQLite o Postgres; todo el acceso a datos
está en `src/utils/configManager.ts`.

## Web (inicio, privacidad y términos)

Está en `web/` (HTML y CSS estáticos, sin compilar). Para verla en local: `node scripts/serveWeb.js` y abre http://localhost:4321.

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
- Pestañas: pings activos (cerrar / cancelar), contenidos con su compo y **builds por rol** (buscador con los ítems e iconos oficiales), ajustes (rol de Caller, avisos por contenido, canal, categoría de voz) y marca/logo (Premium).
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

`npm run web:images` vuelve a generar las imágenes con texto de la web (banner, imagen para redes y cabecera del ping de ejemplo) en español, inglés y portugués, en `web/img/`, `web/img/en/` y `web/img/pt/`.
