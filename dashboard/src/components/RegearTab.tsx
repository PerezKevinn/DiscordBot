/**
 * Pestaña "Regear": ajustes (canal, rol que gestiona, plazo y si hay que estar anotado) y las
 * solicitudes con su estado. Los jugadores piden el regear en Discord (botón 🩹 del ping o
 * /regear); los oficiales lo aprueban, rechazan y marcan como entregado aquí o en el canal.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { featureTier, fmtDate } from '../types';
import type { GuildData, RegearData, RegearSettings, RegearStatus } from '../types';
import { useToast } from './Toast';
import { parseSilverInput, silver as silverFmt } from './BankTab';
import { esc, t, tServer } from '../i18n';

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
    async (fn, okText = t('Guardado')) => {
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
  if (!rg) return <p className="muted">{t('Cargando regears…')}</p>;

  const settings = <SettingsCard rg={rg} data={data} run={run} />;
  if (!rg.settings.enabled) return <div className="stack"><div className="card">{settings}</div></div>;

  const count = (st: RegearStatus) => rg.requests.filter((r) => r.status === st).length;
  return (
    <div className="stack">
      <div className="kpis">
        <Kpi value={count('pending')} label={t('Por revisar')} hint={t('esperan aprobación')} tone={count('pending') ? 'gold' : undefined} />
        <Kpi value={count('approved')} label={t('Por entregar')} hint={t('aprobadas sin entregar')} tone={count('approved') ? 'accent' : undefined} />
        <Kpi value={count('delivered')} label={t('Entregadas')} hint={rg.historyDays ? t('últimos {n} días', { n: rg.historyDays }) : t('todo el historial')} />
        <Kpi value={count('rejected')} label={t('Rechazadas')} hint={rg.historyDays ? t('últimos {n} días', { n: rg.historyDays }) : t('todo el historial')} />
      </div>
      {rg.issues.length > 0 && (
        <div className="notice">
          {rg.issues.map((i) => (
            <div key={i}>⚠️ {tServer(i)}</div>
          ))}
        </div>
      )}
      <RequestsCard rg={rg} guildId={guildId} run={run} />
      <details className="card pt-settings">
        <summary>
          <strong>{t('⚙️ Ajustes del regear')}</strong>
          <span className="muted small"> · {t('plazo {n} h', { n: rg.settings.windowHours })}{rg.settings.requireRoster ? t(' · solo anotados') : ''}</span>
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
  if (min < 60) return t('hace {n} min', { n: min });
  const h = Math.round(min / 60);
  if (h < 48) return t('hace {n} h', { n: h });
  return t('hace {n} días', { n: Math.round(h / 24) });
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
          {t('Activado')}
        </label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        <span dangerouslySetInnerHTML={{ __html: t('Los jugadores con el personaje vinculado piden el regear con el botón <strong>🩹 Regear</strong> del ping o con <code>/regear</code>. El bot busca la muerte en el killboard, la liga a la salida y la compara con la build del rol y sus swaps. Avisa si el equipo perdido no era el de la build o estaba por debajo del tier que pedía el ping. La API de Albion no dice en qué mapa fue la muerte; solo la hora.') }} />
      </p>
      {!rg.settings.enabled && rg.issues.length > 0 && (
        <div className="notice">
          {rg.issues.map((i) => (
            <div key={i}>⚠️ {tServer(i)}</div>
          ))}
        </div>
      )}
      {s.enabled && (
        <>
          <div className="grid-2">
            <label className="field">
              {t('Canal de regear')}
              <select value={s.channelId ?? ''} onChange={(e) => setS({ ...s, channelId: e.target.value || null })}>
                <option value="">{t('Ninguno (solo el panel)')}</option>
                {data.discord.channels.map((c) => (
                  <option key={c.id} value={c.id}>#{c.name}{c.botCanSend ? '' : t(' (el bot no puede escribir)')}</option>
                ))}
              </select>
              <span className="muted small">{t('Llegan las solicitudes con el equipo perdido y los botones para los oficiales.')}</span>
            </label>
            <label className="field">
              {t('Rol que gestiona el regear')}
              <select value={s.managerRoleId ?? ''} onChange={(e) => setS({ ...s, managerRoleId: e.target.value || null })}>
                <option value="">{t('El de oficiales de Albion')}</option>
                {data.discord.roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <span className="muted small">{t('Quien tenga Gestionar servidor también puede.')}</span>
            </label>
            <label className="field">
              {t('Plazo para pedirlo (horas)')}
              <input type="number" min={1} max={168} value={s.windowHours} onChange={(e) => setS({ ...s, windowHours: Math.min(168, Math.max(1, Math.trunc(Number(e.target.value) || 1))) })} />
              <span className="muted small">{t('Desde la muerte. La API solo guarda las 10 últimas muertes de cada jugador.')}</span>
            </label>
          </div>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.requireRoster} onChange={(e) => setS({ ...s, requireRoster: e.target.checked })} />
            {t('Solo quien estaba anotado en la salida (en un rol o en la banca)')}
          </label>
        </>
      )}
      <div className="row">
        <span className="spacer" />
        <button className="btn-primary" disabled={!dirty} onClick={() => void run(() => api.saveRegearSettings(data.guild.id, s))}>
          {t('Guardar')}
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
        <h2 style={{ margin: 0 }}>{t('Solicitudes')}</h2>
        {rg.pro ? (
          <a className="btn btn-sm" style={{ marginLeft: 'auto' }} href={api.regearCsvUrl(guildId)} download>{t('Exportar CSV')}</a>
        ) : (
          <button className="btn-sm" style={{ marginLeft: 'auto' }} disabled title={featureTier('regearPro')}>{t('Exportar CSV 🔒')}</button>
        )}
      </div>
      <div className="segmented rg-tabs" role="tablist" aria-label={t('Estado de las solicitudes')}>
        {TABS.map((tab) => (
          <button key={tab.id} role="tab" aria-selected={filter === tab.id} className={filter === tab.id ? 'active' : ''} onClick={() => setFilter(tab.id)}>
            {t(tab.label)}
            {count(tab.id) > 0 && <span className={`lt-count${tab.id === 'pending' || tab.id === 'approved' ? '' : ' muted-count'}`}>{count(tab.id)}</span>}
          </button>
        ))}
      </div>
      {rg.historyDays && <p className="muted small" style={{ margin: 0 }}>{t('Las cerradas se muestran de los últimos {n} días. Con {plan}, todas.', { n: rg.historyDays, plan: featureTier('regearPro') })}</p>}
      {list.length === 0 ? (
        <div className="pt-empty">
          <div style={{ fontSize: '2rem' }}>{filter === 'pending' || filter === 'approved' ? '✅' : '🩹'}</div>
          <strong>{filter === 'pending' ? t('Nada por revisar') : filter === 'approved' ? t('Nada por entregar') : t('No hay solicitudes aquí')}</strong>
          <span className="muted small">{t('Los jugadores piden el regear con el botón 🩹 del ping o con /regear.')}</span>
        </div>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {list.map((r) => (
            <RequestCard key={r.id} r={r} guildId={guildId} run={run} canPaySilver={rg.canPaySilver} />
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

function RequestCard({ r, guildId, run, canPaySilver }: { r: Request; guildId: string; run: Run; canPaySilver: boolean }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [paying, setPaying] = useState(false);
  const [silverRaw, setSilverRaw] = useState('');
  const silverAmount = parseSilverInput(silverRaw);
  const set = (status: 'approved' | 'rejected' | 'delivered', ok: string, why?: string, silver?: number) => run(() => api.setRegearStatus(guildId, r.id, status, why, silver), ok);

  return (
    <article className={`rg-card rg-${r.status}`}>
      <header className="rg-head">
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <strong className="rg-player">{r.userName}</strong>
            {r.playerName !== r.userName && <span className="muted small">🎮 {r.playerName}</span>}
            <span className={`rg-status rg-status-${r.status}`}>{t(STEP[r.status])}</span>
          </div>
          <div className="muted small">
            <span dangerouslySetInnerHTML={{ __html: t('💀 Murió {ago} ante <strong>{killer}</strong>', { ago: ago(r.diedAt), killer: esc(r.killerName) }) }} />
            {r.killerGuild ? ` (${r.killerGuild})` : ''} · IP {r.ip} · {t('{n} de fama', { n: short(r.fame) })}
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
          <span className="pg-chip">{t('Sin salida asociada')}</span>
        )}
      </div>

      <div className="rg-items">
        {r.items.map((it) => (
          <div key={it.slot} className={`rg-item${it.warn ? ' warn' : ''}`} title={`${it.name}${it.warn ? t(' · no coincide con la build') : ''}`}>
            <img
              src={`https://render.albiononline.com/v1/item/${encodeURIComponent(it.type)}.png?size=80&quality=${it.quality}`}
              alt=""
              loading="lazy"
              onError={(e) => (e.currentTarget.style.display = 'none')}
            />
            <span className="rg-item-slot">{t(SLOT_LABEL[it.slot] ?? it.slot)}</span>
          </div>
        ))}
      </div>

      {r.warnings.length > 0 && (
        <div className="rg-warnings small">
          {r.warnings.map((w) => (
            <div key={w}>⚠️ {t(w)}</div>
          ))}
        </div>
      )}

      {(r.decidedByName || r.deliveredByName || r.reason) && (
        <div className="rg-trail small muted">
          {r.decidedByName && <span>{t(r.status === 'rejected' ? '❌ Rechazado por {name}' : '👍 Aprobado por {name}', { name: r.decidedByName })} · {fmtDate(r.decidedAt, true)}</span>}
          {r.reason && <span>{t('Motivo: «{reason}»', { reason: r.reason })}</span>}
          {r.deliveredByName && (
            <span>
              {r.paidSilver ? t('🪙 Pagado en plata ({n}) por {name}', { n: silverFmt(r.paidSilver), name: r.deliveredByName }) : t('📦 Entregado por {name}', { name: r.deliveredByName })} · {fmtDate(r.deliveredAt, true)}
            </span>
          )}
        </div>
      )}

      {rejecting && (
        <div className="rg-reject">
          <input value={reason} maxLength={200} autoFocus onChange={(e) => setReason(e.target.value)} placeholder={t('Motivo (opcional, lo verá el jugador)')} />
          <button className="btn-sm btn-ghost" onClick={() => setRejecting(false)}>{t('Cancelar')}</button>
          <button
            className="btn-sm btn-danger"
            onClick={async () => {
              if (await set('rejected', t('Rechazado'), reason.trim() || undefined)) setRejecting(false);
            }}
          >
            {t('Rechazar')}
          </button>
        </div>
      )}

      {paying && (
        <div className="rg-reject">
          <input value={silverRaw} autoFocus onChange={(e) => setSilverRaw(e.target.value)} placeholder={t('Plata que se abona al jugador (2,5m, 800k…)')} />
          <button className="btn-sm btn-ghost" onClick={() => setPaying(false)}>{t('Cancelar')}</button>
          <button
            className="btn-sm btn-primary"
            disabled={!silverAmount || silverAmount < 1}
            onClick={async () => {
              if (await set('delivered', t('Pagado en plata'), undefined, silverAmount!)) setPaying(false);
            }}
          >
            {t('Pagar')}
          </button>
        </div>
      )}

      <footer className="pg-actions">
        <a className="btn btn-sm btn-ghost" href={`https://albiononline.com/killboard/kill/${r.eventId}`} target="_blank" rel="noopener noreferrer">{t('Killboard')}</a>
        {r.messageUrl && <a className="btn btn-sm btn-ghost" href={r.messageUrl} target="_blank" rel="noopener noreferrer">{t('Mensaje')}</a>}
        <span className="spacer" />
        {(r.status === 'pending' || r.status === 'approved') && !rejecting && (
          <button className="btn-sm btn-ghost pg-cancel" onClick={() => setRejecting(true)}>{t('Rechazar')}</button>
        )}
        {r.status === 'pending' && <button className="btn-sm btn-primary" onClick={() => void set('approved', t('Aprobado'))}>{t('👍 Aprobar')}</button>}
        {r.status === 'approved' && canPaySilver && !paying && <button className="btn-sm" onClick={() => setPaying(true)}>{t('🪙 Pagar en plata')}</button>}
        {r.status === 'approved' && <button className="btn-sm btn-primary" onClick={() => void set('delivered', t('Marcado como entregado'))}>{t('📦 Marcar entregado')}</button>}
        {r.status === 'rejected' && <button className="btn-sm" onClick={() => void set('approved', t('Aprobado'))}>{t('Aprobar de todos modos')}</button>}
      </footer>
    </article>
  );
}
