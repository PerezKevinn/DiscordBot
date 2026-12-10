# MassUp · «MassUp ahora conoce Albion» (novedades de diciembre)

- **Duración:** ≈ 41 s a 30 fps (1235 fotogramas). Composiciones `Novedades2Vertical` (1080×1920) y `Novedades2Horizontal` (1920×1080)
- **Archivos** (en `out/`): `massup-novedades-diciembre-9x16-con-audio.mp4`, `massup-novedades-diciembre-16x9-con-audio.mp4` y sus versiones `-sin-audio`
- **Para qué:** anunciar las novedades del 29 de noviembre al 2 de diciembre (canal `#novedades`, servidor de soporte, YouTube) y redes
- **Mismo estilo** que el video de novedades anterior: oro y azul pizarra, Cinzel e Inter, maquetas de Discord con los textos reales del bot

## Cómo se genera

```bash
cd promo
npm run assets:novedades2   # tarjeta de kill, tarjeta de builds y ruta, con el código del bot
npm run render:novedades2   # los dos formatos, sin audio
node scripts/synthAudio.js novedades2 && node scripts/mux.js novedades2
```

- `assets:novedades2` descarga los iconos oficiales de `render.albiononline.com`. En un entorno con proxy, Node necesita
  `NODE_USE_ENV_PROXY=1` para que `fetch` lo use; si no, las casillas salen vacías.
- La tarjeta de kill sale de `generateKillCard` (src/utils/killfeedCard.ts), la de builds de `generateBuildCard` y la ruta
  de `findRoute` (src/utils/routes.ts) con el mapa real: de Lymhurst a Brecilien por tres portales de Avalon de ejemplo.

## Guion con tiempos

| Tiempo | Escena | Lo que se ve | Texto en pantalla |
|---|---|---|---|
| 0:00–0:03 | **Gancho** | Entran seis iconos (🔗 💀 🩹 🧭 📤 🏆) y un contador hasta +6. | «ACTUALIZACIÓN DE DICIEMBRE» · «MassUp ahora **conoce Albion**» · «+6 novedades» |
| 0:03–0:07,5 | **Novedad 1 · Vincular** | `/vincular personaje: Kaelthorn` → «¿Eres Kaelthorn?» → ✅ **Sí, soy yo** → «Vinculado» y los roles @Iron Wolves y @Northern Pact. | «Vincula tu **personaje**» / «Y el bot da los roles de tu gremio o alianza de Albion.» |
| 0:07,5–0:13 | **Novedad 2 · Killboard** | Mensaje del `#killboard` con el embed corto y la tarjeta real: se iluminan el valor en plata, el daño y curación y el inventario. | «Cada kill con su **tarjeta**» / «Equipo de los dos lados, valor en plata, lo que llevaba en la bolsa y quién hizo más daño. Gratis.» |
| 0:13–0:19,7 | **Novedad 3 · Regear** | 🩹 elegir la muerte → «Comprobando…» → solicitud en `#regear` → ✅ **Aprobar** → 📦 **Marcar entregado**. | «Regear **en 3 clics**» / «El bot comprueba la muerte en el killboard y los oficiales la aprueban.» |
| 0:19,7–0:25,7 | **Novedad 4 · Rutas** | `/ruta buscar origen: Lymhurst destino: Brecilien` → «🧭 Ruta a Brecilien · 5 saltos · 3 portales de Avalon», los saltos van saliendo y los portales brillan. | «Rutas por **Avalon**» / «El gremio apunta los portales y el bot calcula la ruta más corta: al HO, a una ciudad o a cualquier zona.» |
| 0:25,7–0:31,2 | **Novedad 5 · Compos** | Compo compartida con el código `MU-7KQ3-PX9A` y su tarjeta de builds → 📥 **Importar como contenido nuevo** → «✅ Contenido importado». | «Comparte compos con **un código**» / «Roles, cupos, builds y swaps. Otro gremio la ve y la importa en un clic.» |
| 0:31,2–0:36,2 | **Novedad 6 · Puntos** | «🏁 Termina Temporada de Noviembre»: podio final (🥇🥈🥉) y «🚀 Empieza Temporada de Diciembre». | «Ranking por **temporadas**» / «Cada temporada cierra con su podio y queda en el historial. Con Premium.» |
| 0:36,2–0:41 | **Cierre** | Logo, MassUp y el lema. Chips «Gratis · En español · 🎁 Premium 7 días gratis» y botón massup.shop. | «Organiza. Convoca. Conquista.» · «Prueba Premium: /plan → 🎁 Probar Premium 7 días» |

**Datos de ejemplo:** jugadores (Kaelthorn, Zyrex…), gremios, valores de la kill, portales, puntos y nombres de temporada son
inventados, con el formato real de cada mensaje. Qué es gratis y qué es Premium sigue la tabla del README.

### Locución opcional (≈ 38 s)

> MassUp ahora conoce Albion. Esto es lo nuevo.
> Vincula tu personaje y el bot te da los roles de tu gremio.
> Cada kill sale con su tarjeta: equipo, valor en plata y quién hizo más daño.
> ¿Moriste en la salida? Pide el regear en tres clics.
> Apunta los portales de Avalon y el bot te da la ruta más corta.
> Comparte tus compos con un código.
> Y el ranking ahora va por temporadas.
> MassUp, gratis y en español. Prueba Premium siete días gratis.

### Texto para la publicación

> ⚔️ Nueva actualización de MassUp: vincula tu personaje, killboard con tarjeta y valor en plata, regear en 3 clics, rutas por los Caminos de Avalon, compos con código y ranking por temporadas. Gratis y en español 👉 massup.shop
> #AlbionOnline #Albion #Discord #BotDeDiscord #Gremio #AlbionLatam

## Sonido (versión con audio)

Pista original generada por código (`node scripts/synthAudio.js novedades2`), con la misma base épica que los otros videos:

| Tiempo | Efecto |
|---|---|
| 0:00–0:03 | dron grave, subida, un «pop» por icono, campanita en «+6» y golpe en 2,9 s |
| 0:03 | entra la base (bombo, bajo y acordes) |
| 0:03–0:06,7 | teclas de `/vincular`, clic en «Sí, soy yo» y un «pop» por rol |
| 0:07,7–0:11 | aviso del mensaje, monedas en el valor y «pop» en daño e inventario |
| 0:14–0:18,6 | clic en la muerte, aviso de la solicitud, clic y acorde en Aprobar, monedas al entregar |
| 0:19,7–0:23,2 | teclas de `/ruta buscar` y un «pop» por salto, con zumbido en los portales y campanita al llegar |
| 0:26,7 / 0:29,2 | «pop» en el código y clic y acorde al importar |
| 0:32–0:34,2 | «pop» por cada puesto del podio y cuerno corto al empezar la temporada |
| 0:36,2 | golpe, cuerno de guerra y tambores del cierre |

## Videos cortos

Las escenas nuevas también sirven para los videos cortos diarios (`killcard`, `rutas`, `compos` y `temporada`, ver
`shorts/README.md`), con cuatro ideas nuevas en `shorts/ideas.json`: `perdidos-en-avalon`, `compo-por-capturas`,
`cuanto-valia` y `el-mvp-del-gremio`.
