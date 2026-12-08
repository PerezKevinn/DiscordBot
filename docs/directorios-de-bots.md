# Publicar MassUp en directorios de bots

Textos listos para copiar y pasos para dar de alta el bot en top.gg y en otros directorios.

## 1. Antes de enviar

- El bot tiene que estar **en línea** y con `DEV_MODE=false`, para que los comandos sean globales. Los revisores lo prueban en su propio servidor.
- La invitación tiene que funcionar:
  `https://discord.com/oauth2/authorize?client_id=1567335010954907720&permissions=395539893264&integration_type=0&scope=bot+applications.commands`
- Ten a mano el servidor de soporte (`https://discord.gg/PwePmR8gak`), la web, el panel y las páginas de privacidad y términos.
- Prepara entre 3 y 5 capturas o GIFs: un ping con su roster, el Mando del Caller, la tarjeta del killboard, una ruta y el panel web.

## 2. top.gg

1. Entra en https://top.gg con Discord, ve a **Add Bot** y pega el Client ID `1567335010954907720`.
2. Rellena la ficha con los textos de abajo. Etiquetas: *Game*, *Utility*, *Fun*, *Moderation*, *Economy* (elige 3 a 5).
3. Prefijo: `/` (solo comandos de barra).
4. Website: `https://www.massup.shop` · Support server: `https://discord.gg/PwePmR8gak`.
5. Cuando lo aprueben:
   - En **Edit → Webhooks** copia el **Token** en `TOPGG_TOKEN`. Desde entonces el bot publica el número de servidores cada 30 min.
   - En la misma página pon la URL del webhook `https://panel.massup.shop/webhooks/topgg` y una clave larga aleatoria en **Authorization**. Copia esa misma clave en `TOPGG_WEBHOOK_SECRET` y pulsa **Test**: en el log del bot sale `🗳️ Voto de prueba en topgg`.
   - Reinicia el bot (`pm2 restart`). `/votar` ya enseña el botón de top.gg.

Para generar la clave:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## 3. Otros directorios

| Directorio | Variable del token | Webhook de votos |
|---|---|---|
| [discordbotlist.com](https://discordbotlist.com) | `DBL_TOKEN` | `https://panel.massup.shop/webhooks/dbl` con la clave en `DBL_WEBHOOK_SECRET` |
| [discord.bots.gg](https://discord.bots.gg) | `DBOTSGG_TOKEN` | No tiene votos |
| [discords.com](https://discords.com/bots) | — (solo la ficha) | — |
| [discordlist.gg](https://discordlist.gg) | — (solo la ficha) | — |
| [disforge.com](https://disforge.com) | — (solo la ficha) | — |

Más adelante, con unos 75 servidores, verifica el bot en el Developer Portal y publícalo en el **App Directory** oficial de Discord (Developer Portal → App Directory). Es el que más visibilidad da.

## 4. Textos de la ficha

### Descripción corta (máx. ~200 caracteres)

> Bot para gremios de Albion Online: pings de contenido con roster por roles, killboard con valor de cada kill, regear comprobado, rutas por Avalon, loot, puntos y tickets. En español y gratis.

### Descripción larga (Markdown)

```markdown
# ⚔️ MassUp · El centro de mando de tu gremio de Albion Online

**MassUp** organiza la vida de tu gremio en Discord: tira pings de contenido en segundos, tu gente se anota en su rol, el bot avisa al rol correcto, abre voz e hilo de builds y lo limpia todo al terminar.

🇪🇸 En español · 🆓 Gratis · 🛡️ Sin permisos de administrador · ⚙️ Todo se configura en un [panel web](https://panel.massup.shop)

## 📣 Pings de contenido
Gankeo en Tierras Lejanas y en los Caminos de Avalon, Grupales, Cofres azules y dorados, Mazmorras avalonianas, Facciones, **ZvZ / CTA**, Hellgate 5v5, Rastreo y Recolección (y los contenidos que tú crees).
- Roster por roles con cupos y **banca** automática
- Aviso al rol de cada actividad (sin @everyone)
- **Voz temporal e hilo de builds** que se borran solos
- **Mando del Caller**: En ruta, ¡Todos a voz!, GG y Cancelar
- Compos y builds a tu medida, y **compártelas** con otros gremios con un código

## 💀 Killboard en vivo
Cada kill y muerte de tu gremio con una tarjeta: el equipo de los dos lados, el **valor estimado en plata**, el inventario y quién hizo más daño y curación. Resúmenes de batalla para las ZvZ y resumen semanal.

## 🩹 Regear comprobado
El jugador pide su regear desde el ping; MassUp busca su muerte en el killboard, la compara con la build de su rol y los oficiales la aprueban con un botón.

## 🗺️ Rutas por los Caminos de Avalon
Registra los portales de Avalon de tu gremio y calcula la ruta más corta a cualquier zona, al HO o a la ciudad real, evitando zonas rojas y negras.

## 💰 Loot y puntos
Reparte el loot de cada salida a partes iguales (con el log de AO Loot Logger) y premia la actividad con un **ranking por temporadas**.

## 📬 Tickets de reclutamiento
Canal privado con el aspirante y tu staff, con su **ficha de Albion** (PvP, PvE, recolección y gremios anteriores). Aceptar le da los roles y le pone el nombre de su personaje.

## 🔗 Cuenta de Albion vinculada
Cada miembro vincula su personaje con `/vincular` y recibe los roles de su gremio o alianza; se le quitan si se va.

## 🚀 Empieza en 3 pasos
1. Añade MassUp a tu servidor
2. Configúralo en [panel.massup.shop](https://panel.massup.shop)
3. Escribe `/ping`

📖 [Todos los comandos](https://www.massup.shop/comandos) · 💬 [Servidor de soporte](https://discord.gg/PwePmR8gak) · 🌐 [Web](https://www.massup.shop)

💎 **Premium**: logo y marca de tu gremio, killboard de 3 gremios, temporadas de ranking, más tickets y más. Pruébalo **7 días gratis** uniéndote al servidor de soporte.

-# MassUp es un proyecto independiente y no está afiliado a Sandbox Interactive GmbH ni a Discord Inc.
```

## 5. Promoción, además de los directorios

- **r/albiononline** y los foros oficiales de Albion: un post de «hice un bot para gremios» con un GIF del ping. Lee antes las normas del subreddit sobre autopromoción.
- **Servidores de Discord hispanos de Albion** y de reclutamiento de gremios: pide permiso a los admins antes de publicar.
- **Shorts de TikTok y YouTube** con los vídeos de `promo/`: un vídeo corto por función, siempre con el enlace a la web.
- **Creadores de contenido de Albion** en español y en portugués: Premium gratis para su gremio a cambio de una mención.
- Pide a los gremios que ya usan el bot que voten con `/votar`: los votos son lo que más sube en top.gg.
