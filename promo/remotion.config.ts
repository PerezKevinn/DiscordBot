import { Config } from '@remotion/cli/config';

// Calidad para redes: fotogramas PNG (sin artefactos JPEG en textos y bordes) y CRF 12 con preset
// «slow». TikTok, Shorts y Reels recomprimen todo; cuanto mejor llega el original, mejor queda.
Config.setVideoImageFormat('png');
Config.setCrf(12);
Config.setX264Preset('slow');
Config.setOverwriteOutput(true);
// Colores estándar de video web (BT.709, rango limitado). Sin esto, Remotion sacaba
// yuvj420p de rango completo con matriz BT.601, que los reproductores y las redes
// interpretan mal: el video se ve más saturado y con más contraste que el diseño.
Config.setColorSpace('bt709');
Config.setPixelFormat('yuv420p');
// Navegador propio opcional (p. ej. en servidores sin el Chrome que descarga Remotion)
if (process.env.REMOTION_BROWSER) Config.setBrowserExecutable(process.env.REMOTION_BROWSER);
// Un solo proceso de render: con varias pestañas a 1080×1920, Chrome sin GPU a veces deja sin pintar
// tarjetas enteras en fotogramas sueltos (parpadeo en las escenas de killboard y vincular). Un video
// corto tarda ~35 s igualmente. Se puede subir con REMOTION_CONCURRENCY si el equipo tiene GPU.
Config.setConcurrency(Number(process.env.REMOTION_CONCURRENCY) || 1);
