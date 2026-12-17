import React from 'react';
import { AbsoluteFill, CalculateMetadataFunction, Easing, Freeze, Img, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { Background, HideSteps, SceneFade } from '../common';
import { Outro } from '../scenes/Outro';
import { C, FONT_BODY } from '../theme';
import { UserMsg } from '../videos/LootVideo';
import { LoopIn, ProgressBar, Punch, Rich, SCENES, TikTokText, Turn, colorFor } from './Short';
import { LOOP_DUR, RANK_START, RANK_STEP, RetoProps, RetoSeg, RuletaItem, SPIN_INTRO, SPIN_STEP, VERSUS_BODY, questionBody, questionItems, retoTimeline, segDur, spinOrder } from './retoTimeline';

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

/** Icono de ítem de Albion (public/items/<id>.png, lo baja scripts/itemIcons.ts) o emoji */
const ItemArt: React.FC<{ item: RuletaItem; size: number }> = ({ item, size }) =>
  item.icon ? (
    <Img src={staticFile(`items/${item.icon}.png`)} style={{ width: size, height: size, objectFit: 'contain', filter: 'drop-shadow(0 18px 30px rgba(0,0,0,0.6))' }} />
  ) : (
    <div style={{ fontSize: size * 0.72, lineHeight: 1 }}>
      <Rich text={item.emoji ?? '❓'} />
    </div>
  );

/** «Haz pausa»: las opciones cambian cada 3 fotogramas; la que quede al pausar es la tuya */
const Ruleta: React.FC<{ s: Extract<RetoSeg, { type: 'ruleta' }> }> = ({ s }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const dur = segDur(s);
  const steps = Math.ceil((dur - SPIN_INTRO) / SPIN_STEP) + 1;
  const order = spinOrder(s.items.length, steps);
  const k = Math.max(0, Math.floor((frame - SPIN_INTRO) / SPIN_STEP));
  const item = s.items[frame < SPIN_INTRO ? 0 : order[k]];
  const local = frame < SPIN_INTRO ? frame : (frame - SPIN_INTRO) % SPIN_STEP;
  const pop = frame < SPIN_INTRO ? spring({ frame, fps, config: { damping: 12, stiffness: 220 } }) : interpolate(local, [0, SPIN_STEP], [1.06, 1]);
  const punch = interpolate(frame, [0, 7], [1.12, 1], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const blink = Math.floor(frame / 8) % 2 === 0;
  const hue = frame < SPIN_INTRO ? 0 : (k % 2) * 0.08;
  return (
    <AbsoluteFill style={{ padding: '170px 60px 360px', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 44 }}>
      <AbsoluteFill style={{ background: `radial-gradient(55% 35% at 50% 55%, rgba(227,192,96,${0.18 + hue}), transparent 70%)` }} />
      <div style={{ transform: `scale(${punch})`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 }}>
        <Kicker text={s.kicker ?? '⏸️ Haz pausa'} />
        <TikTokText text={s.title} size={s.title.length > 34 ? 84 : 98} />
      </div>
      <div
        style={{
          width: 700,
          height: 700,
          borderRadius: 44,
          background: 'linear-gradient(160deg, rgba(36,44,60,0.95), rgba(14,18,26,0.95))',
          border: `6px solid ${C.gold}`,
          boxShadow: `0 30px 80px rgba(0,0,0,0.6), 0 0 ${blink ? 60 : 30}px rgba(227,192,96,0.45)`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 18,
          transform: `scale(${pop})`,
        }}
      >
        <ItemArt item={item} size={430} />
        <div style={{ fontFamily: FONT_BODY, fontWeight: 900, fontSize: 64, color: 'white', textAlign: 'center', padding: '0 30px', lineHeight: 1.05 }}>
          <Rich text={item.name} />
        </div>
      </div>
      <div
        style={{
          fontFamily: FONT_BODY,
          fontWeight: 900,
          fontSize: 50,
          color: blink ? C.gold : 'white',
          WebkitTextStroke: '7px #000',
          paintOrder: 'stroke fill',
          textAlign: 'center',
        }}
      >
        👆 Toca y comenta qué te tocó
      </div>
    </AbsoluteFill>
  );
};

/** Mitad de la pantalla del versus */
const VersusSide: React.FC<{ item: RuletaItem; color: string; dot: string; at: number; from: 'left' | 'right' }> = ({ item, color, dot, at, from }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - at, fps, config: { damping: 13, stiffness: 200 } });
  const bob = Math.sin((frame + (from === 'left' ? 0 : 15)) / 9) * 6;
  return (
    <div
      style={{
        width: 960,
        height: 470,
        borderRadius: 40,
        background: `linear-gradient(135deg, ${color}, rgba(10,12,18,0.9) 85%)`,
        border: '4px solid rgba(255,255,255,0.18)',
        boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
        display: 'flex',
        alignItems: 'center',
        gap: 30,
        padding: '0 46px',
        transform: `translateX(${(1 - s) * (from === 'left' ? -1100 : 1100)}px)`,
      }}
    >
      <div style={{ transform: `translateY(${bob}px)` }}>
        <ItemArt item={item} size={330} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18, flex: 1 }}>
        <div style={{ fontSize: 80, lineHeight: 1 }}>
          <Rich text={dot} />
        </div>
        <div style={{ fontFamily: FONT_BODY, fontWeight: 900, fontSize: 64, lineHeight: 1.08, color: 'white', WebkitTextStroke: '6px #000', paintOrder: 'stroke fill' }}>
          <Rich text={item.name} />
        </div>
      </div>
    </div>
  );
};

/** ¿Qué prefieres?: rojo arriba, azul abajo, «VS» que cae en medio */
const Versus: React.FC<{ s: Extract<RetoSeg, { type: 'versus' }> }> = ({ s }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const punch = interpolate(frame, [0, 7], [1.12, 1], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const vs = spring({ frame: frame - 8, fps, config: { damping: 9, stiffness: 260 } });
  const shake = frame >= 8 && frame < 18 ? Math.sin(frame * 3.1) * (18 - frame) * 1.4 : 0;
  return (
    <AbsoluteFill style={{ padding: `170px 60px ${s.countdown ? 560 : 360}px`, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 30 }}>
      <div style={{ transform: `scale(${punch})`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 }}>
        {s.kicker && <Kicker text={s.kicker} />}
        <TikTokText text={s.title} size={s.title.length > 30 ? 84 : 98} />
      </div>
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 34, transform: `translate(${shake}px, ${-shake / 2}px) scale(${s.countdown ? 0.86 : 1})` }}>
        <VersusSide item={s.a} color="rgba(254,44,85,0.85)" dot="🔴" at={0} from="left" />
        <VersusSide item={s.b} color="rgba(44,110,240,0.85)" dot="🔵" at={4} from="right" />
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: 190,
            height: 190,
            marginLeft: -95,
            marginTop: -95,
            borderRadius: '50%',
            background: C.gold,
            border: '8px solid #000',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: FONT_BODY,
            fontWeight: 900,
            fontSize: 88,
            color: '#111',
            transform: `scale(${vs * (2 - vs)}) rotate(${(1 - vs) * -180}deg)`,
            boxShadow: '0 0 60px rgba(227,192,96,0.8)',
          }}
        >
          VS
        </div>
      </div>
      {s.countdown ? (
        <Sequence from={VERSUS_BODY} layout="none">
          <div style={{ position: 'absolute', bottom: 340, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
            <Countdown secs={s.countdown} />
          </div>
        </Sequence>
      ) : null}
    </AbsoluteFill>
  );
};

/** Pegatina de video de respuesta: «Respuesta a @usuario» con su comentario */
const ReplySticker: React.FC<{ user: string; text: string }> = ({ user, text }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - 2, fps, config: { damping: 12, stiffness: 220 } });
  return (
    <div
      style={{
        position: 'absolute',
        top: 64,
        left: 60,
        maxWidth: 760,
        display: 'flex',
        gap: 18,
        alignItems: 'center',
        background: 'white',
        borderRadius: 26,
        padding: '18px 26px 18px 18px',
        boxShadow: '0 16px 40px rgba(0,0,0,0.5)',
        transform: `rotate(-2deg) scale(${frame < 2 ? 1 : s})`,
        transformOrigin: 'left top',
        fontFamily: FONT_BODY,
      }}
    >
      <div style={{ width: 74, height: 74, borderRadius: '50%', background: colorFor(user), flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: 38, color: 'white' }}>
        {[...user][0]?.toUpperCase()}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ fontSize: 28, fontWeight: 700, color: '#6b6f76' }}>Respuesta a @{user}</div>
        <div style={{ fontSize: 40, fontWeight: 800, color: '#111', lineHeight: 1.15 }}>
          <Rich text={text} />
        </div>
      </div>
    </div>
  );
};

/** Baja el segmento para dejar sitio a la pegatina de respuesta */
const Below: React.FC<{ on: boolean; children: React.ReactNode }> = ({ on, children }) =>
  on ? <AbsoluteFill style={{ top: 110 }}>{children}</AbsoluteFill> : <>{children}</>;

/** Etiqueta «Parte N» de una serie */
const ParteBadge: React.FC<{ n: number }> = ({ n }) => (
  <div
    style={{
      position: 'absolute',
      top: 64,
      right: 60,
      fontFamily: FONT_BODY,
      fontWeight: 900,
      fontSize: 40,
      background: C.gold,
      color: '#111',
      padding: '8px 24px',
      borderRadius: 14,
      boxShadow: '0 6px 0 #000',
      letterSpacing: 1,
      textTransform: 'uppercase',
    }}
  >
    Parte {n}
  </div>
);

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
    case 'ruleta':
      return <Ruleta s={seg} />;
    case 'versus':
      return <Versus s={seg} />;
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
  const reply = props.replyTo ? <ReplySticker user={props.replyTo.user} text={props.replyTo.text} /> : null;
  return (
    <AbsoluteFill>
      <Background />
      {tl.segs.map(({ seg, from, dur }, i) => (
        <Sequence key={i} from={from} durationInFrames={dur}>
          {seg.type === 'escena' ? (
            <SegView seg={seg} dur={dur} />
          ) : (
            <SceneFade dur={dur} fadeIn={0} fadeOut={seg.type === 'giro' ? 3 : 2}>
              <Below on={i === 0 && !!reply}>
                <SegView seg={seg} dur={dur} />
              </Below>
            </SceneFade>
          )}
          {i === 0 && reply}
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
            <Below on={!!reply}>
              <SegView seg={first.seg} dur={first.dur} />
            </Below>
            {reply}
          </Freeze>
        </LoopIn>
      </Sequence>
      {props.parte ? <ParteBadge n={props.parte} /> : null}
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
