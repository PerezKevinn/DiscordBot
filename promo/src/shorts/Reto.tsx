import React from 'react';
import { AbsoluteFill, CalculateMetadataFunction, Easing, Freeze, Img, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { Background, HideSteps, SceneFade } from '../common';
import { Outro } from '../scenes/Outro';
import { C, FONT_BODY } from '../theme';
import { UserMsg } from '../videos/LootVideo';
import { LoopIn, ProgressBar, Punch, Rich, SCENES, TikTokText, Turn, colorFor } from './Short';
import { LOOP_DUR, RANK_START, RANK_STEP, RetoProps, RetoSeg, questionBody, questionItems, retoTimeline } from './retoTimeline';

type Q = Extract<RetoSeg, { type: 'pregunta' }>;

/** Etiqueta roja inclinada, como en los cortos diarios («POV», «Comenta tu número») */
const Kicker: React.FC<{ text: string; color?: string }> = ({ text, color = '#fe2c55' }) => (
  <div
    style={{
      fontFamily: FONT_BODY,
      fontWeight: 900,
      fontSize: 44,
      background: color,
      color: 'white',
      padding: '6px 26px',
      borderRadius: 12,
      textTransform: 'uppercase',
      letterSpacing: 2,
      transform: 'rotate(-3deg)',
    }}
  >
    <Rich text={text} />
  </div>
);

/** Cuenta atrás grande: anillo que se vacía y número que late en cada segundo */
const Countdown: React.FC<{ secs: number }> = ({ secs }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const total = secs * 30;
  const left = Math.max(1, secs - Math.floor(frame / 30));
  const beat = spring({ frame: frame % 30, fps, config: { damping: 9, stiffness: 260 } });
  const appear = spring({ frame, fps, config: { damping: 12, stiffness: 200 } });
  const p = Math.min(1, frame / total);
  const r = 92;
  const len = 2 * Math.PI * r;
  const urgent = left === 1;
  const ring = urgent ? '#fe2c55' : C.gold;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 34, transform: `scale(${appear})` }}>
      <div style={{ position: 'relative', width: 220, height: 220 }}>
        <svg width={220} height={220} style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
          <circle cx={110} cy={110} r={r} stroke="rgba(255,255,255,0.15)" strokeWidth={18} fill="rgba(0,0,0,0.55)" />
          <circle cx={110} cy={110} r={r} stroke={ring} strokeWidth={18} fill="none" strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * p} />
        </svg>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: FONT_BODY,
            fontWeight: 900,
            fontSize: 130,
            color: urgent ? '#ff5c7a' : 'white',
            transform: `scale(${1.35 - 0.35 * beat})`,
          }}
        >
          {left}
        </div>
      </div>
      <div style={{ fontFamily: FONT_BODY, fontWeight: 900, fontSize: 50, color: 'white', lineHeight: 1.15, WebkitTextStroke: '7px #000', paintOrder: 'stroke fill' }}>
        Comenta
        <br />
        <span style={{ color: C.gold }}>antes del 0</span> 👇
      </div>
    </div>
  );
};

/** Opción numerada que entra con golpe */
const Option: React.FC<{ text: string; at: number; compact?: boolean }> = ({ text, at, compact }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - at, fps, config: { damping: 12, stiffness: 240 } });
  const m = text.match(/^([^\s.)]{1,3})[.)]?\s+(.*)$/u);
  const [num, body] = m ? [m[1], m[2]] : ['•', text];
  const emoji = /\p{Extended_Pictographic}/u.test(num);
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: compact ? 18 : 26,
        width: compact ? undefined : 940,
        background: 'rgba(19,24,34,0.92)',
        border: `3px solid ${C.border}`,
        borderRadius: 26,
        padding: compact ? '18px 26px 18px 18px' : '22px 28px',
        boxShadow: '0 18px 40px rgba(0,0,0,0.45)',
        transform: compact ? `translateY(${(1 - s) * 80}px) scale(${0.8 + 0.2 * s})` : `translateX(${(1 - s) * 140}px) scale(${0.9 + 0.1 * s})`,
        opacity: Math.min(1, s * 1.5),
      }}
    >
      <div
        style={{
          minWidth: 92,
          height: 92,
          borderRadius: 20,
          background: emoji ? 'transparent' : C.gold,
          color: '#111',
          fontFamily: FONT_BODY,
          fontWeight: 900,
          fontSize: 58,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: emoji ? undefined : '0 6px 0 #000',
        }}
      >
        <Rich text={num} />
      </div>
      <div style={{ fontFamily: FONT_BODY, fontWeight: 800, fontSize: compact ? 54 : 54, lineHeight: 1.15, color: 'white', whiteSpace: compact ? 'nowrap' : undefined }}>
        <Rich text={body} />
      </div>
    </div>
  );
};

/** Tarjeta de kill con el valor tapado */
const KillCardHidden: React.FC<{ at: number }> = ({ at }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - at, fps, config: { damping: 14, stiffness: 160 } });
  const w = 940;
  const k = w / 914;
  const wobble = Math.sin(frame / 5) * 2;
  return (
    <div style={{ position: 'relative', width: w, transform: `scale(${0.85 + 0.15 * s})`, opacity: s }}>
      <Img src={staticFile('kill-card.png')} style={{ width: w, display: 'block', borderRadius: 16, boxShadow: '0 30px 70px rgba(0,0,0,0.6)' }} />
      <div
        style={{
          position: 'absolute',
          left: 340 * k,
          top: 10 * k,
          width: 240 * k,
          height: 56 * k,
          background: '#fe2c55',
          borderRadius: 12,
          color: 'white',
          fontFamily: FONT_BODY,
          fontWeight: 900,
          fontSize: 44,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `rotate(${-3 + wobble * 0.5}deg) scale(1.25)`,
          boxShadow: '0 8px 0 #000',
        }}
      >
        ¿¿ ?? ??
      </div>
    </div>
  );
};

/** Pregunta: titular desde el fotograma 0, luego opciones / chat / imagen y cuenta atrás */
const Question: React.FC<{ s: Q }> = ({ s }) => {
  const frame = useCurrentFrame();
  const items = questionItems(s);
  const body = questionBody(s);
  // opciones cortas («A) 5 M», «✅ Aprobar»): en fila
  const row = (s.options ?? []).every((o) => o.length <= 12);
  const punch = interpolate(frame, [0, 7], [1.12, 1], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const zoom = interpolate(frame, [0, body + (s.countdown ?? 0) * 30], [1, 1.05]);
  return (
    <AbsoluteFill style={{ padding: `170px 60px ${s.countdown ? 600 : 360}px`, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 46 }}>
      <div style={{ transform: `scale(${punch})`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 }}>
        {s.kicker && <Kicker text={s.kicker} />}
        <TikTokText text={s.title} size={s.title.length > 30 ? 92 : 108} />
        {s.sub && (
          <div style={{ fontFamily: FONT_BODY, fontWeight: 700, fontSize: 42, color: C.muted, textAlign: 'center' }}>
            <Rich text={s.sub} />
          </div>
        )}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22, transform: `scale(${zoom})` }}>
        {s.image === 'kill-card' && <KillCardHidden at={6} />}
        {s.chat && (
          <div
            style={{
              width: 680,
              zoom: 1.35,
              background: C.dChat,
              borderRadius: 22,
              padding: '26px 28px',
              display: 'flex',
              flexDirection: 'column',
              gap: 22,
              fontFamily: FONT_BODY,
              boxShadow: '0 30px 70px rgba(0,0,0,0.55), 0 0 0 2px rgba(255,255,255,0.06)',
            }}
          >
            <div style={{ fontSize: 26, fontWeight: 700, color: '#f2f3f5' }}>
              <span style={{ color: '#80848e' }}>#</span> {s.channel ?? 'general'}
            </div>
            {s.chat.map((c, i) => (
              <UserMsg key={i} who={c.who} color={colorFor(c.who)} at={items.chat[i]}>
                <Rich text={c.text} />
              </UserMsg>
            ))}
          </div>
        )}
        {s.options && (
          <div style={{ display: 'flex', flexDirection: row ? 'row' : 'column', gap: 22, marginTop: row ? 10 : 0 }}>
            {s.options.map((o, i) => (
              <Option key={i} text={o} at={items.options[i]} compact={row} />
            ))}
          </div>
        )}
      </div>
      {s.countdown ? (
        <Sequence from={body} layout="none">
          <div style={{ position: 'absolute', bottom: 360, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
            <Countdown secs={s.countdown} />
          </div>
        </Sequence>
      ) : null}
    </AbsoluteFill>
  );
};

/** Top N: puestos tapados que se revelan del último al primero */
const Ranking: React.FC<{ s: Extract<RetoSeg, { type: 'ranking' }> }> = ({ s }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const n = s.items.length;
  const punch = interpolate(frame, [0, 7], [1.12, 1], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  return (
    <AbsoluteFill style={{ padding: '170px 60px 360px', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 48 }}>
      <div style={{ transform: `scale(${punch})`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 }}>
        {s.kicker && <Kicker text={s.kicker} />}
        <TikTokText text={s.title} size={s.title.length > 30 ? 88 : 100} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        {s.items.map((text, i) => {
          // i = 0 es el puesto 1; se revela el último
          const at = RANK_START + (n - 1 - i) * RANK_STEP;
          const shown = frame >= at;
          const sp = shown ? spring({ frame: frame - at, fps, config: { damping: 11, stiffness: 260 } }) : 0;
          const top = i === 0;
          const glow = top && shown ? 0.5 + 0.5 * Math.sin((frame - at) / 4) : 0;
          return (
            <div
              key={i}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 24,
                width: 940,
                minHeight: 138,
                padding: '14px 24px',
                borderRadius: 24,
                background: top && shown ? 'rgba(227,192,96,0.16)' : 'rgba(19,24,34,0.92)',
                border: `3px solid ${top && shown ? C.gold : C.border}`,
                boxShadow: `0 16px 36px rgba(0,0,0,0.45), 0 0 ${40 * glow}px rgba(227,192,96,0.6)`,
                transform: `scale(${shown ? 1.12 - 0.12 * sp : 1})`,
              }}
            >
              <div
                style={{
                  minWidth: 92,
                  height: 92,
                  borderRadius: 20,
                  background: top ? C.gold : '#2a3142',
                  color: top ? '#111' : 'white',
                  fontFamily: FONT_BODY,
                  fontWeight: 900,
                  fontSize: 58,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {i + 1}
              </div>
              <div style={{ fontFamily: FONT_BODY, fontWeight: 800, fontSize: 52, lineHeight: 1.15, color: 'white', opacity: shown ? 1 : 0.35 }}>
                {shown ? <Rich text={text} /> : '? ? ?'}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/** Respuesta: destello verde, titular enorme y subtítulo */
const Answer: React.FC<{ s: Extract<RetoSeg, { type: 'respuesta' }> }> = ({ s }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const flash = interpolate(frame, [0, 2, 12], [0.85, 0.45, 0], { extrapolateRight: 'clamp' });
  const shake = frame < 10 ? Math.sin(frame * 3.1) * (10 - frame) * 1.6 : 0;
  const sub = spring({ frame: frame - 14, fps, config: { damping: 200 } });
  const pop = spring({ frame, fps, config: { damping: 11, stiffness: 300 } });
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', padding: '0 70px 260px', gap: 40, flexDirection: 'column' }}>
      <AbsoluteFill style={{ background: 'radial-gradient(60% 45% at 50% 42%, rgba(35,165,90,0.35), transparent 70%)' }} />
      <AbsoluteFill style={{ background: 'white', opacity: flash }} />
      {s.kicker && <Kicker text={s.kicker} color="#23a55a" />}
      <div style={{ transform: `translate(${shake}px, ${-shake / 2}px) scale(${1.6 - 0.6 * pop})` }}>
        <TikTokText text={s.title} size={s.title.length > 18 ? 112 : 136} />
      </div>
      {s.sub && (
        <div
          style={{
            fontFamily: FONT_BODY,
            fontWeight: 800,
            fontSize: 50,
            color: 'white',
            textAlign: 'center',
            opacity: sub,
            transform: `translateY(${(1 - sub) * 30}px)`,
            WebkitTextStroke: '7px #000',
            paintOrder: 'stroke fill',
          }}
        >
          <Rich text={s.sub} />
        </div>
      )}
    </AbsoluteFill>
  );
};

const SegView: React.FC<{ seg: RetoSeg; dur: number }> = ({ seg, dur }) => {
  switch (seg.type) {
    case 'pregunta':
      return <Question s={seg} />;
    case 'ranking':
      return <Ranking s={seg} />;
    case 'giro':
      return <Turn text={seg.text} />;
    case 'respuesta':
      return <Answer s={seg} />;
    case 'escena': {
      const Scene = SCENES[seg.key];
      return (
        <Punch dur={dur}>
          <HideSteps.Provider value>
            <Sequence from={-(seg.skip ?? 0)}>
              <Scene />
            </Sequence>
          </HideSteps.Provider>
        </Punch>
      );
    }
  }
};

/**
 * Corto «reto» (vertical): pide una respuesta en los comentarios desde el primer fotograma
 * (encuesta, adivinanza, error, ranking o juzgar), revela la respuesta y muestra el bot.
 */
export const Reto: React.FC<RetoProps> = (props) => {
  const tl = retoTimeline(props);
  const first = tl.segs[0];
  return (
    <AbsoluteFill>
      <Background />
      {tl.segs.map(({ seg, from, dur }, i) => (
        <Sequence key={i} from={from} durationInFrames={dur}>
          {seg.type === 'escena' ? (
            <SegView seg={seg} dur={dur} />
          ) : (
            <SceneFade dur={dur} fadeIn={0} fadeOut={seg.type === 'giro' ? 3 : 2}>
              <SegView seg={seg} dur={dur} />
            </SceneFade>
          )}
        </Sequence>
      ))}
      <Sequence from={tl.outro}>
        <Punch dur={tl.total - tl.outro}>
          <Outro tagline={<Rich text={props.tagline} />} chips={props.chips} footer={<Rich text={props.ask} />} speed={1.6} />
        </Punch>
      </Sequence>
      {/* bucle: los últimos fotogramas funden con el primero */}
      <Sequence from={tl.total - LOOP_DUR}>
        <LoopIn>
          <Background />
          <Freeze frame={0}>
            <SegView seg={first.seg} dur={first.dur} />
          </Freeze>
        </LoopIn>
      </Sequence>
      <ProgressBar />
    </AbsoluteFill>
  );
};

export const calculateRetoMetadata: CalculateMetadataFunction<RetoProps> = ({ props }) => ({
  durationInFrames: retoTimeline(props).total,
});

export const RETO_DEFAULT: RetoProps = {
  segs: [
    {
      type: 'pregunta',
      kicker: 'Comenta tu número',
      title: '¿Qué tipo de *Caller* eres?',
      options: ['1. El del @everyone a las 3 AM', '2. El que arma la party por DM', '3. El que llega tarde a su gank'],
    },
    { type: 'giro', text: 'El 4: el que usa *MassUp*' },
    { type: 'escena', key: 'ping' },
    { type: 'escena', key: 'mando' },
  ],
  tagline: 'Party armada en *15 segundos*.',
  chips: ['Gratis', 'En español'],
  ask: '¿1, 2 o 3? Comenta 👇',
};
