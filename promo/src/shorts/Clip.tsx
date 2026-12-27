import React from 'react';
import { AbsoluteFill, Audio, CalculateMetadataFunction, Easing, Freeze, Img, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, FONT_BODY } from '../theme';
import { Countdown } from './Reto';
import { ProgressBar, TikTokText } from './Short';
import { ClipProps, clipTimeline } from './clipTimeline';

const Footage: React.FC<{ p: ClipProps; muted?: boolean }> = ({ p, muted }) => (
  <OffthreadVideo
    src={staticFile(p.clip)}
    trimBefore={Math.round(p.desde * 30)}
    volume={p.voz ? 0.25 : 0.9}
    muted={muted}
    style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${p.foco * 100}% 50%` }}
  />
);

const Placeholder: React.FC = () => (
  <AbsoluteFill style={{ background: C.surface, alignItems: 'center', justifyContent: 'center', color: C.muted, fontFamily: FONT_BODY, fontSize: 48 }}>Aquí va tu clip</AbsoluteFill>
);

const Reveal: React.FC<{ p: ClipProps }> = ({ p }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const count = interpolate(frame, [0, 22], [0, p.valor], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const hit = spring({ frame: frame - 22, fps, config: { damping: 9, stiffness: 260 } });
  const card = spring({ frame: frame - 28, fps, config: { damping: 14, stiffness: 170 } });
  const ask = spring({ frame: frame - 50, fps, config: { damping: 14, stiffness: 200 } });
  const flash = interpolate(frame, [0, 2, 10], [0.8, 0.4, 0], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: 'rgba(5,7,12,0.66)' }} />
      <AbsoluteFill style={{ padding: '170px 60px 400px', alignItems: 'center', justifyContent: 'center', gap: 54 }}>
        <div style={{ transform: `scale(${frame < 22 ? 0.92 : 1.12 - 0.12 * hit})` }}>
          <TikTokText text={`*${Math.round(count).toLocaleString('es-CO')}*`} size={p.valor >= 1e7 ? 150 : 168} />
          <TikTokText text="de plata, al suelo" size={64} />
        </div>
        {p.tarjeta && (
          <Img src={staticFile(p.tarjeta)} style={{ width: 960, maxHeight: 700, objectFit: 'contain', transform: `translateY(${(1 - card) * 160}px) rotate(${(1 - card) * 4}deg)`, opacity: card }} />
        )}
        <div style={{ opacity: ask, transform: `translateY(${(1 - ask) * 40}px)`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 26 }}>
          <TikTokText text={p.ask} size={78} />
          <div style={{ fontFamily: FONT_BODY, fontWeight: 700, fontSize: 36, color: 'white', background: 'rgba(0,0,0,0.6)', padding: '12px 26px', borderRadius: 12 }}>
            Cifra de MassUp, el bot de Discord · massup.shop
          </div>
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: 'white', opacity: flash }} />
    </AbsoluteFill>
  );
};

/** Corto «clip» (vertical): grabación real → apuesta en comentarios → cifra del killboard. */
export const Clip: React.FC<ClipProps> = (p) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const tl = clipTimeline(p);
  const zoom = interpolate(frame, [0, tl.reveal], [1, 1.08], { extrapolateRight: 'clamp' });
  const over = frame >= tl.reveal;
  const footage = p.clip ? <Footage p={p} muted={over} /> : <Placeholder />;
  return (
    <AbsoluteFill style={{ background: '#000' }}>
      <AbsoluteFill style={{ transform: `scale(${zoom})` }}>
        {/* Al revelar, se queda el último fotograma del clip. Freeze va fuera de un Sequence: dentro, el
            fotograma congelado se contaría desde el inicio del Sequence y saldría otro momento. */}
        {over ? (
          <Freeze frame={tl.reveal - 1}>
            <AbsoluteFill style={{ filter: 'blur(6px)' }}>{footage}</AbsoluteFill>
          </Freeze>
        ) : (
          footage
        )}
      </AbsoluteFill>
      <Sequence durationInFrames={tl.reveal}>
        {/* Sombras arriba y abajo para leer el texto sobre cualquier grabación */}
        <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0.6), transparent 30%, transparent 55%, rgba(0,0,0,0.55))' }} />
        <div style={{ position: 'absolute', top: 170, left: 60, right: 60 }}>
          <TikTokText text={p.title} size={p.title.length > 34 ? 96 : 112} />
        </div>
        <div style={{ position: 'absolute', left: 50, right: 50, bottom: 640, display: 'flex', justifyContent: 'center', gap: 20, flexWrap: 'wrap' }}>
          {p.options.map((o, i) => {
            const s = spring({ frame: frame - 14 - i * 7, fps, config: { damping: 12, stiffness: 240 } });
            return (
              <div key={o} style={{ transform: `scale(${s})`, background: 'rgba(10,12,18,0.88)', border: `4px solid ${C.gold}`, borderRadius: 22, padding: '18px 26px', fontFamily: FONT_BODY, fontWeight: 900, fontSize: 56, color: 'white', whiteSpace: 'nowrap' }}>
                {o}
              </div>
            );
          })}
        </div>
        <Sequence from={tl.countdown} layout="none">
          <div style={{ position: 'absolute', bottom: 400, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
            <Countdown secs={tl.secs} />
          </div>
        </Sequence>
      </Sequence>
      <Sequence from={tl.reveal}>
        <Reveal p={p} />
      </Sequence>
      {p.sfx && <Audio src={staticFile(p.sfx)} volume={p.voz ? 0.35 : 0.6} />}
      {p.voz && <Audio src={staticFile(p.voz)} />}
      <ProgressBar />
    </AbsoluteFill>
  );
};

export const calculateClipMetadata: CalculateMetadataFunction<ClipProps> = ({ props }) => ({ durationInFrames: clipTimeline(props).total });

// Sin tarjeta: Remotion mezcla estos valores con los del video, y la de ejemplo saldría en uno real.
export const CLIP_DEFAULT: ClipProps = {
  clip: '',
  desde: 0,
  dur: 7,
  foco: 0.5,
  title: '¿Cuánto *perdió* este tipo?',
  options: ['A) 800 K', 'B) 5 M', 'C) 15 M'],
  valor: 4_870_000,
  ask: '¿Le das *regear*?',
};
