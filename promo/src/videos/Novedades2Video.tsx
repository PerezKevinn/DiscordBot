/**
 * «MassUp ahora juega Albion contigo» · novedades de diciembre (30 fps, ≈ 41 s).
 * Las tarjetas de kill y de builds salen del renderizador real del bot y la ruta se calcula con el
 * mapa del bot: scripts/renderNovedades2.ts (public/kill-card.png, public/compo-card.png y
 * novedades2Data.json). Los textos reproducen los mensajes de src/handlers (rutas, compos y puntos)
 * con datos de ejemplo.
 */
import React from 'react';
import { AbsoluteFill, Img, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { Background, Caption, Cursor, DButton, Emoji, Gold, Mention, SceneFade, Stage, useVertical } from '../common';
import { Card, Embed, Small } from '../discord';
import { Outro } from '../scenes/Outro';
import { C, FONT_BODY, FONT_DISPLAY } from '../theme';
import { AlbRegear, AlbVincular, CommandBar, SlideIn, useIn } from './AlbionScenes';
import DATA from './novedades2Data.json';

export const TN2 = {
  hook: { from: 0, dur: 90 },
  vincular: { from: 90, dur: 135 },
  killboard: { from: 225, dur: 165 },
  regear: { from: 390, dur: 200 },
  rutas: { from: 590, dur: 180 },
  compos: { from: 770, dur: 165 },
  temporadas: { from: 935, dur: 150 },
  outro: { from: 1085, dur: 150 },
};
export const NOVEDADES2_TOTAL = 1235;

/** Texto de Discord en línea (`código`) */
const Code: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span style={{ background: '#1e1f22', borderRadius: 6, padding: '1px 8px', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '0.92em' }}>{children}</span>
);

/** Escala la maqueta en horizontal, donde hay menos alto */
const Fit: React.FC<{ children: React.ReactNode; h?: number }> = ({ children, h = 1 }) => {
  const vertical = useVertical();
  return <div style={{ transform: vertical ? undefined : `scale(${h})`, transformOrigin: '50% 50%' }}>{children}</div>;
};

// ---------- Gancho ----------
const ICONS = ['🔗', '💀', '🩹', '🧭', '📤', '🏆'];
export const Nov2Hook: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const vertical = useVertical();
  const t = spring({ frame, fps, config: { damping: 200 } });
  const n = Math.min(6, Math.max(0, Math.floor((frame - 24) / 6) + 1));
  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'column',
        textAlign: 'center',
        padding: vertical ? '0 80px 220px' : '0 140px',
        fontFamily: FONT_BODY,
        color: C.text,
      }}
    >
      <div style={{ color: C.gold, fontSize: vertical ? 34 : 30, letterSpacing: 8, fontWeight: 700, opacity: t }}>ACTUALIZACIÓN DE DICIEMBRE</div>
      <div
        style={{
          fontFamily: FONT_DISPLAY,
          fontWeight: 700,
          fontSize: vertical ? 96 : 88,
          lineHeight: 1.1,
          marginTop: 24,
          opacity: t,
          transform: `translateY(${(1 - t) * 40}px)`,
        }}
      >
        MassUp ahora <Gold>conoce Albion</Gold>
      </div>
      <div style={{ display: 'flex', gap: vertical ? 22 : 30, marginTop: 60, flexWrap: 'wrap', justifyContent: 'center' }}>
        {ICONS.map((ic, i) => {
          const s = spring({ frame: frame - 24 - i * 6, fps, config: { damping: 11, stiffness: 170 } });
          return (
            <div
              key={ic}
              style={{
                width: vertical ? 120 : 110,
                height: vertical ? 120 : 110,
                borderRadius: 26,
                background: C.surface,
                border: `2px solid rgba(227,192,96,0.45)`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transform: `scale(${s})`,
                fontSize: vertical ? 64 : 58,
              }}
            >
              <Emoji>{ic}</Emoji>
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 50, fontFamily: FONT_DISPLAY, fontWeight: 800, fontSize: vertical ? 70 : 64, color: C.gold, opacity: n > 0 ? 1 : 0 }}>
        +{n} novedades
      </div>
    </AbsoluteFill>
  );
};

// ---------- Killboard con tarjeta ----------
/** Mensaje del killboard: embed corto (buildKillEmbed con tarjeta) y la tarjeta en imagen */
export const Nov2Killboard: React.FC<{ step?: string }> = ({ step = 'Novedad 2 · Killboard' }) => {
  const frame = useCurrentFrame();
  const vertical = useVertical();
  const w = vertical ? 860 : 820;
  const iw = w - 56; // ancho de la imagen dentro del embed
  const k = iw / 914; // escala de la tarjeta real (914×556)
  const glow = frame >= 70 ? 0.5 + 0.5 * Math.sin((frame - 70) / 6) : 0;
  const box = (x: number, y: number, bw: number, bh: number, at: number) =>
    frame >= at && (
      <div
        style={{
          position: 'absolute',
          left: x * k,
          top: y * k,
          width: bw * k,
          height: bh * k,
          borderRadius: 8,
          border: `4px solid rgba(227,192,96,${0.5 + glow * 0.5})`,
          boxShadow: `0 0 ${26 * glow}px rgba(227,192,96,0.6)`,
        }}
      />
    );
  return (
    <Stage
      caption={
        <Caption
          step={step}
          title={
            <>
              Cada kill con su <Gold>tarjeta</Gold>
            </>
          }
          sub="Equipo de los dos lados, valor en plata, lo que llevaba en la bolsa y quién hizo más daño. Gratis."
        />
      }
    >
      <Fit>
        <div style={{ width: w + 60, fontFamily: FONT_BODY }}>
          <div style={{ fontSize: 30, fontWeight: 700, color: '#f2f3f5', marginBottom: 14 }}>
            <span style={{ color: '#80848e' }}>#</span> killboard
          </div>
          <SlideIn at={4}>
            <Card time="hoy a las 21:47" width={w + 60}>
              <Embed style={{ borderLeftColor: '#23a55a' }} author="TU GREMIO [TAG] • Killboard" title={<>⚔️ Kaelthorn mató a Zyrex</>}>
                <div style={{ fontSize: 23, lineHeight: 1.5 }}>
                  🗡️ <b>Kaelthorn</b> · [NPCT] Iron Wolves · IP <b>1384</b>
                  <br />
                  🩸 <b>Zyrex</b> · [DRK] Dark Order · IP <b>1297</b>
                  <br />
                  ✨ 412 K de fama · 💰 ≈ 4,87 M · 👥 5 jugadores
                </div>
                <SlideIn at={26} style={{ marginTop: 14 }}>
                  <div style={{ position: 'relative', width: iw }}>
                    <Img src={staticFile('kill-card.png')} style={{ width: iw, borderRadius: 8, display: 'block' }} />
                    {box(355, 20, 205, 36, 60)}
                    {box(20, 318, 440, 102, 84)}
                    {box(20, 432, 320, 82, 108)}
                  </div>
                </SlideIn>
              </Embed>
            </Card>
          </SlideIn>
        </div>
      </Fit>
    </Stage>
  );
};

// ---------- Rutas por los Caminos de Avalon ----------
const ROUTE_POST = 30;
const LINE_STEP = 12;
/** «/ruta buscar» → ruta publicada con cada salto y los portales que usa */
export const Nov2Rutas: React.FC<{ step?: string }> = ({ step = 'Novedad 4 · Rutas' }) => {
  const frame = useCurrentFrame();
  const vertical = useVertical();
  const r = DATA.route;
  const portals = r.steps.filter((s) => s.portalHours).length;
  const closes = Math.min(...r.steps.flatMap((s) => (s.portalHours ? [s.portalHours] : [])));
  const hours = (h: number) => `en ${Math.round(h)} horas`;
  const lines = [
    { n: 0, zone: r.origin, via: ' · salida' },
    ...r.steps.map((s, i) => ({ n: i + 1, zone: s.zone, via: s.portalHours ? ` · 🌀 portal, cierra ${hours(s.portalHours)}` : '' })),
  ];
  const bold = (label: string) => {
    const [emoji, ...name] = label.split(' ');
    return (
      <>
        <Emoji>{emoji}</Emoji> <b>{name.join(' ')}</b>
      </>
    );
  };
  return (
    <Stage
      caption={
        <Caption
          step={step}
          title={
            <>
              Rutas por <Gold>Avalon</Gold>
            </>
          }
          sub="El gremio apunta los portales y el bot calcula la ruta más corta: al HO, a una ciudad o a cualquier zona."
        />
      }
    >
      <Fit>
        <div style={{ width: 920 }}>
          <CommandBar text="/ruta buscar origen: Lymhurst destino: Brecilien" from={0} to={24} />
          <SlideIn at={ROUTE_POST}>
            <Card time="hoy a las 20:12">
              <div style={{ fontSize: 24, marginBottom: 10 }}>
                🧭 Ruta compartida por <Mention>@Draven</Mention>
              </div>
              <Embed author="TU GREMIO [TAG] • Rutas" title={<>🧭 Ruta a {r.target}</>}>
                <div style={{ fontSize: 23, lineHeight: 1.5 }}>
                  {r.steps.length} saltos · {portals} portales de Avalon
                  <br />⏳ Válida hasta que se cierre el primer portal: {hours(closes)}
                </div>
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {lines.map((l, i) => {
                    const at = ROUTE_POST + 14 + i * LINE_STEP;
                    const on = frame >= at;
                    const portal = l.via.includes('portal');
                    const flash = on && frame < at + 10 && portal;
                    return (
                      <div
                        key={l.n}
                        style={{
                          fontSize: 24,
                          lineHeight: 1.45,
                          visibility: on ? 'visible' : 'hidden',
                          color: flash ? C.gold : undefined,
                        }}
                      >
                        <Code>{l.n}.</Code> {bold(l.zone)}
                        <span style={{ color: portal ? '#c9a7ff' : '#b5bac1' }}>{l.via}</span>
                      </div>
                    );
                  })}
                </div>
              </Embed>
            </Card>
          </SlideIn>
        </div>
      </Fit>
    </Stage>
  );
};

// ---------- Compos con código ----------
const CODE = 'MU-7KQ3-PX9A';
const IMPORT = 104;
/** Compo compartida con su código y la tarjeta de builds → 📥 Importar → importada */
export const Nov2Compos: React.FC<{ step?: string }> = ({ step = 'Novedad 5 · Compos' }) => {
  const frame = useCurrentFrame();
  const vertical = useVertical();
  const c = DATA.compo;
  const party = c.roles.reduce((n, x) => n + x.slots, 0);
  const done = useIn(IMPORT + 6, 14);
  const w = vertical ? 840 : 800;
  const codeGlow = frame >= 30 && frame < 70 ? 0.5 + 0.5 * Math.sin((frame - 30) / 5) : 0;
  return (
    <Stage
      caption={
        <Caption
          step={step}
          title={
            <>
              Comparte compos con <Gold>un código</Gold>
            </>
          }
          sub="Roles, cupos, builds y swaps. Otro gremio la ve y la importa en un clic."
        />
      }
    >
      <Fit h={0.9}>
        <div style={{ position: 'relative', width: 920 }}>
          <SlideIn at={2}>
            <Card time="hoy a las 18:30">
              <Embed author="IRON WOLVES [WOLF] • Compos" title={<><Emoji>{c.emoji}</Emoji> {c.name}</>}>
                <div style={{ fontSize: 24, lineHeight: 1.5 }}>
                  🔑 Código:{' '}
                  <span style={{ boxShadow: codeGlow ? `0 0 ${24 * codeGlow}px rgba(227,192,96,0.8)` : undefined, borderRadius: 6 }}>
                    <Code>{CODE}</Code>
                  </span>
                  <br />
                  👥 {c.roles.length} roles · party de {party}
                  <br />
                  🏰 Compartida por <b>Iron Wolves</b>
                </div>
                <SlideIn at={22} style={{ marginTop: 12 }}>
                  <Img src={staticFile('compo-card.png')} style={{ width: w, borderRadius: 8, display: 'block' }} />
                </SlideIn>
                <Small>Impórtala con /compo importar o en el panel → Contenidos → Importar con código</Small>
              </Embed>
              <div style={{ marginTop: 14 }}>
                <DButton label={<><Emoji>📥</Emoji> Importar como contenido nuevo</>} color={C.dGreen} pressed={frame >= IMPORT && frame < IMPORT + 8} />
              </div>
              {done > 0 && (
                <div
                  style={{
                    marginTop: 16,
                    fontSize: 24,
                    lineHeight: 1.45,
                    opacity: Math.min(1, done),
                    background: 'rgba(35,165,90,0.12)',
                    border: '2px solid rgba(35,165,90,0.6)',
                    borderRadius: 10,
                    padding: '12px 16px',
                  }}
                >
                  ✅ Contenido importado: <Emoji>{c.emoji}</Emoji> <b>{c.name}</b> con {c.roles.length} roles.
                  <Small>Ya sale en /ping. · Solo tú puedes ver esto</Small>
                </div>
              )}
            </Card>
          </SlideIn>
          <Cursor
            path={[
              { f: 0, x: 760, y: 900 },
              { f: 40, x: 330, y: 240 },
              { f: IMPORT - 10, x: 240, y: vertical ? 792 : 768 },
              { f: IMPORT + 40, x: 520, y: 960 },
            ]}
            clicks={[IMPORT]}
          />
        </div>
      </Fit>
    </Stage>
  );
};

// ---------- Temporadas de puntos ----------
const PODIUM = [
  { medal: '🥇', who: '@Kaelthorn', pts: 184, out: 23 },
  { medal: '🥈', who: '@Aurelia', pts: 171, out: 21 },
  { medal: '🥉', who: '@Vortex', pts: 158, out: 20 },
];
/** Anuncio de fin de temporada (seasonEndEmbed): podio final y la que empieza */
export const Nov2Temporadas: React.FC<{ step?: string }> = ({ step = 'Novedad 6 · Puntos' }) => {
  const frame = useCurrentFrame();
  return (
    <Stage
      caption={
        <Caption
          step={step}
          title={
            <>
              Ranking por <Gold>temporadas</Gold>
            </>
          }
          sub="Cada temporada cierra con su podio y queda en el historial. Con Premium."
        />
      }
    >
      <Fit>
        <div style={{ width: 920 }}>
          <div style={{ fontFamily: FONT_BODY, fontSize: 30, fontWeight: 700, color: '#f2f3f5', marginBottom: 14 }}>
            <span style={{ color: '#80848e' }}>#</span> ranking
          </div>
          <SlideIn at={4}>
            <Card time="hoy a las 00:00">
              <Embed author="TU GREMIO [TAG] • Ranking" title={<>🏁 Termina Temporada de Noviembre</>}>
                <div style={{ fontSize: 25, fontWeight: 700, color: '#f2f3f5', marginBottom: 6 }}>Podio final</div>
                {PODIUM.map((p, i) => {
                  const s = useIn(24 + i * 14, 12);
                  return (
                    <div
                      key={p.who}
                      style={{
                        fontSize: i === 0 ? 30 : 27,
                        lineHeight: 1.55,
                        opacity: Math.min(1, s),
                        transform: `scale(${0.85 + 0.15 * s})`,
                        transformOrigin: 'left center',
                      }}
                    >
                      <Emoji>{p.medal}</Emoji> <Mention glow={i === 0 && frame > 60 ? 0.5 + 0.5 * Math.sin(frame / 6) : 0}>{p.who}</Mention> — <b>{p.pts}</b> pts · {p.out} salidas
                    </div>
                  );
                })}
                <Small>42 jugadores · 3.126 puntos repartidos · del 1 nov 2026 al 30 nov 2026</Small>
                <SlideIn at={90} style={{ marginTop: 16 }}>
                  <div style={{ fontSize: 25, lineHeight: 1.45 }}>
                    🚀 Empieza <b>Temporada de Diciembre</b>: todos vuelven a cero. Consulta la clasificación con <Code>/ranking</Code>.
                  </div>
                </SlideIn>
              </Embed>
            </Card>
          </SlideIn>
        </div>
      </Fit>
    </Stage>
  );
};

/** Video «MassUp ahora conoce Albion» (novedades de diciembre) */
export const Novedades2Video: React.FC = () => (
  <AbsoluteFill>
    <Background />
    <Sequence from={TN2.hook.from} durationInFrames={TN2.hook.dur}>
      <SceneFade dur={TN2.hook.dur} fadeIn={1}>
        <Nov2Hook />
      </SceneFade>
    </Sequence>
    <Sequence from={TN2.vincular.from} durationInFrames={TN2.vincular.dur}>
      <SceneFade dur={TN2.vincular.dur}>
        <AlbVincular step="Novedad 1 · Vincular" />
      </SceneFade>
    </Sequence>
    <Sequence from={TN2.killboard.from} durationInFrames={TN2.killboard.dur}>
      <SceneFade dur={TN2.killboard.dur}>
        <Nov2Killboard />
      </SceneFade>
    </Sequence>
    <Sequence from={TN2.regear.from} durationInFrames={TN2.regear.dur}>
      <SceneFade dur={TN2.regear.dur}>
        <AlbRegear step="Novedad 3 · Regear" />
      </SceneFade>
    </Sequence>
    <Sequence from={TN2.rutas.from} durationInFrames={TN2.rutas.dur}>
      <SceneFade dur={TN2.rutas.dur}>
        <Nov2Rutas />
      </SceneFade>
    </Sequence>
    <Sequence from={TN2.compos.from} durationInFrames={TN2.compos.dur}>
      <SceneFade dur={TN2.compos.dur}>
        <Nov2Compos />
      </SceneFade>
    </Sequence>
    <Sequence from={TN2.temporadas.from} durationInFrames={TN2.temporadas.dur}>
      <SceneFade dur={TN2.temporadas.dur}>
        <Nov2Temporadas />
      </SceneFade>
    </Sequence>
    <Sequence from={TN2.outro.from} durationInFrames={TN2.outro.dur}>
      <SceneFade dur={TN2.outro.dur} fadeOut={1}>
        <Outro chips={['Gratis', 'En español', '🎁 Premium 7 días gratis']} footer="Prueba Premium: /plan → 🎁 Probar Premium 7 días" />
      </SceneFade>
    </Sequence>
  </AbsoluteFill>
);
