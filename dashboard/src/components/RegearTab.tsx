/**
 * Pestaña "Regear": ajustes (canal, rol que gestiona, plazo y si hay que estar anotado) y las
 * solicitudes con su estado. Los jugadores piden el regear en Discord (botón 🩹 del ping o
 * /regear); los oficiales lo aprueban, rechazan y marcan como entregado aquí o en el canal.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { fmtDate } from '../types';
import type { GuildData, RegearData, RegearSettings, RegearStatus } from '../types';
import { useToast } from './Toast';

type Run = (fn: () => Promise<RegearData>, okText?: string) => Promise<boolean>;

const STATUS: Record<RegearStatus, { label: string; cls: string }> = {
  pending: { label: 'Pendiente', cls: 'badge premium' },
  approved: { label: 'Aprobado', cls: 'badge' },
  delivered: { label: 'Entregado', cls: 'badge ok' },
  rejected: { label: 'Rechazado', cls: 'badge danger' },
};

/** Fama abreviada: 111,3 K. */
const short = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace('.', ',')} K` : String(n);

/** Carga los regears del servidor y muestra sus secciones. */
export function RegearTab({ data }: { data: GuildData }) {
  const guildId = data.guild.id;
  const [rg, setRg] = useState<RegearData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.regear(guildId).then(setRg, (e: Error) => setError(e.message));
  }, [guildId]);

  const run: Run = useCallback(
    async (fn, okText = 'Guardado') => {
      try {
        setRg(await fn());
        toast(okText);
        return true;
      } catch (e) {
        toast((e as Error).message, true);
        return false;
      }
    },
    [toast]
  );

  if (error) return <div className="card empty"><p>{error}</p></div>;
  if (!rg) return <p className="muted">Cargando regears…</p>;

  return (
    <div className="stack">
      <SettingsCard rg={rg} data={data} run={run} />
      {rg.settings.enabled && <RequestsCard rg={rg} guildId={guildId} run={run} />}
    </div>
  );
}

function SettingsCard({ rg, data, run }: { rg: RegearData; data: GuildData; run: Run }) {
  const [s, setS] = useState<RegearSettings>(rg.settings);
  useEffect(() => setS(rg.settings), [rg.settings]);
  const dirty = JSON.stringify(s) !== JSON.stringify(rg.settings);

  return (
    <div className="card stack">
      <div className="card-head">
        <h2 style={{ margin: 0 }}>Regear</h2>
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
          Activado
        </label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Los jugadores con el personaje vinculado piden el regear con el botón <strong>🩹 Regear</strong> del ping o con <code>/regear</code>. El bot busca la
        muerte en el killboard, la liga a la salida y la compara con la build del rol y sus swaps. Avisa si el equipo perdido no era el de la build o estaba
        por debajo del tier que pedía el ping. La API de Albion no dice en qué mapa fue la muerte; solo la hora.
      </p>
      {rg.issues.length > 0 && (
        <div className="notice">
          {rg.issues.map((i) => (
            <div key={i}>⚠️ {i}</div>
          ))}
        </div>
      )}
      {s.enabled && (
        <>
          <div className="grid-2">
            <label className="field">
              Canal de regear
              <select value={s.channelId ?? ''} onChange={(e) => setS({ ...s, channelId: e.target.value || null })}>
                <option value="">Ninguno (solo el panel)</option>
                {data.discord.channels.map((c) => (
                  <option key={c.id} value={c.id}>#{c.name}{c.botCanSend ? '' : ' (el bot no puede escribir)'}</option>
                ))}
              </select>
              <span className="muted small">Llegan las solicitudes con el equipo perdido y los botones para los oficiales.</span>
            </label>
            <label className="field">
              Rol que gestiona el regear
              <select value={s.managerRoleId ?? ''} onChange={(e) => setS({ ...s, managerRoleId: e.target.value || null })}>
                <option value="">El de oficiales de Albion</option>
                {data.discord.roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <span className="muted small">Quien tenga Gestionar servidor también puede.</span>
            </label>
            <label className="field">
              Plazo para pedirlo (horas)
              <input type="number" min={1} max={168} value={s.windowHours} onChange={(e) => setS({ ...s, windowHours: Math.min(168, Math.max(1, Math.trunc(Number(e.target.value) || 1))) })} />
              <span className="muted small">Desde la muerte. La API solo guarda las 10 últimas muertes de cada jugador.</span>
            </label>
          </div>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.requireRoster} onChange={(e) => setS({ ...s, requireRoster: e.target.checked })} />
            Solo quien estaba anotado en la salida (en un rol o en la banca)
          </label>
        </>
      )}
      <div className="row">
        <span className="spacer" />
        <button className="btn-primary" disabled={!dirty} onClick={() => void run(() => api.saveRegearSettings(data.guild.id, s))}>
          Guardar
        </button>
      </div>
    </div>
  );
}

function RequestsCard({ rg, guildId, run }: { rg: RegearData; guildId: string; run: Run }) {
  const [filter, setFilter] = useState<RegearStatus | 'open' | 'all'>('open');
  const list = useMemo(
    () => rg.requests.filter((r) => (filter === 'all' ? true : filter === 'open' ? r.status === 'pending' || r.status === 'approved' : r.status === filter)),
    [rg.requests, filter]
  );
  const count = (st: RegearStatus) => rg.requests.filter((r) => r.status === st).length;

  const reject = (id: string) => {
    const reason = prompt('Motivo del rechazo (opcional, lo verá el jugador):');
    if (reason === null) return;
    void run(() => api.setRegearStatus(guildId, id, 'rejected', reason.trim() || undefined), 'Rechazado');
  };

  return (
    <div className="card stack">
      <div className="card-head">
        <h2 style={{ margin: 0 }}>Solicitudes</h2>
        <span className="spacer" />
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} style={{ maxWidth: 220 }}>
          <option value="open">Por resolver ({count('pending') + count('approved')})</option>
          <option value="pending">Pendientes ({count('pending')})</option>
          <option value="approved">Aprobadas sin entregar ({count('approved')})</option>
          <option value="delivered">Entregadas ({count('delivered')})</option>
          <option value="rejected">Rechazadas ({count('rejected')})</option>
          <option value="all">Todas</option>
        </select>
        {rg.pro ? (
          <a className="btn btn-sm" href={api.regearCsvUrl(guildId)} download>Exportar CSV</a>
        ) : (
          <span className="muted small">CSV: 💎 Premium</span>
        )}
      </div>
      {rg.historyDays && <p className="muted small" style={{ margin: 0 }}>Historial de los últimos {rg.historyDays} días. Con 💎 Premium, completo.</p>}
      {list.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>No hay solicitudes aquí.</p>
      ) : (
        <div className="list">
          {list.map((r) => (
            <div key={r.id} className="list-item" style={{ alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 220, display: 'grid', gap: 4 }}>
                <div className="row" style={{ gap: 8 }}>
                  <strong>{r.userName}</strong>
                  <span className="muted small">({r.playerName})</span>
                  <span className={STATUS[r.status].cls}>{STATUS[r.status].label}</span>
                </div>
                <div className="muted small">
                  Murió el {fmtDate(r.diedAt, true)} ante {r.killerName}
                  {r.killerGuild ? ` (${r.killerGuild})` : ''} · IP {r.ip} · {short(r.fame)} de fama ·{' '}
                  <a href={`https://albiononline.com/killboard/kill/${r.eventId}`} target="_blank" rel="noopener noreferrer">killboard</a>
                  {r.messageUrl && (
                    <>
                      {' · '}
                      <a href={r.messageUrl} target="_blank" rel="noopener noreferrer">mensaje</a>
                    </>
                  )}
                </div>
                <div className="small">
                  {r.ping ? (
                    <>⚔️ {r.ping.title} ({r.ping.contentName}){r.ping.roleName ? ` · ${r.ping.roleName}` : ''}</>
                  ) : (
                    <span className="muted">Sin salida asociada</span>
                  )}
                </div>
                <div className="row" style={{ gap: 4 }}>
                  {r.items.map((it) => (
                    <img
                      key={it.slot}
                      src={`https://render.albiononline.com/v1/item/${encodeURIComponent(it.type)}.png?size=64&quality=${it.quality}`}
                      alt={it.name}
                      title={it.name}
                      width={44}
                      height={44}
                      loading="lazy"
                      style={{ borderRadius: 6, outline: it.warn ? '2px solid var(--danger)' : undefined }}
                    />
                  ))}
                </div>
                {r.warnings.length > 0 && (
                  <div className="small" style={{ color: 'var(--danger)' }}>
                    {r.warnings.map((w) => (
                      <div key={w}>⚠️ {w}</div>
                    ))}
                  </div>
                )}
                {(r.decidedByName || r.deliveredByName || r.reason) && (
                  <div className="muted small">
                    {r.decidedByName && `${r.status === 'rejected' ? 'Rechazado' : 'Aprobado'} por ${r.decidedByName} el ${fmtDate(r.decidedAt, true)}`}
                    {r.reason && ` · Motivo: ${r.reason}`}
                    {r.deliveredByName && ` · Entregado por ${r.deliveredByName} el ${fmtDate(r.deliveredAt, true)}`}
                  </div>
                )}
              </div>
              <div className="row" style={{ gap: 6 }}>
                {r.status === 'pending' && (
                  <button className="btn-sm btn-primary" onClick={() => void run(() => api.setRegearStatus(guildId, r.id, 'approved'), 'Aprobado')}>Aprobar</button>
                )}
                {r.status === 'rejected' && (
                  <button className="btn-sm" onClick={() => void run(() => api.setRegearStatus(guildId, r.id, 'approved'), 'Aprobado')}>Aprobar</button>
                )}
                {r.status === 'approved' && (
                  <button className="btn-sm btn-primary" onClick={() => void run(() => api.setRegearStatus(guildId, r.id, 'delivered'), 'Marcado como entregado')}>
                    Entregado
                  </button>
                )}
                {(r.status === 'pending' || r.status === 'approved') && (
                  <button className="btn-sm btn-danger" onClick={() => reject(r.id)}>Rechazar</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
