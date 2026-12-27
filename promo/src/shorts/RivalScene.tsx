/**
 * /rival: informe de inteligencia de un gremio de Albion. Reproduce el embed de
 * src/handlers/rivalHandler.ts (buildRivalEmbed) con datos de ejemplo.
 */
import React from 'react';
import { useCurrentFrame } from 'remotion';
import { Caption, Gold, Stage } from '../common';
import { Card, Embed, Reveal, Small } from '../discord';
import { FONT_BODY } from '../theme';
import { CommandBar, SlideIn } from '../videos/AlbionScenes';

const BARS = ' ▁▂▃▄▅▆▇█';
/** Kills por hora (UTC) de ejemplo: salen sobre todo de 23:00 a 02:00 */
const HOURS = [9, 7, 3, 1, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 1, 2, 3, 3, 4, 5, 6, 7, 9, 12];
const chart = (() => {
  const max = Math.max(...HOURS);
  return HOURS.map((n) => (n ? BARS[Math.max(1, Math.round((n / max) * 8))] : '·')).join('');
})();

const POST = 34;
const line = { fontSize: 25, lineHeight: 1.5 } as const;
const fieldName = { fontWeight: 700, color: '#f2f3f5', fontSize: 25, marginTop: 14 } as const;
const mono: React.CSSProperties = {
  fontFamily: 'ui-monospace, Consolas, monospace',
  background: '#1e1f22',
  borderRadius: 6,
  padding: '8px 12px',
  marginTop: 6,
  fontSize: 28,
  lineHeight: 1.15,
  whiteSpace: 'pre',
};

export const Rival: React.FC = () => {
  const frame = useCurrentFrame();
  const h2hGlow = frame >= 140 ? 0.5 + 0.5 * Math.sin((frame - 140) / 6) : 0;
  return (
    <Stage
      caption={
        <Caption
          step="Inteligencia"
          title={
            <>
              Espía al <Gold>gremio rival</Gold>
            </>
          }
          sub="Cuándo salen, qué armas usan, quién es peligroso y cómo os va contra ellos."
        />
      }
    >
      <div style={{ width: 920, fontFamily: FONT_BODY }}>
        <CommandBar text="/rival gremio: Dark Order" from={2} to={26} />
        <SlideIn at={POST}>
          <Card time="hoy a las 22:10">
            <Embed author="TU GREMIO [TAG] • Inteligencia" title={<>🛡️ [DRK] Dark Order</>} style={{ borderLeftColor: frame >= 140 ? '#23a55a' : undefined }}>
              <div style={line}>
                👥 <b>48</b> miembros · América
                <br />
                ⚔️ IP media <b>1310</b> · grupo típico <b>7</b> · fama <b>38,4 M</b>
              </div>
              <Reveal at={POST + 22}>
                <div style={fieldName}>🕒 Cuándo salen (hora del juego, UTC)</div>
                <div style={line}>
                  Más activos de <b>23:00 a 02:00</b> UTC
                </div>
                <div style={mono}>
                  {chart}
                  {'\n'}
                  <span style={{ color: '#949ba4' }}>{'00    06    12    18   23'}</span>
                </div>
              </Reveal>
              <Reveal at={POST + 52}>
                <div style={fieldName}>🎯 Estilo</div>
                <div style={line}>
                  👥 Sobre todo grupos medianos · 6-20: <b>64 %</b>
                </div>
              </Reveal>
              <Reveal at={POST + 74}>
                <div style={{ display: 'flex', gap: 40 }}>
                  <div>
                    <div style={fieldName}>🗡️ Armas más usadas</div>
                    <div style={line}>
                      1. <b>Llamacarroña</b> · 31×
                      <br />
                      2. <b>Guadaña infernal</b> · 24×
                    </div>
                  </div>
                  <div>
                    <div style={fieldName}>☠️ Más peligrosos</div>
                    <div style={line}>
                      1. <b>Zyrex</b> · 42 kills
                      <br />
                      2. <b>Morvan</b> · 35 kills
                    </div>
                  </div>
                </div>
              </Reveal>
              <Reveal at={POST + 100}>
                <div
                  style={{
                    marginTop: 14,
                    padding: '10px 14px',
                    borderRadius: 10,
                    border: `3px solid rgba(35,165,90,${0.4 + 0.6 * h2hGlow})`,
                    boxShadow: `0 0 ${24 * h2hGlow}px rgba(35,165,90,0.5)`,
                  }}
                >
                  <div style={{ ...fieldName, marginTop: 0 }}>⚖️ Contra nosotros (35 días)</div>
                  <div style={line}>
                    ⚔️ Les matamos <b>27</b> · nos mataron <b>14</b> · K/D <b>1,93</b>
                    <br />
                    🚨 Nos caza: <b>Zyrex</b> (6)
                  </div>
                </div>
              </Reveal>
              <Small>Datos de la API pública de Albion</Small>
            </Embed>
          </Card>
        </SlideIn>
      </div>
    </Stage>
  );
};
