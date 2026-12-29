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
   - En **Integrations & API** copia el token de la API v1 en `TOPGG_V1_TOKEN`. Desde entonces el bot publica el número de servidores cada 30 min.
   - En la página de webhooks pon la URL del webhook `https://panel.massup.shop/webhooks/topgg` y una clave larga aleatoria en **Authorization**. Copia esa misma clave en `TOPGG_WEBHOOK_SECRET` y pulsa **Test**: en el log del bot sale `🗳️ Voto de prueba en topgg`.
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

> Bot para gremios de Albion Online: pings de contenido con roster por roles, killboard con valor de cada kill, regear comprobado, rutas por Avalon, loot, puntos y tickets. En español y portugués, y gratis.

### Titular de top.gg en español

> Bot para gremios de Albion Online: pings con roster por roles, killboard, regear, rutas por Avalon, loot y tickets. Gratis y en español.

### Descripción larga (Markdown)

```markdown
![MassUp](https://www.massup.shop/img/topgg/banner-es.webp)

# ⚔️ MassUp · El centro de mando de tu gremio de Albion Online

**[➕ Añadir a Discord](https://discord.com/oauth2/authorize?client_id=1567335010954907720&permissions=395539893264&integration_type=0&scope=bot+applications.commands)** · [⚙️ Abrir el panel](https://panel.massup.shop) · [💬 Servidor de soporte](https://discord.gg/PwePmR8gak) · [🌐 Web](https://www.massup.shop/)

**MassUp** organiza la vida de tu gremio en Discord: tira pings de contenido en segundos, tu gente se anota en su rol, el bot avisa al rol correcto, abre voz e hilo de builds y lo limpia todo al terminar.

🇪🇸 En español · 🇧🇷 Em português (`/idioma`) · 🆓 Gratis · 🛡️ Sin permisos de administrador · ⚙️ Todo se configura en un [panel web](https://panel.massup.shop)

## 📣 Pings de contenido
![Cabecera de un ping de MassUp: Caminos de Avalon, 4 de 7 anotados](https://www.massup.shop/img/ping-header.webp)

Gankeo en zona negra y en los Caminos de Avalon, Grupales, Cofres azules y dorados, Mazmorras avalonianas, Facciones, **ZvZ / CTA**, Hellgate 5v5, Rastreo y Recolección (y los contenidos que tú crees).
- Roster por roles con cupos y **banca** automática
- Aviso al rol de cada actividad (sin @everyone)
- **Voz temporal e hilo de builds** que se borran solos
- **Mando del Caller**: En ruta, ¡Todos a voz!, GG y Cancelar
- Compos y builds a tu medida, y **compártelas** con otros gremios con un código

**Y cada rol con su build a la vista**, en el botón Builds del ping:

![Tarjeta de builds con el equipo de cada rol](https://www.massup.shop/img/builds.webp)

## 💀 Killboard en vivo
![Tarjeta de una kill con el equipo, el valor en plata, el daño y el inventario](https://www.massup.shop/img/killcard.webp)

*Tarjeta de ejemplo, con jugadores inventados.*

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

## 🛡️ Inteligencia y red de gremios
`/rival` arma el informe de un gremio enemigo: cuándo sale, qué armas usa y quién es peligroso. `/red` conecta a todos los servidores con MassUp para buscar mercenarios, alianzas o gente.

## 🚀 Empieza en 3 pasos
1. Añade MassUp a tu servidor
2. Configúralo en [panel.massup.shop](https://panel.massup.shop)
3. Escribe `/ping`

📖 [Todos los comandos](https://www.massup.shop/comandos) · 💬 [Servidor de soporte](https://discord.gg/PwePmR8gak) · 🌐 [Web](https://www.massup.shop)

💎 **Premium**: logo y marca de tu gremio, killboard de 3 gremios, temporadas de ranking, más tickets y más. Pruébalo **7 días gratis** uniéndote al servidor de soporte.

-# MassUp es un proyecto independiente y no está afiliado a Sandbox Interactive GmbH ni a Discord Inc.
```

## 5. Fichas en portugués e inglés

Muchos directorios solo muestran una descripción. Usa la **inglesa** en discord.bots.gg y discordbotlist.com (la leen jugadores de todas partes) y menciona que el bot habla español y portugués. En los directorios que dejan elegir idioma o tienen versión brasileña, usa la **portuguesa**.

**top.gg** admite los tres idiomas a la vez. `scripts/publishTopgg.ts` los envía con los titulares (3 a 140 caracteres) y las descripciones largas de este documento; necesita `TOPGG_V1_TOKEN`:

```bash
npm run topgg:publish                # comprueba los textos, no envía nada
npm run topgg:publish -- --aplicar   # publica: sustituye el titular y la descripción de la ficha
```

El banner sale de `npm run topgg:banner` (`web/img/topgg/`). Las imágenes se cargan desde www.massup.shop: despliega la web antes de publicar la ficha si has cambiado alguna.

Para cambiar la ficha, edita los textos aquí y vuelve a publicarla. Si la editas a mano en top.gg, el siguiente envío pisa esos cambios.

### Descripción corta en inglés (máx. ~200 caracteres)

> Albion Online guild bot: content pings with a role roster, killboard with the silver value of every kill, verified regears, Avalon routes, loot splits, points and tickets. Spanish & Portuguese.

### Descripción corta en portugués (máx. ~200 caracteres)

> Bot para guildas de Albion Online: pings de conteúdo com roster por função, killboard com o valor de cada kill, regear conferido, rotas por Avalon, loot, pontos e tickets. Em português e grátis.

### Titular de top.gg en inglés

> Albion Online guild bot: content pings with a role roster, live killboard, regears, Avalon routes, loot splits and tickets. Free.

### Descripción larga en inglés (Markdown)

```markdown
![MassUp](https://www.massup.shop/img/topgg/banner-en.webp)

# ⚔️ MassUp · The command center for your Albion Online guild

**[➕ Add to Discord](https://discord.com/oauth2/authorize?client_id=1567335010954907720&permissions=395539893264&integration_type=0&scope=bot+applications.commands)** · [⚙️ Open the dashboard](https://panel.massup.shop) · [💬 Support server](https://discord.gg/PwePmR8gak) · [🌐 Website](https://www.massup.shop/en)

**MassUp** runs your guild's day on Discord: post a content ping in seconds, your members join their role, the bot pings the right role, opens a voice channel and a builds thread, and cleans everything up when you're done.

🇪🇸 Spanish · 🇧🇷 Portuguese (`/idioma`) · 🆓 Free · 🛡️ No admin permission needed · ⚙️ Everything is set up in a [web dashboard](https://panel.massup.shop) (English, Spanish and Portuguese)

## 📣 Content pings
![Header of a MassUp ping: Roads of Avalon, 4 of 7 signed up](https://www.massup.shop/img/en/ping-header.webp)

*Translated sample. The bot posts in Spanish or Portuguese.*

Ganking in the black zone and the Roads of Avalon, group dungeons, chests, Avalonian dungeons, Factions, **ZvZ / CTA**, Hellgate 5v5, Tracking and Gathering (plus any content you create).
- Role roster with slots and an automatic **bench**
- Notifies each activity's role (no @everyone spam)
- **Temporary voice and builds thread** that delete themselves
- **Caller controls**: On the way, Everyone to voice!, GG and Cancel
- Your own comps and builds, and **share them** with other guilds with a code

**Every role sees its build**, from the Builds button on the ping:

![Builds card with the gear for each role](https://www.massup.shop/img/builds.webp)

*Sample card. The bot draws it in Spanish.*

## 💀 Live killboard
![Kill card with gear, silver value, damage and inventory](https://www.massup.shop/img/killcard.webp)

*Sample card with made-up players. The bot draws it in Spanish.*

Every kill and death of your guild with a card: both sides' gear, the **estimated silver value**, the inventory and top damage and healing. Battle summaries for ZvZ and a weekly recap.

## 🩹 Verified regears
Players request their regear from the ping; MassUp finds their death on the killboard, checks it against their role's build and officers approve it with one click.

## 🗺️ Roads of Avalon routes
Log your guild's Avalon portals and get the shortest route to any zone, your HO or a royal city, avoiding red and black zones.

## 💰 Loot and points
Split each run's loot equally (with the AO Loot Logger log) and reward activity with a **seasonal leaderboard**.

## 📬 Recruitment tickets
A private channel with the applicant and your staff, with their **Albion player card** (PvP, PvE, gathering and previous guilds). Accepting gives them their roles and character name.

## 🛡️ Rival intel and guild network
`/rival` builds a report on an enemy guild: when they play, what they use and who is dangerous. `/red` connects every server running MassUp to find mercenaries, alliances or players.

## 🚀 Get started in 3 steps
1. Add MassUp to your server
2. Set it up at [panel.massup.shop](https://panel.massup.shop)
3. Type `/ping`

🌐 [Website](https://www.massup.shop/en/) · 💬 [Support server](https://discord.gg/PwePmR8gak)

💎 **Premium**: your guild's logo and branding, killboard for 3 guilds, ranking seasons, more tickets and more. Try it **free for 7 days** by joining the support server.

-# MassUp is an independent project, not affiliated with Sandbox Interactive GmbH or Discord Inc.
```

### Titular de top.gg en portugués

> Bot para guildas de Albion Online: pings com roster por função, killboard, regear, rotas por Avalon, loot e tickets. Grátis e em português.

### Descripción larga en portugués (Markdown)

```markdown
![MassUp](https://www.massup.shop/img/topgg/banner-pt.webp)

# ⚔️ MassUp · A central de comando da sua guilda de Albion Online

**[➕ Adicionar ao Discord](https://discord.com/oauth2/authorize?client_id=1567335010954907720&permissions=395539893264&integration_type=0&scope=bot+applications.commands)** · [⚙️ Abrir o painel](https://panel.massup.shop) · [💬 Servidor de suporte](https://discord.gg/PwePmR8gak) · [🌐 Site](https://www.massup.shop/pt)

O **MassUp** organiza o dia a dia da sua guilda no Discord: solte um ping de conteúdo em segundos, a galera entra na sua função, o bot avisa o cargo certo, abre voz e tópico de builds e limpa tudo no final.

🇧🇷 Em português · 🆓 Grátis · 🛡️ Sem permissão de administrador · ⚙️ Tudo se configura num [painel web](https://panel.massup.shop) em português

## 📣 Pings de conteúdo
![Cabeçalho de um ping do MassUp: Estradas de Avalon, 4 de 7 inscritos](https://www.massup.shop/img/pt/ping-header.webp)

Gank na zona preta e nas Estradas de Avalon, dungeons em grupo, baús, dungeons avalonianas, Facções, **ZvZ / CTA**, Hellgate 5v5, Rastreamento e Coleta (e os conteúdos que você criar).
- Roster por função com vagas e **reserva** automática
- Aviso ao cargo de cada atividade (sem @everyone)
- **Voz temporária e tópico de builds** que se apagam sozinhos
- **Controle do Caller**: A caminho, Pra voz!, GG e Cancelar
- Comps e builds do seu jeito, e **compartilhe** com outras guildas por código

**E cada função vê a sua build**, no botão Builds do ping:

![Card de builds com o equipamento de cada função](https://www.massup.shop/img/builds.webp)

*Card de exemplo. O bot desenha em espanhol.*

## 💀 Killboard ao vivo
![Card de uma kill com o equipamento, o valor em prata, o dano e o inventário](https://www.massup.shop/img/killcard.webp)

*Card de exemplo, com jogadores inventados. O bot desenha em espanhol.*

Cada kill e morte da sua guilda com um card: o equipamento dos dois lados, o **valor estimado em prata**, o inventário e quem deu mais dano e cura. Resumos de batalha nas ZvZ e resumo semanal.

## 🩹 Regear conferido
O jogador pede o regear pelo ping; o MassUp acha a morte no killboard, compara com a build da função e os oficiais aprovam com um botão.

## 🗺️ Rotas pelas Estradas de Avalon
Registre os portais de Avalon da sua guilda e calcule a rota mais curta até qualquer zona, a HO ou a cidade real, evitando zonas vermelhas e pretas.

## 💰 Loot e pontos
Divida o loot de cada saída em partes iguais (com o log do AO Loot Logger) e premie a atividade com um **ranking por temporadas**.

## 📬 Tickets de recrutamento
Canal privado com o candidato e sua staff, com a **ficha do Albion** (PvP, PvE, coleta e guildas anteriores). Aceitar dá os cargos e coloca o nome do personagem.

## 🛡️ Inteligência e rede de guildas
`/rival` monta o relatório de uma guilda inimiga: quando joga, que armas usa e quem é perigoso. `/red` conecta todos os servidores com MassUp para achar mercenários, alianças ou jogadores.

## 🚀 Comece em 3 passos
1. Adicione o MassUp ao seu servidor
2. Configure em [panel.massup.shop](https://panel.massup.shop)
3. Escreva `/ping`

🌐 [Site](https://www.massup.shop/pt/) · 💬 [Servidor de suporte](https://discord.gg/PwePmR8gak)

💎 **Premium**: logo e marca da sua guilda, killboard de 3 guildas, temporadas de ranking, mais tickets e mais. Teste **7 dias grátis** entrando no servidor de suporte.

-# O MassUp é um projeto independente, sem vínculo com a Sandbox Interactive GmbH nem com a Discord Inc.
```

> Si el servidor de Discord tiene el idioma de la comunidad en portugués de Brasil, el bot responde en portugués desde que lo añaden. Si no, un admin usa `/idioma`.

## 6. Promoción, además de los directorios

- **r/albiononline** y los foros oficiales de Albion: un post de «hice un bot para gremios» con un GIF del ping. Lee antes las normas del subreddit sobre autopromoción.
- **Servidores de Discord hispanos de Albion** y de reclutamiento de gremios: pide permiso a los admins antes de publicar.
- **Shorts de TikTok y YouTube** con los vídeos de `promo/`: un vídeo corto por función, siempre con el enlace a la web.
- **Creadores de contenido de Albion** en español y en portugués: Premium gratis para su gremio a cambio de una mención.
- Pide a los gremios que ya usan el bot que voten con `/votar`: los votos son lo que más sube en top.gg.
