/**
 * Escenas de las novedades del 2 de diciembre para los videos cortos:
 *  - `prueba`: bienvenida al añadir el bot → 🎁 Probar Premium 7 días → prueba activada
 *    (textos de src/utils/community.ts).
 *  - `panelloot`: pestaña «Reparto de loot» del panel rediseñado, con los pagos marcándose
 *    (maqueta de dashboard/src/components/LootTab.tsx; números de src/loot.tsx).
 */
import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { Caption, Cursor, DButton, Emoji, Gold, Stage } from '../common';
import { Card, Embed, Small, silver } from '../discord';
import { LOOT, PLAYERS } from '../loot';
import { C, FONT_BODY } from '../theme';

const useIn = (at: number) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return frame < at ? 0 : spring({ frame: frame - at, fps, config: { damping: 200 } });
};

// ---------- Prueba de Premium ----------
const TRIAL = 92;
export const UpdPrueba: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = useIn(0);
  const ok = frame >= TRIAL + 6 ? spring({ frame: frame - TRIAL - 6, fps, config: { damping: 13 } }) : 0;
  const line = { fontSize: 21, lineHeight: 1.45 } as const;
  return (
    <Stage
      caption={
        <Caption
          title={
            <>
              Premium <Gold>7 días gratis</Gold>
            </>
          }
          sub="Únete al servidor de soporte y pulsa un botón. Al terminar vuelves a Gratis sin perder nada."
        />
      }
    >
      <div style={{ position: 'relative', opacity: enter, transform: `translateY(${(1 - enter) * 60}px)` }}>
        <Card time="hoy a las 18:30">
          <Embed title={<><Emoji>👋</Emoji> ¡Gracias por añadir MassUp!</>}>
            <div style={line}>
              Así lo dejas listo en un par de minutos:
              <br />
              <b>1.</b> Escribe <code>/panel</code> y entra en el panel web: canal de pings, rol de Caller y contenidos.
              <br />
              <b>2.</b> Prueba un ping con <code>/ping</code>: tu gente se anota en su rol desde el mensaje.
              <br />
              <b>3.</b> Activa lo que te sirva: killboard, regear, tickets, vínculos de Albion o rutas con <code>/ruta</code>.
            </div>
            <div style={{ ...line, marginTop: 12, background: frame >= 40 ? 'rgba(227,192,96,0.14)' : undefined, borderRadius: 8, padding: '4px 8px', marginLeft: -8 }}>
              🎁 <b>Prueba Premium 7 días gratis:</b> únete al servidor de soporte y pulsa el botón de abajo.
            </div>
            <Small>MassUp · usa /plan para ver qué incluye cada plan</Small>
          </Embed>
          <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
            <DButton label={<><Emoji>🖥️</Emoji> Abrir el panel</>} />
            <DButton label={<><Emoji>💬</Emoji> Servidor de soporte</>} />
            <DButton label={<><Emoji>🎁</Emoji> Probar Premium 7 días</>} color={C.dGreen} pressed={frame >= TRIAL && frame < TRIAL + 8} />
          </div>
          {ok > 0 && (
            <div style={{ marginTop: 16, opacity: ok, transform: `scale(${0.9 + ok * 0.1})`, transformOrigin: 'left center' }}>
              <div style={{ fontSize: 19, color: '#949ba4', marginBottom: 6 }}>👁️ Solo tú puedes ver esto</div>
              <div style={{ fontSize: 25, lineHeight: 1.45 }}>
                ✅ <b>Prueba de Premium activada</b> hasta el 9 de diciembre de 2026. ¡Gracias por unirte a la comunidad!
              </div>
              <Small>Mira todo lo que incluye con /plan. Al terminar, el servidor vuelve a Gratis sin perder nada de lo configurado.</Small>
            </div>
          )}
        </Card>
        <Cursor
          path={[
            { f: 0, x: 760, y: 760 },
            { f: TRIAL - 8, x: 190, y: 555 },
            { f: TRIAL + 40, x: 700, y: 760 },
          ]}
          clicks={[TRIAL]}
        />
      </div>
    </Stage>
  );
};

// ---------- Panel: Reparto de loot ----------
const P = {
  bg: '#0b0e14',
  surface: '#131822',
  surface2: '#182030',
  border: '#212836',
  text: '#eef1f6',
  muted: '#8b95a7',
  accent: C.slate,
  success: '#3ccf7e',
};
const short = (n: number) => {
  const f = (v: number) => v.toLocaleString('es', { maximumFractionDigits: v < 10 ? 2 : 1 });
  if (n >= 1e6) return `${f(n / 1e6)} M`;
  if (n >= 1e3) return `${f(n / 1e3)} K`;
  return String(n);
};
/** Los dos primeros ya estaban pagados; el resto se marca con un clic cada uno */
const PAID_AT = [-1, -1, 52, 66, 80, 94, 108];
const OPEN = 34;

const Kpi: React.FC<{ value: string; label: string; hint: string; gold?: boolean }> = ({ value, label, hint, gold }) => (
  <div style={{ padding: '16px 20px', borderRadius: 14, background: P.surface, border: `1px solid ${P.border}` }}>
    <div style={{ fontSize: 40, fontWeight: 800, color: gold ? C.gold : P.text, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
    <div style={{ fontSize: 21, fontWeight: 600, color: '#c3cad6' }}>{label}</div>
    <div style={{ fontSize: 18, color: P.muted }}>{hint}</div>
  </div>
);

export const UpdPanelLoot: React.FC = () => {
  const frame = useCurrentFrame();
  const enter = useIn(0);
  const open = frame >= OPEN;
  const paidFlags = PLAYERS.map((_, i) => frame >= PAID_AT[i]);
  const paid = paidFlags.filter(Boolean).length;
  const done = paid === PLAYERS.length;
  const owed = PLAYERS.reduce((n, p, i) => n + (paidFlags[i] ? 0 : p.amount), 0);
  const fill = interpolate(paid, [0, PLAYERS.length], [0, 100]);
  const parts = [
    { label: 'Jugadores', value: LOOT.perPlayer * LOOT.players, color: P.accent },
    { label: `Gremio ${LOOT.taxPct} %`, value: LOOT.guildTotal, color: C.gold },
    { label: `Vendedor (${LOOT.seller})`, value: LOOT.sellerFee, color: P.success },
    { label: `Reparaciones (${LOOT.repairsBy})`, value: LOOT.repairs, color: P.muted },
  ];
  const clicks = PAID_AT.filter((f) => f > 0);
  // posición de cada etiqueta de jugador (2 columnas) para el cursor
  const chipPos = (i: number) => ({ x: 235 + (i % 2) * 460, y: 654 + Math.floor(i / 2) * 62 });
  const path = [
    { f: 0, x: 700, y: 1000 },
    { f: OPEN - 6, x: 150, y: 644 },
    ...clicks.flatMap((c) => {
      const i = PAID_AT.indexOf(c);
      const p = chipPos(i);
      return [{ f: c - 4, ...p }, { f: c + 2, ...p }];
    }),
    { f: 150, x: 640, y: 900 },
  ];
  return (
    <Stage
      caption={
        <Caption
          title={
            <>
              Panel <Gold>rediseñado</Gold>
            </>
          }
          sub="Quién cobró y quién no, de un vistazo. Pings, puntos, reparto y regear con resumen arriba."
        />
      }
    >
      <div
        style={{
          position: 'relative',
          width: 920,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 60}px)`,
          fontFamily: FONT_BODY,
          color: P.text,
          background: P.bg,
          borderRadius: 24,
          padding: 24,
          border: `1px solid ${P.border}`,
          boxShadow: '0 30px 70px rgba(0,0,0,0.55)',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 32, fontWeight: 800 }}>Reparto de loot</div>
          <div style={{ fontSize: 18, color: P.muted }}>panel.massup.shop</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Kpi value={short(LOOT.total)} label="Plata repartida" hint="últimos 30 días" />
          <Kpi value={owed ? short(owed) : '0'} label="Por pagar" hint={owed ? 'a jugadores que aún no cobran' : 'todo pagado'} gold={owed > 0} />
          <Kpi value={short(LOOT.guildTotal)} label="Para el gremio" hint="recargo y sobrantes" />
          <Kpi value="1" label="Repartos" hint="últimos 30 días" />
        </div>

        <div style={{ background: P.surface2, borderRadius: 16, padding: '18px 20px', border: `1px solid ${done ? 'rgba(60,207,126,0.5)' : P.border}`, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 25, fontWeight: 700 }}>Gankeo en Caminos de Avalon</div>
              <div style={{ fontSize: 18, color: P.muted }}>hoy 22:10 · Gankeo · por {LOOT.seller}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 34, fontWeight: 800, color: C.gold }}>{silver(LOOT.perPlayer)}</div>
              <div style={{ fontSize: 17, color: P.muted }}>de plata c/u · {LOOT.players} jugadores</div>
            </div>
          </div>
          <div style={{ display: 'flex', height: 14, borderRadius: 99, overflow: 'hidden', gap: 2 }}>
            {parts.map((p) => (
              <div key={p.label} style={{ flexGrow: p.value, background: p.color }} />
            ))}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 17, color: '#c3cad6' }}>
            <span>
              Total <b>{silver(LOOT.total)}</b>
            </span>
            {parts.map((p) => (
              <span key={p.label}>
                <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 9, background: p.color, marginRight: 4 }} />
                {p.label} {silver(p.value)}
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 20 }}>
            <b style={{ color: done ? P.success : C.gold }}>{done ? '✅ Todo pagado' : `💸 ${paid}/${PLAYERS.length} pagados`}</b>
            {!done && <span style={{ color: P.muted }}>Faltan {silver(owed)} de plata</span>}
          </div>
          <div style={{ height: 10, borderRadius: 99, background: P.surface }}>
            <div style={{ width: `${fill}%`, height: '100%', borderRadius: 99, background: done ? P.success : C.gold }} />
          </div>
          {open && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {PLAYERS.map((p, i) => {
                const on = paidFlags[i];
                return (
                  <div
                    key={p.name}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '30px 1fr auto',
                      alignItems: 'center',
                      gap: 8,
                      padding: '9px 12px',
                      borderRadius: 12,
                      fontSize: 20,
                      background: on ? 'rgba(60,207,126,0.10)' : P.surface,
                      border: `2px ${on ? 'solid' : 'dashed'} ${on ? 'rgba(60,207,126,0.55)' : '#2c3546'}`,
                      boxShadow: frame >= PAID_AT[i] && frame < PAID_AT[i] + 6 ? `0 0 0 3px ${C.gold}` : undefined,
                    }}
                  >
                    <span>{on ? '✅' : '⏳'}</span>
                    <span>{p.name}</span>
                    <b style={{ color: on ? P.success : P.text }}>{silver(p.amount)}</b>
                  </div>
                );
              })}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10 }}>
            <div
              style={{
                fontSize: 19,
                padding: '8px 16px',
                borderRadius: 10,
                background: P.surface,
                border: `1px solid ${P.border}`,
                boxShadow: frame >= OPEN && frame < OPEN + 6 ? `0 0 0 3px ${C.gold}` : undefined,
              }}
            >
              {open ? 'Ocultar jugadores' : '💸 Marcar pagos'}
            </div>
            <div style={{ flex: 1 }} />
            <div style={{ fontSize: 19, padding: '8px 16px', color: P.muted }}>Ver en Discord</div>
          </div>
        </div>
        <Cursor path={path} clicks={[OPEN, ...clicks]} />
      </div>
    </Stage>
  );
};
