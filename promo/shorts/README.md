# Videos cortos diarios para TikTok, YouTube Shorts e Instagram Reels

Cada día se genera un video vertical de 13–20 s a partir de la siguiente idea sin usar de `ideas.json`.

```bash
cd promo
npm run daily                 # video de hoy (si ya existe, no hace nada)
npm run daily -- <id>         # una idea concreta (si es de hoy, la vuelve a generar)
npm run daily -- --force      # otro video más hoy
npm run portada               # rehace las portadas de los videos ya generados
```

Sale en `out/diario/<fecha>-<id>/`:
- `video-con-audio.mp4`: con pista propia, sin derechos de terceros.
- `video-sin-audio.mp4`: para ponerle un sonido en tendencia desde TikTok.
- `portada.png`: portada personalizada con la misma plantilla en todos los videos (etiqueta «Albion Online», texto de `cover` con lo destacado en dorado, dos mensajes del chat y el logo). Todo cabe en el recorte 3:4 de la cuadrícula del perfil.
- `publicacion.md`: texto de portada, descripción con CTA y hashtags, comentario para fijar y ajustes, con una sección para TikTok, otra para YouTube Shorts (título y descripción) y otra para Instagram Reels (texto con «enlace en la bio»). El mismo video sirve para las tres redes.

Lo ya publicado queda en `historial.json`.

## Estructura del video

Ritmo TikTok: nada sale en negro, hay un corte cada 1–4 s y una barra de progreso dorada arriba.

1. **Gancho (2,5–3 s):** titular estilo TikTok (Inter Black blanco con contorno; `*palabra*` en recuadro dorado) visible **desde el fotograma 0**, `kicker` como etiqueta roja («POV», «Nadie:»), y chat de Discord con el problema (`hook.chat`, de 2 a 5 mensajes cortos; el primero ya está en el fotograma 0) que se acerca, suma menciones sin leer y al final tiembla con un destello rojo.
2. **Giro (1,1 s):** destello blanco, sacudida y las palabras de `turn` caen una a una.
3. **Demostración:** escenas reales del bot (`payoff`), cada una entra con golpe de zoom y destello. Se ocultan los «Paso N».
4. **Cierre (1,5 s):** `tagline` en grande, `chips`, massup.shop con el logo pequeño y «Busca massup.shop 🔎». Los últimos 8 fotogramas funden con el primero: el video se repite sin corte y suma tiempo de visualización.

Audio: golpe en el primer fotograma, avisos de Discord con cada mensaje, «rayón» y golpe en el giro y golpe seco en cada corte.

Si Remotion no puede descargar su Chrome, usa otro con `REMOTION_BROWSER=/ruta/al/chrome npm run daily`.

Escenas disponibles para `payoff` (duración en fotogramas a 30 fps; conviene que sumen 10 s o menos):

| Clave | Qué muestra | Fotogramas |
|---|---|---|
| `ping` | /ping → asistente → Publicar | 120 |
| `roster` | ping publicado, mención al rol, roster que se llena y banca | 240 |
| `mando` | Mando del Caller: ¡A voz! y GG que borra voz e hilo | 130 |
| `gg` | GG → Repartir loot | 90 |
| `plata` | formulario «Plata y descuentos» | 120 |
| `reparto` | reparto público y pagos marcados | 235 |
| `log` | 💎 Importar log de AO Loot Logger (Premium) | 100 |
| `hora` | ⏰ Cambiar hora desde el Mando | 180 |
| `swaps` | tarjeta de builds con swaps | 150 |
| `lootcorto` | reparto compacto | 160 |
| `tickets` | ticket de reclutamiento con ficha de Albion → Aceptar | 180 |
| `panel` | panel web: claro/oscuro y borrador recuperado | 140 |
| `vincular` | /vincular → «¿Eres …?» → vinculado y roles del gremio | 135 |
| `killboard` | canal #killboard con kills (verde) y muertes (rojo) del gremio | 150 |
| `regear` | 🩹 elegir la muerte → solicitud en #regear → Aprobar → Marcar entregado | 200 |
| `regearpillo` | regear con armadura de menor tier → ⚠️ Revisar → Rechazar | 150 |
| `killcard` | kill con su tarjeta: equipo de los dos lados, valor, daño e inventario | 165 |
| `rutas` | /ruta buscar → ruta por los portales de Avalon | 180 |
| `compos` | compo compartida con un código → 📥 Importar | 165 |
| `temporada` | fin de temporada: podio final y temporada nueva (historial: Premium) | 150 |
| `prueba` | bienvenida al añadir el bot → 🎁 Probar Premium 7 días → prueba activada | 165 |
| `panelloot` | panel rediseñado: Reparto de loot con resumen arriba y pagos que se marcan | 165 |

## Formato «clip» (el que hay que priorizar)

Una grabación real de una pelea, la gente apuesta cuánto valía y el killboard da la cifra. El bot sale solo en el remate.

```bash
npm run clip -- "C:/Videos/pelea.mp4" --valor 4870000 --tarjeta "C:/Descargas/kill-123.png" --desde 12 --dur 7
```

- `--valor` es el total de la tarjeta del killboard. No te lo inventes: es el dato que hace creíble el video.
- Graba en horizontal, con el combate en el centro (o usa `--foco 0` a `1`). La muerte tiene que caer en los 2 últimos segundos del clip.
- Con `--voz voz.mp3` metes tu narración. Todas las opciones están en `scripts/clip.ts`.
- Tapa nombres de jugadores que no te hayan dado permiso.

## Números de cada video

```bash
npm run metricas -- gremio-nuevo tiktok vistas=1200 ret3=45 comentarios=8   # apuntar (a las 48 h)
npm run metricas                                                             # comparar formatos
```

Pon en el perfil el enlace `massup.shop/tiktok` (o `/youtube`): el bot cuenta los clics en «Añadir» por origen.

## Formato «reto» (para que comenten)

Las ideas con `"formato": "reto"` usan la composición `Reto`, que le pide al público una respuesta en los comentarios desde el primer fotograma. Los comentarios y las veces que se vuelve a ver son lo que más empuja un video en TikTok. Hay 5 mecánicas:

| Mecánica | Cómo se arma | Ejemplo |
|---|---|---|
| Encuesta | `pregunta` con `options` numeradas, sin cuenta atrás → `giro` con la opción «secreta» → escenas | `reto-tipos-de-caller` |
| Adivina | `pregunta` con `image` u opciones A/B/C y `countdown` → `respuesta` → `giro` → escena | `reto-adivina-el-kill` |
| Encuentra el error | `pregunta` con `chat` y `countdown` → `respuesta` | `reto-error-del-tesorero` |
| Top 5 | `ranking` (`items[0]` es el n.º 1; se revelan del 5 al 1) | `reto-top-excusas` |
| Tú decides | `pregunta` con `chat`, opciones `✅ Aprobar` / `✖️ Rechazar` y `countdown` → `respuesta` | `reto-apruebas-el-regear` |
| Haz pausa | `ruleta`: las opciones cambian 10 veces por segundo y quien pausa se queda con la que salga → `giro` → escenas | `pausa-tu-build-zvz` |
| ¿Qué prefieres? | `versus`: rojo contra azul con «VS» y `countdown`; se comenta 🔴 o 🔵 → `giro` → escenas | `versus-que-es-peor` |

**Haz pausa** es el que más vueltas da: para pausar en otra opción hay que volver a verlo, y cada uno comenta lo que le tocó. Que sean 8–12 opciones reconocibles al instante (armas, excusas, roles) y de 5–6 s. **¿Qué prefieres?** funciona mejor si las dos opciones son igual de discutibles: si una gana claro, nadie comenta.

Segmentos de `props.segs`:

- `pregunta`: `kicker`, `title`, `sub`, `chat` (entra primero), `options` («1. …», «A) …», «✅ …»; si todas miden 12 caracteres o menos van en fila), `image` (`kill-card`, con el valor tapado), `channel` y `countdown` (segundos).
- `ranking`: `kicker`, `title`, `items`.
- `giro`: `text`. El primero marca el golpe del audio.
- `escena`: `key` de la tabla de escenas; `skip` salta fotogramas del principio y `dur` la recorta.
- `respuesta`: `kicker`, `title`, `sub`.
- `ruleta`: `kicker` (por defecto «⏸️ Haz pausa»), `title`, `items` y `secs` (por defecto 5). Cada ítem lleva `name` e `icon` (id de arma de Albion sin tier, como `2H_CLAYMORE`; sale en T8) o `emoji`.
- `versus`: `kicker`, `title`, `a` y `b` (como los ítems de la ruleta) y `countdown`.

Los iconos se bajan solos a `public/items/` al generar el video (`scripts/itemIcons.ts`, del mismo servicio de render que usa el bot). Usa los ids de `src/data/itemCatalog.json`; si alguno da 404, cámbialo por otro.

Propiedades extra de los retos:

- `parte`: etiqueta «Parte N» arriba a la derecha. Úsala para series: termina con `ask` del estilo ««2» para la parte 2» y súbela cuando el comentario fijado llegue a la meta que pusiste.
- `replyTo`: `{ "user": "…", "text": "…" }` pone la pegatina «Respuesta a @usuario» con su comentario durante la pregunta. **Solo con comentarios reales** de tus videos, copiados tal cual. Desde la app también puedes responder con «Responder con video» y TikTok le avisa a quien comentó.

En vez de `hook`, `turn` y `payoff`, los retos llevan `ask` (la pregunta del cierre, en lugar de «Busca massup.shop»), además de `tagline` y `chips`. La portada usa `coverChat`, con dos mensajes.

Reglas de los retos:

- La respuesta tiene que ser **discutible o fácil de acertar**: lo que se busca es que la gente comente.
- La cuenta atrás, de 3 o 4 s. Así da tiempo a pensar sin que se vayan.
- El `comment` fijado vuelve a hacer la pregunta («¿Acertaste? A, B o C 👇») o pide etiquetar a alguien.
- Responde con un video a los comentarios más votados: es otro corto gratis y anima a comentar. Copia la idea del reto, añade `replyTo` con el comentario y cambia la pregunta.

## Reglas para escribir ideas nuevas

- **Gancho:** un dolor real de gremio de Albion, con tono de meme. Formatos que funcionan: «POV: …», «Nadie: / El Caller: …», «Tipos de Caller: …», «El que siempre …», «¿Otra vez …?» y «Gremios con vs. sin».
  - Título de 3 líneas como máximo, unos 45 caracteres.
  - Los mensajes del chat, de menos de 40 caracteres, en español latino y con jerga del juego (gank, repas, compo, Caller, wipe).
- **Solo funciones reales del bot**, como las de la tabla.
  - El reparto por total es gratis.
  - El log de AO Loot Logger es Premium.
  - Vínculo de cuenta, killboard (1 gremio, con su tarjeta de equipo, valor, daño e inventario), regear, rutas por Avalon y compartir compos son gratis. 3 gremios en el killboard, el historial completo de regear y las temporadas con historial del ranking son Premium.
  - Prueba de Premium: 7 días gratis uniéndose al servidor de soporte (`/plan` → 🎁 Probar Premium 7 días).
  - Planes al mes, en COP con Mercado Pago (tarjeta, PSE o Efecty): Adepto $9.000, Maestro $18.000, Anciano $32.000.
  - No inventes funciones ni números.
- **Descripción (`caption`):**
  - Primera línea: el gancho, con humor y un emoji.
  - Después, qué hace MassUp en 1–2 frases.
  - Al final, el CTA: «Gratis y en español 👉 busca massup.shop».
  - Sin hashtags: van en `hashtags`, 2 o 3 específicos; los generales (#AlbionOnline #AlbionLatam #MMORPG #Discord) y la línea de búsqueda 🔎 se añaden solos. Máximo 6 en total.
- **`comment`:** una pregunta que invite a comentar o a etiquetar a alguien.
- **`cover`:** texto de portada de 30–55 caracteres. Marca con `*…*` lo que va en dorado; si no marcas nada, se destacan las dos últimas palabras.
- **Variedad:** no repitas la misma escena de `payoff` dos días seguidos y alterna temas (party, loot, Caller, reclutamiento, panel).
- **`id`:** en kebab-case y único. No borres ideas ya usadas, porque el historial apunta a ellas.
