/**
 * Pestaña "Pings activos": resumen arriba y una tarjeta por ping con la cuenta atrás, los datos de
 * la salida, el llenado de la party y los roles, agrupados en "En ruta" y "Próximas salidas".
 * La cuenta atrás se recalcula cada 30 s sin recargar los datos.
 */
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { GuildData } from '../types';
import type { Save } from './GuildPanel';
import { locale, t } from '../i18n';

type Ping = GuildData['pings'][number];

// "25 min", "1 h 05 min".
function duration(min: number) {
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

/** Texto y tono de la cuenta atrás de un ping. */
function countdown(p: Ping, now: number): { text: string; tone: 'soon' | 'later' | 'live' | 'late' } {
  const diff = Math.round((p.startTimeUnix * 1000 - now) / 60000);
  if (p.status === 'IN_PROGRESS') return { text: diff <= 0 ? t('En ruta · {d}', { d: duration(-diff) }) : t('En ruta'), tone: 'live' };
  if (diff <= 0) return { text: diff === 0 ? t('Sale ahora') : t('Debía salir hace {d}', { d: duration(-diff) }), tone: 'late' };
  return { text: t('Sale en {d}', { d: duration(diff) }), tone: diff <= 30 ? 'soon' : 'later' };
}

const clock = (unix: number) => new Date(unix * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

/** Pings abiertos o en ruta del servidor. */
export function PingsTab({ data, save }: { data: GuildData; save: Save }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const channelName = (id: string) => data.discord.channels.find((c) => c.id === id)?.name ?? 'canal';
  const close = (p: Ping, status: 'CLOSED' | 'CANCELLED') => {
    const ask =
      status === 'CLOSED'
        ? t('¿Seguro que quieres cerrar con GG «{title}»? Se borrarán su voz y su hilo.', { title: p.title })
        : t('¿Seguro que quieres cancelar «{title}»? Se borrarán su voz y su hilo.', { title: p.title });
    if (!window.confirm(ask)) return;
    void save(() => api.closePing(data.guild.id, p.id, status), status === 'CLOSED' ? t('Ping cerrado') : t('Ping cancelado'));
  };

  const live = data.pings.filter((p) => p.status === 'IN_PROGRESS').sort((a, b) => a.startTimeUnix - b.startTimeUnix);
  const upcoming = data.pings.filter((p) => p.status === 'OPEN').sort((a, b) => a.startTimeUnix - b.startTimeUnix);
  const players = data.pings.reduce((n, p) => n + p.joined, 0);
  const limit = data.plan.limits.maxActivePings;

  return (
    <div className="stack">
      <div className="kpis">
        <Stat value={upcoming.length} label={t('Abiertos')} hint={t('esperando la salida')} />
        <Stat value={live.length} label={t('En ruta')} hint={t('ya salieron')} tone="live" />
        <Stat value={players} label={t('Jugadores')} hint={t('anotados en total')} />
        <Stat value={`${data.pings.length}/${limit}`} label={t('Límite del plan')} hint={t('pings a la vez')} tone={data.pings.length >= limit ? 'warn' : undefined} />
      </div>

      {data.pings.length === 0 ? (
        <div className="card pg-empty">
          <div className="pg-empty-icon">📭</div>
          <strong>{t('No hay pings activos')}</strong>
          <p className="muted" style={{ margin: 0 }}>
            <span dangerouslySetInnerHTML={{ __html: t('Tira uno en Discord con <code>/ping</code> y aparecerá aquí al momento.') }} />
          </p>
        </div>
      ) : (
        <>
          {live.length > 0 && <Group title={t('⚔️ En ruta')} pings={live} now={now} channelName={channelName} close={close} />}
          {upcoming.length > 0 && <Group title={t('🕒 Próximas salidas')} pings={upcoming} now={now} channelName={channelName} close={close} />}
        </>
      )}
    </div>
  );
}

function Stat({ value, label, hint, tone }: { value: number | string; label: string; hint: string; tone?: 'live' | 'warn' }) {
  return (
    <div className={`kpi${tone ? ` kpi-${tone}` : ''}`}>
      <div className="kpi-value">{value}</div>
      <div className="kpi-label">{label}</div>
      <div className="muted small">{hint}</div>
    </div>
  );
}

function Group({
  title,
  pings,
  now,
  channelName,
  close,
}: {
  title: string;
  pings: Ping[];
  now: number;
  channelName: (id: string) => string;
  close: (p: Ping, status: 'CLOSED' | 'CANCELLED') => void;
}) {
  return (
    <section className="stack" style={{ gap: 12 }}>
      <h2 className="pg-group-title">
        {title} <span className="pg-count">{pings.length}</span>
      </h2>
      {pings.map((p) => (
        <PingCard key={p.id} p={p} now={now} channel={channelName(p.channelId)} close={close} />
      ))}
    </section>
  );
}

function PingCard({ p, now, channel, close }: { p: Ping; now: number; channel: string; close: (p: Ping, status: 'CLOSED' | 'CANCELLED') => void }) {
  const [showRoster, setShowRoster] = useState(false);
  const cd = countdown(p, now);
  const pct = p.max ? Math.min(100, Math.round((p.joined / p.max) * 100)) : 0;
  const full = p.max > 0 && p.joined >= p.max;
  const chips = [
    p.zone && { icon: '📍', text: p.zone },
    p.gearTier && { icon: '⚙️', text: p.gearTier },
    p.mount && { icon: '🐎', text: p.mount },
    { icon: '#', text: channel },
    p.hasVoice && { icon: '🔊', text: t('Voz creada') },
  ].filter(Boolean) as Array<{ icon: string; text: string }>;

  return (
    <article className={`card pg-card pg-${cd.tone}`}>
      <header className="pg-head">
        <div className="pg-emoji">{p.contentEmoji}</div>
        <div className="pg-title">
          <h3>{p.title}</h3>
          <div className="pg-caller">
            {p.callerAvatar ? <img src={p.callerAvatar} alt="" /> : <span className="pg-avatar-fallback">👑</span>}
            <span>
              {t('Caller')} <strong>{p.callerName}</strong> · {p.contentName}
            </span>
          </div>
        </div>
        <div className="pg-countdown">
          <div className="pg-countdown-text">{cd.text}</div>
          <div className="muted small">{t('Salida {time}', { time: clock(p.startTimeUnix) })}</div>
        </div>
      </header>

      <div className="pg-chips">
        {chips.map((c) => (
          <span key={c.icon + c.text} className="pg-chip">
            <span aria-hidden="true">{c.icon}</span> {c.text}
          </span>
        ))}
      </div>

      <div className="pg-fill">
        <div className="pg-fill-row">
          <strong>
            {t('{n} anotados', { n: p.max ? `${p.joined}/${p.max}` : p.joined })}
          </strong>
          <span className="muted small">
            {full ? t('✅ Party completa') : p.max ? t('Faltan {n}', { n: p.max - p.joined }) : t('Sin límite')}
            {p.bench.length > 0 && t(' · {n} en banca', { n: p.bench.length })}
            {p.absent > 0 && t(' · {n} no van', { n: p.absent })}
          </span>
        </div>
        {p.max > 0 && (
          <div className="pg-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className={`pg-bar-fill${full ? ' full' : ''}`} style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>

      <div className="pg-roles">
        {p.roles.map((r) => {
          const roleFull = r.max > 0 && r.players.length >= r.max;
          return (
            <div key={r.id} className={`pg-role${roleFull ? ' full' : r.players.length ? ' some' : ''}`} title={r.players.join(', ') || t('Nadie todavía')}>
              <span className="pg-role-emoji">{r.emoji}</span>
              <span className="pg-role-name">{r.label}</span>
              <span className="pg-role-count">
                {r.players.length}
                {r.max ? `/${r.max}` : ''}
              </span>
            </div>
          );
        })}
      </div>

      {showRoster && (
        <div className="pg-roster">
          {p.roles
            .filter((r) => r.players.length)
            .map((r) => (
              <div key={r.id}>
                <span className="muted small">
                  {r.emoji} {r.label}
                </span>
                <div>{r.players.join(', ')}</div>
              </div>
            ))}
          {p.bench.length > 0 && (
            <div>
              <span className="muted small">{t('🪑 Banca')}</span>
              <div>{p.bench.join(', ')}</div>
            </div>
          )}
          {p.joined === 0 && p.bench.length === 0 && <span className="muted">{t('Nadie se ha anotado todavía.')}</span>}
        </div>
      )}

      <footer className="pg-actions">
        <button className="btn-sm btn-ghost" onClick={() => setShowRoster(!showRoster)}>
          {showRoster ? t('Ocultar jugadores') : t('👥 Ver jugadores')}
        </button>
        <span className="spacer" />
        <a className="btn btn-sm btn-primary" href={p.url} target="_blank" rel="noopener">
          {t('Abrir en Discord')}
        </a>
        {p.threadUrl && (
          <a className="btn btn-sm" href={p.threadUrl} target="_blank" rel="noopener">
            {t('🧵 Hilo')}
          </a>
        )}
        <button className="btn-sm" onClick={() => close(p, 'CLOSED')} title={t('Terminar la salida y repartir puntos')}>
          🏁 GG
        </button>
        <button className="btn-sm btn-ghost pg-cancel" onClick={() => close(p, 'CANCELLED')}>
          {t('Cancelar')}
        </button>
      </footer>
    </article>
  );
}
