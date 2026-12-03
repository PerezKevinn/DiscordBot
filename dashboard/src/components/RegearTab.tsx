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

  const settings = <SettingsCard rg={rg} data={data} run={run} />;
  if (!rg.settings.enabled) return <div className="stack"><div className="card">{settings}</div></div>;

  const count = (st: RegearStatus) => rg.requests.filter((r) => r.status === st).length;
  return (
    <div className="stack">
      <div className="kpis">
        <Kpi value={count('pending')} label="Por revisar" hint="esperan aprobación" tone={count('pending') ? 'gold' : undefined} />
        <Kpi value={count('approved')} label="Por entregar" hint="aprobadas sin entregar" tone={count('approved') ? 'accent' : undefined} />
        <Kpi value={count('delivered')} label="Entregadas" hint={rg.historyDays ? `últimos ${rg.historyDays} días` : 'todo el historial'} />
        <Kpi value={count('rejected')} label="Rechazadas" hint={rg.historyDays ? `últimos ${rg.historyDays} días` : 'todo el historial'} />
      </div>
      {rg.issues.length > 0 && (
        <div className="notice">
          {rg.issues.map((i) => (
            <div key={i}>⚠️ {i}</div>
          ))}
        </div>
      )}
      <RequestsCard rg={rg} guildId={guildId} run={run} />
      <details className="card pt-settings">
        <summary>
          <strong>⚙️ Ajustes del regear</strong>
          <span className="muted small"> · plazo {rg.settings.windowHours} h{rg.settings.requireRoster ? ' · solo anotados' : ''}</span>
        </summary>
        <div style={{ marginTop: 16 }}>{settings}</div>
      </details>
    </div>
  );
}

function Kpi({ value, label, hint, tone }: { value: number | string; label: string; hint: string; tone?: 'gold' | 'accent' }) {
  return (
    <div className={`kpi${tone ? ` kpi-${tone}` : ''}`}>
      <div className="kpi-value">{value}</div>
      <div className="kpi-label">{label}</div>
      <div className="muted small">{hint}</div>
    </div>
  );
}

/** "hace 25 min", "hace 3 h", "hace 2 días". */
function ago(ms: number): string {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

function SettingsCard({ rg, data, run }: { rg: RegearData; data: GuildData; run: Run }) {
  const [s, setS] = useState<RegearSettings>(rg.settings);
  useEffect(() => setS(rg.settings), [rg.settings]);
  const dirty = JSON.stringify(s) !== JSON.stringify(rg.settings);

  return (
    <div className="stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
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
      {!rg.settings.enabled && rg.issues.length > 0 && (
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

type Request = RegearData['requests'][number];
type Filter = 'pending' | 'approved' | 'delivered' | 'rejected' | 'all';

const TABS: Array<{ id: Filter; label: string }> = [
  { id: 'pending', label: 'Por revisar' },
  { id: 'approved', label: 'Por entregar' },
  { id: 'delivered', label: 'Entregadas' },
  { id: 'rejected', label: 'Rechazadas' },
  { id: 'all', label: 'Todas' },
];

function RequestsCard({ rg, guildId, run }: { rg: RegearData; guildId: string; run: Run }) {
  const count = (f: Filter) => (f === 'all' ? rg.requests.length : rg.requests.filter((r) => r.status === f).length);
  const [filter, setFilter] = useState<Filter>(() => (count('pending') ? 'pending' : count('approved') ? 'approved' : 'all'));
  const list = useMemo(
    () => rg.requests.filter((r) => filter === 'all' || r.status === filter).sort((a, b) => b.createdAt - a.createdAt),
    [rg.requests, filter]
  );

  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>Solicitudes</h2>
        {rg.pro ? (
          <a className="btn btn-sm" style={{ marginLeft: 'auto' }} href={api.regearCsvUrl(guildId)} download>Exportar CSV</a>
        ) : (
          <button className="btn-sm" style={{ marginLeft: 'auto' }} disabled title="Premium">Exportar CSV 💎</button>
        )}
      </div>
      <div className="segmented rg-tabs" role="tablist" aria-label="Estado de las solicitudes">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={filter === t.id} className={filter === t.id ? 'active' : ''} onClick={() => setFilter(t.id)}>
            {t.label}
            {count(t.id) > 0 && <span className={`lt-count${t.id === 'pending' || t.id === 'approved' ? '' : ' muted-count'}`}>{count(t.id)}</span>}
          </button>
        ))}
      </div>
      {rg.historyDays && <p className="muted small" style={{ margin: 0 }}>Las cerradas se muestran de los últimos {rg.historyDays} días. Con 💎 Premium, todas.</p>}
      {list.length === 0 ? (
        <div className="pt-empty">
          <div style={{ fontSize: '2rem' }}>{filter === 'pending' || filter === 'approved' ? '✅' : '🩹'}</div>
          <strong>{filter === 'pending' ? 'Nada por revisar' : filter === 'approved' ? 'Nada por entregar' : 'No hay solicitudes aquí'}</strong>
          <span className="muted small">Los jugadores piden el regear con el botón 🩹 del ping o con /regear.</span>
        </div>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {list.map((r) => (
            <RequestCard key={r.id} r={r} guildId={guildId} run={run} />
          ))}
        </div>
      )}
    </div>
  );
}

// Nombre del hueco, que se ve si el icono no carga.
const SLOT_LABEL: Record<string, string> = {
  MainHand: 'Arma',
  OffHand: 'Secundaria',
  Head: 'Casco',
  Armor: 'Armadura',
  Shoes: 'Botas',
  Cape: 'Capa',
  Bag: 'Bolsa',
  Mount: 'Montura',
  Potion: 'Poción',
  Food: 'Comida',
};

const STEP: Record<RegearStatus, string> = { pending: 'Por revisar', approved: 'Por entregar', delivered: 'Entregado', rejected: 'Rechazado' };

function RequestCard({ r, guildId, run }: { r: Request; guildId: string; run: Run }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const set = (status: 'approved' | 'rejected' | 'delivered', ok: string, why?: string) => run(() => api.setRegearStatus(guildId, r.id, status, why), ok);

  return (
    <article className={`rg-card rg-${r.status}`}>
      <header className="rg-head">
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <strong className="rg-player">{r.userName}</strong>
            {r.playerName !== r.userName && <span className="muted small">🎮 {r.playerName}</span>}
            <span className={`rg-status rg-status-${r.status}`}>{STEP[r.status]}</span>
          </div>
          <div className="muted small">
            💀 Murió {ago(r.diedAt)} ante <strong>{r.killerName}</strong>
            {r.killerGuild ? ` (${r.killerGuild})` : ''} · IP {r.ip} · {short(r.fame)} de fama
          </div>
        </div>
        <div className="muted small rg-when" title={fmtDate(r.diedAt, true)}>{fmtDate(r.diedAt, true)}</div>
      </header>

      <div className="pg-chips">
        {r.ping ? (
          <>
            <span className="pg-chip">⚔️ {r.ping.title}</span>
            {r.ping.roleName && <span className="pg-chip">🎯 {r.ping.roleName}</span>}
          </>
        ) : (
          <span className="pg-chip">Sin salida asociada</span>
        )}
      </div>

      <div className="rg-items">
        {r.items.map((it) => (
          <div key={it.slot} className={`rg-item${it.warn ? ' warn' : ''}`} title={`${it.name}${it.warn ? ' · no coincide con la build' : ''}`}>
            <img
              src={`https://render.albiononline.com/v1/item/${encodeURIComponent(it.type)}.png?size=80&quality=${it.quality}`}
              alt=""
              loading="lazy"
              onError={(e) => (e.currentTarget.style.display = 'none')}
            />
            <span className="rg-item-slot">{SLOT_LABEL[it.slot] ?? it.slot}</span>
          </div>
        ))}
      </div>

      {r.warnings.length > 0 && (
        <div className="rg-warnings small">
          {r.warnings.map((w) => (
            <div key={w}>⚠️ {w}</div>
          ))}
        </div>
      )}

      {(r.decidedByName || r.deliveredByName || r.reason) && (
        <div className="rg-trail small muted">
          {r.decidedByName && <span>{r.status === 'rejected' ? '❌ Rechazado' : '👍 Aprobado'} por {r.decidedByName} · {fmtDate(r.decidedAt, true)}</span>}
          {r.reason && <span>Motivo: «{r.reason}»</span>}
          {r.deliveredByName && <span>📦 Entregado por {r.deliveredByName} · {fmtDate(r.deliveredAt, true)}</span>}
        </div>
      )}

      {rejecting && (
        <div className="rg-reject">
          <input value={reason} maxLength={200} autoFocus onChange={(e) => setReason(e.target.value)} placeholder="Motivo (opcional, lo verá el jugador)" />
          <button className="btn-sm btn-ghost" onClick={() => setRejecting(false)}>Cancelar</button>
          <button
            className="btn-sm btn-danger"
            onClick={async () => {
              if (await set('rejected', 'Rechazado', reason.trim() || undefined)) setRejecting(false);
            }}
          >
            Rechazar
          </button>
        </div>
      )}

      <footer className="pg-actions">
        <a className="btn btn-sm btn-ghost" href={`https://albiononline.com/killboard/kill/${r.eventId}`} target="_blank" rel="noopener noreferrer">Killboard</a>
        {r.messageUrl && <a className="btn btn-sm btn-ghost" href={r.messageUrl} target="_blank" rel="noopener noreferrer">Mensaje</a>}
        <span className="spacer" />
        {(r.status === 'pending' || r.status === 'approved') && !rejecting && (
          <button className="btn-sm btn-ghost pg-cancel" onClick={() => setRejecting(true)}>Rechazar</button>
        )}
        {r.status === 'pending' && <button className="btn-sm btn-primary" onClick={() => void set('approved', 'Aprobado')}>👍 Aprobar</button>}
        {r.status === 'approved' && <button className="btn-sm btn-primary" onClick={() => void set('delivered', 'Marcado como entregado')}>📦 Marcar entregado</button>}
        {r.status === 'rejected' && <button className="btn-sm" onClick={() => void set('approved', 'Aprobado')}>Aprobar de todos modos</button>}
      </footer>
    </article>
  );
}
