/**
 * Escenas de las funciones de Albion (vínculo de cuenta, killboard y regear) para los videos cortos.
 * Reproducen los mensajes reales del bot (src/handlers/albionHandler.ts, src/utils/killfeedCard.ts,
 * src/handlers/regearHandler.ts) con datos de ejemplo.
 */
import React from 'react';
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { Caption, Cursor, DButton, Emoji, Gold, Mention, Stage } from '../common';
import { Card, DSelect, Embed, Small } from '../discord';
import { C, FONT_BODY } from '../theme';

export const useIn = (at: number, damping = 200) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return frame < at ? 0 : spring({ frame: frame - at, fps, config: { damping } });
};

/**
 * Entrada de una tarjeta: baja con `top` (posición, no transformación) y un velo del color del fondo
 * se desvanece encima. Con opacidad y transformaciones sobre la propia tarjeta, Chrome a resolución
 * completa a veces no pintaba su contenido en algún fotograma suelto y la tarjeta parpadeaba.
 */
export const SlideIn: React.FC<{ at: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ at, children, style }) => {
  const frame = useCurrentFrame();
  if (frame < at) return null;
  const s = interpolate(frame - at, [0, 9], [0, 1], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  return (
    <div style={{ position: 'relative', top: Math.round((1 - s) * 40), ...style }}>
      {children}
      {s < 1 && <div style={{ position: 'absolute', inset: -2, background: C.bg, opacity: 1 - s, borderRadius: 8 }} />}
    </div>
  );
};

/** Barra de comandos de Discord con el texto escrito letra a letra */
export const CommandBar: React.FC<{ text: string; from: number; to: number }> = ({ text, from, to }) => {
  const frame = useCurrentFrame();
  const n = Math.round(Math.max(0, Math.min(1, (frame - from) / (to - from))) * text.length);
  return (
    <div style={{ background: C.dInput, borderRadius: 12, padding: '18px 24px', fontSize: 28, color: '#f2f3f5', fontFamily: FONT_BODY, marginBottom: 18 }}>
      {text.slice(0, n)}
      <span style={{ opacity: frame % 20 < 10 ? 1 : 0, color: C.gold }}>|</span>
    </div>
  );
};

export const Field: React.FC<{ name: React.ReactNode; value: React.ReactNode }> = ({ name, value }) => (
  <div style={{ fontSize: 25, lineHeight: 1.4 }}>
    <div style={{ fontWeight: 700, color: '#f2f3f5' }}>{name}</div>
    <div>{value}</div>
  </div>
);

// ---------- Vincular cuenta ----------
const LINK_CLICK = 70;
/** /vincular → «¿Eres Kaelthorn?» → Sí, soy yo → vinculado y roles del gremio */
export const AlbVincular: React.FC<{ step?: string }> = ({ step }) => {
  const frame = useCurrentFrame();
  const card = useIn(26);
  const roles = [useIn(LINK_CLICK + 22, 12), useIn(LINK_CLICK + 32, 12)];
  return (
    <Stage caption={<Caption step={step} title={<>Vincula tu <Gold>personaje</Gold></>} sub="Y el bot da los roles de tu gremio o alianza de Albion." />}>
      <div style={{ position: 'relative', width: 920 }}>
        <CommandBar text="/vincular personaje: Kaelthorn" from={0} to={22} />
        {card > 0 && (
          <div style={{ opacity: Math.min(1, card), transform: card < 0.999 ? `translateY(${(1 - card) * 40}px)` : undefined }}>
            <Card ephemeral>
              {frame < LINK_CLICK + 6 ? (
                <>
                  <Embed title={<><Emoji>🧙</Emoji> ¿Eres Kaelthorn?</>}>
                    <div style={{ fontSize: 27, lineHeight: 1.5 }}>
                      🛡️ <b>Iron Wolves</b> [WOLF] · América
                      <br />
                      <span style={{ color: '#b5bac1' }}>Vincula solo tu propio personaje.</span>
                    </div>
                  </Embed>
                  <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                    <DButton label={<><Emoji>✅</Emoji> Sí, soy yo</>} color={C.dGreen} pressed={frame >= LINK_CLICK && frame < LINK_CLICK + 8} big />
                    <DButton label="Cancelar" big />
                  </div>
                </>
              ) : (
                <div style={{ fontSize: 34, lineHeight: 1.5 }}>
                  ✅ Vinculado a <b>Kaelthorn</b> (América).
                  <div style={{ display: 'flex', gap: 14, marginTop: 16, flexWrap: 'wrap' }}>
                    {['@Iron Wolves', '@Northern Pact'].map((r, i) => (
                      <span key={r} style={{ opacity: Math.min(1, roles[i]), transform: `scale(${0.6 + 0.4 * roles[i]})`, display: 'inline-block' }}>
                        <Mention glow={1 - roles[i]}>{r}</Mention>
                      </span>
                    ))}
                  </div>
                  <Small>Roles de Albion asignados · se revisan solos cada pocas horas</Small>
                </div>
              )}
            </Card>
          </div>
        )}
        <Cursor path={[{ f: 0, x: 760, y: 640 }, { f: LINK_CLICK - 8, x: 200, y: 420 }, { f: LINK_CLICK + 40, x: 420, y: 560 }]} clicks={[LINK_CLICK]} />
      </div>
    </Stage>
  );
};

// ---------- Killboard ----------
const KILLS = [
  { at: 8, kind: 'kill', title: 'Kaelthorn mató a Zyrex', k: 'Kaelthorn · Iron Wolves [WOLF]', v: 'Zyrex · Dark Order [DRK]', fame: '1,2 M', group: '5 jugadores', wk: 'Espada tallada', wv: 'Arco susurrante' },
  { at: 48, kind: 'death', title: 'Nyx cayó ante Draven', k: 'Draven · Red Fang [RFG]', v: 'Nyx · Iron Wolves [WOLF]', fame: '640 mil', group: '3 jugadores', wk: 'Daga doble', wv: 'Bastón sagrado' },
  { at: 88, kind: 'kill', title: 'Vortex mató a Ragnar', k: 'Vortex · Iron Wolves [WOLF]', v: 'Ragnar · Dark Order [DRK]', fame: '2,8 M', group: '7 jugadores', wk: 'Bastón flamígero', wv: 'Bastón natural' },
] as const;
/** Canal #killboard que se llena con las kills (verde) y muertes (rojo) del gremio */
export const AlbKillboard: React.FC = () => (
  <Stage caption={<Caption title={<>Killboard <Gold>en vivo</Gold></>} sub="Cada kill y cada muerte del gremio, solas en su canal." />}>
    <div style={{ width: 920, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ fontFamily: FONT_BODY, fontSize: 30, fontWeight: 700, color: '#f2f3f5' }}>
        <span style={{ color: '#80848e' }}>#</span> killboard
      </div>
      {KILLS.map((e) => (
        <SlideIn key={e.title} at={e.at}>
          <Embed
            style={{ borderLeftColor: e.kind === 'kill' ? '#23a55a' : C.dRed, background: C.dChat, fontFamily: FONT_BODY, color: '#dbdee1' }}
            title={<>{e.kind === 'kill' ? '⚔️' : '💀'} {e.title}</>}
          >
            <div style={{ fontSize: 25, lineHeight: 1.45, marginBottom: 10 }}>
              🗡️ {e.k}
              <br />
              🩸 {e.v}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
              <Field name="✨ Fama" value={e.fame} />
              <Field name="👥 Grupo" value={e.group} />
              <Field name="⚔️ Arma" value={e.kind === 'kill' ? e.wk : e.wv} />
            </div>
          </Embed>
        </SlideIn>
      ))}
    </div>
  </Stage>
);

// ---------- Regear ----------
const PICK = 28;
const CHECK = 40;
const POST = 62;
const DECIDE = 120;
const DELIVER = 160;
/**
 * 🩹 Regear: elige la muerte de la salida → el bot la comprueba en el killboard → solicitud al canal
 * de regear. Con `cheat`, la armadura era de menor tier que la que pedía la salida y el oficial la rechaza.
 */
export const AlbRegear: React.FC<{ cheat?: boolean; step?: string }> = ({ cheat, step }) => {
  const frame = useCurrentFrame();
  const req = Math.min(1, useIn(POST));
  const decided = frame >= DECIDE + 4;
  const delivered = !cheat && frame >= DELIVER + 4;
  const status = cheat ? (decided ? 'Rechazado' : 'Pendiente') : delivered ? 'Entregado' : decided ? 'Aprobado' : 'Pendiente';
  const border = status === 'Rechazado' ? C.dRed : status === 'Pendiente' ? C.goldDeep : '#23a55a';
  return (
    <Stage
      caption={
        cheat ? (
          <Caption title={<>El bot <Gold>revisa la build</Gold></>} sub="Compara el equipo perdido con la build del rol y el tier de la salida." />
        ) : (
          <Caption step={step} title={<>Regear <Gold>en 3 clics</Gold></>} sub="El bot comprueba la muerte en el killboard y los oficiales la aprueban." />
        )
      }
    >
      <div style={{ position: 'relative', width: 920 }}>
        {frame < POST ? (
          <Card ephemeral>
            <div style={{ fontSize: 30, marginBottom: 16 }}>
              🩹 ¿Qué muerte de <b>Kaelthorn</b> quieres que te repongan de <b>Gankeo en Caminos de Avalon</b>?
            </div>
            {frame < CHECK ? (
              <DSelect highlight={frame >= PICK ? 1 : 0}>21:42 UTC · ante Zyrex</DSelect>
            ) : (
              <div style={{ fontSize: 26, color: '#b5bac1' }}>⏳ Comprobando la muerte en el killboard…</div>
            )}
          </Card>
        ) : (
          <div style={{ opacity: req, transform: req < 0.999 ? `translateY(${(1 - req) * 40}px)` : undefined }}>
            <div style={{ fontFamily: FONT_BODY, fontSize: 30, fontWeight: 700, color: '#f2f3f5', marginBottom: 14 }}>
              <span style={{ color: '#80848e' }}>#</span> regear
            </div>
            <Card time="hoy a las 22:31">
              <Embed style={{ borderLeftColor: border }} title={<>🩹 Kaelthorn · {status}</>}>
                <div style={{ fontSize: 25, lineHeight: 1.5 }}>
                  <Mention>@Kaelthorn</Mention> murió ante <b>Zyrex</b> (Dark Order).
                  <br />
                  ⚔️ Salida: <b>Gankeo en Caminos de Avalon</b> · rol <b>Tanque de atrape</b>
                  <br />
                  🎒 Maza pesada · Casco de guardián · {cheat ? 'Armadura de soldado' : 'Armadura de guardián'} · Botas de guardián
                  <br />
                  IP <b>{cheat ? '1.084' : '1.312'}</b> · 186 mil de fama
                </div>
                <div style={{ marginTop: 12 }}>
                  {cheat ? (
                    <Field name="⚠️ Revisar" value="Armadura: equivalente T6, por debajo del T8 que pedía la salida." />
                  ) : (
                    <Field name="✅ Build" value="El equipo coincide con la build del rol." />
                  )}
                </div>
                {decided && (
                  <div style={{ marginTop: 12 }}>
                    <Field
                      name="Historial"
                      value={
                        <>
                          {cheat ? '✖️ Rechazado' : '✅ Aprobado'} por <Mention>@Oficial</Mention>
                          {cheat ? ': la build pedía T8' : ''}
                          {delivered && (
                            <>
                              <br />📦 Entregado por <Mention>@Oficial</Mention>
                            </>
                          )}
                        </>
                      }
                    />
                  </div>
                )}
              </Embed>
              <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                {!decided ? (
                  <>
                    <DButton label={<><Emoji>✅</Emoji> Aprobar</>} color={C.dGreen} pressed={!cheat && frame >= DECIDE && frame < DECIDE + 8} big />
                    <DButton label={<><Emoji>✖️</Emoji> Rechazar</>} color={C.dRed} pressed={!!cheat && frame >= DECIDE && frame < DECIDE + 8} big />
                  </>
                ) : !cheat && !delivered ? (
                  <DButton label={<><Emoji>📦</Emoji> Marcar entregado</>} color={C.dBlurple} pressed={frame >= DELIVER && frame < DELIVER + 8} big />
                ) : null}
              </div>
            </Card>
          </div>
        )}
        <Cursor
          path={[
            { f: 0, x: 760, y: 520 },
            { f: PICK - 4, x: 300, y: 250 },
            { f: DECIDE - 10, x: cheat ? 350 : 110, y: 505 },
            { f: DECIDE + 14, x: cheat ? 350 : 110, y: 505 },
            { f: DELIVER - 6, x: 170, y: 592 },
          ]}
          clicks={cheat ? [PICK, DECIDE] : [PICK, DECIDE, DELIVER]}
        />
      </div>
    </Stage>
  );
};

export const AlbRegearCheat: React.FC = () => <AlbRegear cheat />;
