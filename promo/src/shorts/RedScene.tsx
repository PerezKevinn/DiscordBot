/**
 * /red: red de gremios MassUp. Un anuncio publicado en un servidor llega al canal de la red de los
 * demás servidores con el bot. Reproduce buildPostEmbed y la respuesta de «Me interesa» de
 * src/handlers/networkHandler.ts con datos de ejemplo.
 */
import React from 'react';
import { useCurrentFrame } from 'remotion';
import { C, FONT_BODY } from '../theme';
import { Caption, Cursor, DButton, Emoji, Gold, Stage } from '../common';
import { Card, Embed, Small } from '../discord';
import { SlideIn, useIn } from '../videos/AlbionScenes';

const CLICK = 104;
const line = { fontSize: 25, lineHeight: 1.5 } as const;

const Field: React.FC<{ name: string; value: string }> = ({ name, value }) => (
  <div style={{ fontSize: 23, lineHeight: 1.4 }}>
    <div style={{ fontWeight: 700, color: '#f2f3f5' }}>{name}</div>
    <div>{value}</div>
  </div>
);

export const Red: React.FC = () => {
  const frame = useCurrentFrame();
  const done = useIn(CLICK + 8, 14);
  return (
    <Stage
      caption={
        <Caption
          step="Red de gremios"
          title={
            <>
              Mercenarios de <Gold>otros gremios</Gold>
            </>
          }
          sub="Tu anuncio con /red llega a todos los servidores con MassUp. Quien pulsa «Me interesa» te avisa por privado."
        />
      }
    >
      <div style={{ position: 'relative', width: 920, fontFamily: FONT_BODY }}>
        <div style={{ fontSize: 28, fontWeight: 700, color: '#f2f3f5', marginBottom: 14 }}>
          <span style={{ color: '#80848e' }}>#</span> red-de-gremios <span style={{ fontSize: 22, fontWeight: 500, color: '#949ba4' }}>· otro servidor</span>
        </div>
        <SlideIn at={4}>
          <Card time="hoy a las 19:40">
            <Embed style={{ borderLeftColor: '#e63946' }} author="IRON WOLVES" title={<>🗡️ Busca mercenarios</>}>
              <div style={line}>
                Castillo el sábado y nos faltan healers y un tanque 🏰
                <br />
                Llevad build de ZvZ y voz en Discord.
              </div>
              <Small>Caduca en 23 horas</Small>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px 20px', marginTop: 14 }}>
                <Field name="🌍 Servidor" value="América" />
                <Field name="🕒 Cuándo" value="sábado 22:00 UTC" />
                <Field name="⚔️ IP mínima" value="1300" />
                <Field name="👥 Plazas" value="6" />
                <Field name="💰 Pago" value="3 M por cabeza" />
              </div>
              <Small>Red de gremios MassUp · R-4821</Small>
            </Embed>
            <div style={{ display: 'flex', gap: 12, marginTop: 14 }}>
              <DButton label={<><Emoji>📨</Emoji> Me interesa</>} color={C.dGreen} pressed={frame >= CLICK && frame < CLICK + 8} />
              <DButton label={<><Emoji>🚩</Emoji> Reportar</>} />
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
                ✅ Le avisé a <b>kaelthorn</b> por privado de que te interesa. Te escribirá, o escríbele tú.
                <Small>Solo tú puedes ver esto</Small>
              </div>
            )}
          </Card>
        </SlideIn>
        <Cursor
          path={[
            { f: 0, x: 760, y: 900 },
            { f: 50, x: 600, y: 420 },
            { f: CLICK - 10, x: 120, y: 530 },
            { f: CLICK + 40, x: 520, y: 820 },
          ]}
          clicks={[CLICK]}
        />
      </div>
    </Stage>
  );
};
