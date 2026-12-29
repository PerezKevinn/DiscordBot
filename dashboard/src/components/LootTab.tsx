/**
 * Pestaña "Reparto de loot": ajustes por defecto (recargo del gremio, pago al vendedor, redondeo y
 * rol de tesorería), salidas sin repartir e historial con los pagos. El reparto se crea en Discord
 * (botón 💰 del Mando o /loot repartir), donde también se importa el log del loot logger.
 */
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { featureTier, fmtDate } from '../types';
import type { GuildData, LootData, LootSettings } from '../types';
import { useToast } from './Toast';
import { getLang, locale, t } from '../i18n';
import { Icon } from './Icon';

type Run = (fn: () => Promise<LootData>, okText?: string) => Promise<boolean>;

const ROUND_OPTIONS = [1, 100, 1000, 10000, 100000];
const MAX_PCT = 90;

/** Plata con separador de miles, como en el bot: 12.500.000. */
const silver = (n: number) => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, getLang() === 'en' ? ',' : '.');
const pct = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/** Carga los repartos de loot del servidor y muestra sus secciones. */
export function LootTab({ data }: { data: GuildData }) {
  const guildId = data.guild.id;
  const [loot, setLoot] = useState<LootData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.loot(guildId).then(setLoot, (e: Error) => setError(e.message));
  }, [guildId]);

  const run: Run = useCallback(
    async (fn, okText = t('Guardado')) => {
      try {
        setLoot(await fn());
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
  if (!loot) return <p className="muted">{t('Cargando repartos…')}</p>;

  const settings = <SettingsCard loot={loot} data={data} run={run} />;
  if (!loot.settings.enabled) return <div className="stack"><div className="card">{settings}</div></div>;

  const owed = loot.splits.reduce((n, sp) => n + sp.members.reduce((a, m) => a + m.owed, 0), 0);
  const total = loot.splits.reduce((n, sp) => n + sp.breakdown.total, 0);
  const guild = loot.splits.reduce((n, sp) => n + sp.breakdown.guildTotal, 0);
  const range = loot.historyDays ? t('últimos {n} días', { n: loot.historyDays }) : t('todo el historial');

  return (
    <div className="stack">
      <div className="kpis">
        <Kpi value={short(total)} label={t('Plata repartida')} hint={range} />
        <Kpi value={short(owed)} label={t('Por pagar')} hint={owed ? t('a jugadores que aún no cobran') : t('todo pagado')} tone={owed ? 'gold' : undefined} />
        <Kpi value={short(guild)} label={t('Para el gremio')} hint={t('recargo y sobrantes')} />
        <Kpi value={loot.splits.length} label={t('Repartos')} hint={loot.pending.length ? loot.pending.length === 1 ? t('1 salida sin repartir') : t('{n} salidas sin repartir', { n: loot.pending.length }) : range} />
      </div>
      <PendingCard loot={loot} />
      <HistoryCard loot={loot} run={run} guildId={guildId} />
      <details className="card pt-settings">
        <summary>
          <strong>{t('Ajustes del reparto')}</strong>
          <span className="muted small">
            {' '}· {t('gremio {guild} % · vendedor {seller} % · redondeo {round}', { guild: pct(loot.settings.guildTaxPct), seller: pct(loot.settings.sellerPct), round: silver(loot.settings.roundTo) })}
          </span>
        </summary>
        <div style={{ marginTop: 16 }}>{settings}</div>
      </details>
    </div>
  );
}

/** Plata en corto para las cifras grandes: 12,5 M. */
function short(n: number): string {
  const f = (v: number) => v.toLocaleString(locale(), { maximumFractionDigits: v < 10 ? 2 : 1 });
  if (n >= 1e9) return `${f(n / 1e9)} B`;
  if (n >= 1e6) return `${f(n / 1e6)} M`;
  if (n >= 1e3) return `${f(n / 1e3)} K`;
  return String(n);
}

function Kpi({ value, label, hint, tone }: { value: number | string; label: string; hint: string; tone?: 'gold' }) {
  return (
    <div className={`kpi${tone ? ` kpi-${tone}` : ''}`}>
      <div className="kpi-value">{value}</div>
      <div className="kpi-label">{label}</div>
      <div className="muted small">{hint}</div>
    </div>
  );
}

function SettingsCard({ loot, data, run }: { loot: LootData; data: GuildData; run: Run }) {
  const [s, setS] = useState<LootSettings>(loot.settings);
  useEffect(() => setS(loot.settings), [loot.settings]);
  const dirty = JSON.stringify(s) !== JSON.stringify(loot.settings);
  const valid = s.guildTaxPct >= 0 && s.sellerPct >= 0 && s.guildTaxPct + s.sellerPct <= MAX_PCT;
  const num = (v: string) => Math.round(Math.max(0, Number(v.replace(',', '.')) || 0) * 100) / 100;

  return (
    <div className="stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Reparto de loot')}</h2>
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
          {t('Activado')}
        </label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        <span dangerouslySetInnerHTML={{ __html: t('Al terminar una salida (GG), el Caller pulsa <strong>Repartir loot</strong> en el Mando (o usa <code>/loot repartir</code>), escribe el total de plata que sacaron al vender y el bot lo reparte <strong>a partes iguales</strong> entre los que fueron, después de los descuentos. Los jugadores ven lo que les deben con <code>/loot pendientes</code>. Estos son los valores por defecto; el Caller puede cambiarlos en cada reparto.') }} />
      </p>
      {s.enabled && (
        <>
          <div className="grid-2">
            <label className="field">
              {t('Recargo del gremio (%)')}
              <input type="number" min={0} max={MAX_PCT} step={0.5} value={s.guildTaxPct} onChange={(e) => setS({ ...s, guildTaxPct: num(e.target.value) })} />
              <span className="muted small">{t('Lo que se queda el banco del gremio, sobre el total menos reparaciones.')}</span>
            </label>
            <label className="field">
              {t('Pago al vendedor (%)')}
              <input type="number" min={0} max={MAX_PCT} step={0.5} value={s.sellerPct} onChange={(e) => setS({ ...s, sellerPct: num(e.target.value) })} />
              <span className="muted small">{t('Para quien vende el loot en el mercado, además de su parte.')}</span>
            </label>
            <label className="field">
              {t('Redondear cada parte a')}
              <select value={s.roundTo} onChange={(e) => setS({ ...s, roundTo: Number(e.target.value) })}>
                {ROUND_OPTIONS.map((r) => (
                  <option key={r} value={r}>{r === 1 ? t('Sin redondeo (1 de plata)') : t('{n} de plata', { n: silver(r) })}</option>
                ))}
              </select>
              <span className="muted small">{t('Se redondea hacia abajo; lo que sobra va al gremio.')}</span>
            </label>
            <label className="field">
              {t('Rol de tesorería')}
              <select value={s.managerRoleId ?? ''} onChange={(e) => setS({ ...s, managerRoleId: e.target.value || null })}>
                <option value="">{t('Ninguno')}</option>
                {data.discord.roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <span className="muted small">{t('Puede repartir, editar y marcar pagos en cualquier salida. El Caller y los oficiales ya pueden.')}</span>
            </label>
          </div>
          {!valid && <p className="notice">{t('El recargo y el pago al vendedor juntos no pueden pasar del {max} %.', { max: MAX_PCT })}</p>}
          <p className="muted small" style={{ margin: 0 }}>
            <span
              dangerouslySetInnerHTML={{
                __html: loot.pro
                  ? t('<strong>Loot logger</strong>: en el editor de Discord, <strong>Importar log</strong> lee el archivo de AO Loot Logger y muestra quién tiene cada ítem y quién looteó sin estar en el reparto. Explica cómo instalarlo a tus Callers con <code>/loot guia publicar:true</code>.')
                  : t('<strong>Loot logger</strong> ({plan}): en el editor de Discord, <strong>Importar log</strong> lee el archivo de AO Loot Logger y muestra quién tiene cada ítem y quién looteó sin estar en el reparto. Explica cómo instalarlo a tus Callers con <code>/loot guia publicar:true</code>.', { plan: featureTier('lootPro') }),
              }}
            />
          </p>
        </>
      )}
      <div className="row">
        <span className="spacer" />
        <button className="btn-primary" disabled={!dirty || !valid} onClick={() => void run(() => api.saveLootSettings(data.guild.id, s))}>
          {t('Guardar')}
        </button>
      </div>
    </div>
  );
}

function PendingCard({ loot }: { loot: LootData }) {
  if (loot.pending.length === 0) return null;
  return (
    <div className="card stack pt-pending">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Salidas sin repartir')}</h2>
        <span className="muted small">{t('Terminadas con GG en los últimos 3 días')}</span>
      </div>
      <div className="pt-pending-list">
        {loot.pending.map((p) => (
          <div key={p.pingId} className="pt-pending-item">
            <div style={{ minWidth: 0 }}>
              <strong className="pt-ellipsis">{p.title}</strong>
              <div className="muted small">
                {p.contentName} · {p.callerName} · {fmtDate(p.closedAt, true)}
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        <span dangerouslySetInnerHTML={{ __html: t('Se reparten desde Discord: botón <strong>Repartir loot</strong> del Mando o <code>/loot repartir</code>.') }} />
      </p>
    </div>
  );
}

type Split = LootData['splits'][number];

function HistoryCard({ loot, run, guildId }: { loot: LootData; run: Run; guildId: string }) {
  const unpaid = loot.splits.filter((sp) => sp.members.some((m) => !m.paid));
  const [filter, setFilter] = useState<'unpaid' | 'all'>(unpaid.length ? 'unpaid' : 'all');
  const list = filter === 'unpaid' ? unpaid : loot.splits;
  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Repartos')}</h2>
        <div className="row" style={{ gap: 8 }}>
          <div className="segmented" role="tablist" aria-label={t('Filtrar repartos')}>
            <button role="tab" aria-selected={filter === 'unpaid'} className={filter === 'unpaid' ? 'active' : ''} onClick={() => setFilter('unpaid')}>
              {t('Por cobrar')} {unpaid.length > 0 && <span className="lt-count">{unpaid.length}</span>}
            </button>
            <button role="tab" aria-selected={filter === 'all'} className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
              {t('Todos')}
            </button>
          </div>
          {loot.pro ? (
            <a className="btn btn-sm" href={api.lootCsvUrl(guildId)} download>{t('Exportar CSV')}</a>
          ) : (
            <button className="btn-sm" disabled title={featureTier('lootPro')}>{t('Exportar CSV')}</button>
          )}
        </div>
      </div>
      {loot.historyDays && (
        <p className="muted small" style={{ margin: 0 }}>{t('Se muestran los repartos de los últimos {n} días. {plan} guarda todo el historial.', { n: loot.historyDays, plan: featureTier('lootPro') })}</p>
      )}
      {list.length === 0 ? (
        <div className="pt-empty">
          <Icon name={filter === 'unpaid' ? 'check' : 'coin'} size={28} />
          <strong>{filter === 'unpaid' ? t('Todo pagado') : t('Todavía no hay repartos')}</strong>
          <span className="muted small">
            {filter === 'unpaid' ? t('Nadie tiene plata pendiente de cobrar.') : t('Al terminar una salida, el Caller reparte el loot desde Discord.')}
          </span>
        </div>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {list.map((sp) => (
            <SplitCard key={sp.id} sp={sp} run={run} guildId={guildId} />
          ))}
        </div>
      )}
    </div>
  );
}

function SplitCard({ sp, run, guildId }: { sp: Split; run: Run; guildId: string }) {
  const [open, setOpen] = useState(false);
  const b = sp.breakdown;
  const paid = sp.members.filter((m) => m.paid).length;
  const done = paid === sp.members.length;
  const owed = sp.members.reduce((n, m) => n + m.owed, 0);
  const parts = [
    { key: 'players', label: t('Jugadores'), value: b.perPlayer * b.players },
    { key: 'guild', label: `${t('Gremio')}${sp.guildTaxPct ? ` ${pct(sp.guildTaxPct)} %` : ''}`, value: b.guildTotal },
    { key: 'seller', label: `${t('Vendedor')}${sp.sellerName ? ` (${sp.sellerName})` : ''}`, value: b.sellerFee },
    { key: 'repairs', label: `${t('Reparaciones')}${sp.repairsName ? ` (${sp.repairsName})` : ''}`, value: b.repairs },
  ].filter((p) => p.value > 0);
  const remove = () => {
    if (!window.confirm(t('¿Borrar el reparto de “{title}”? También se borra su mensaje en Discord. No se puede deshacer.', { title: sp.title }))) return;
    void run(() => api.deleteLootSplit(guildId, sp.id), t('Reparto borrado'));
  };
  const toggle = (userId: string, value: boolean) =>
    void run(() => api.setLootPaid(guildId, sp.id, userId, value), value ? t('Marcado como pagado') : t('Marcado como pendiente'));

  return (
    <article className={`lt-split${done ? ' done' : ''}`}>
      <header className="lt-head">
        <div style={{ minWidth: 0 }}>
          <strong className="pt-ellipsis lt-title">{sp.title}</strong>
          <div className="muted small">
            {fmtDate(sp.at, true)}
            {sp.contentName && ` · ${sp.contentName}`}
            {sp.byName && ` · ${t('por {name}', { name: sp.byName })}`}
          </div>
        </div>
        <div className="lt-per">
          <div className="lt-per-value">{silver(b.perPlayer)}</div>
          <div className="muted small">{t('de plata c/u · {n} jugadores', { n: b.players })}</div>
        </div>
      </header>

      <div className="lt-flow" title={`${t('Total')} ${silver(b.total)}`}>
        {parts.map((p) => (
          <div key={p.key} className={`lt-flow-${p.key}`} style={{ flexGrow: p.value }} />
        ))}
      </div>
      <div className="lt-legend small">
        <span>{t('Total')} <strong>{silver(b.total)}</strong></span>
        {parts.map((p) => (
          <span key={p.key}>
            <i className={`lt-dot lt-flow-${p.key}`} /> {p.label} {silver(p.value)}
          </span>
        ))}
      </div>

      <div className="lt-pay">
        <div className="pg-fill-row">
          <span className={`lt-status${done ? ' done' : ''}`}>{done ? t('Todo pagado') : `${t('{paid}/{total} pagados', { paid, total: sp.members.length })}`}</span>
          {!done && <span className="muted small">{t('Faltan {n} de plata', { n: silver(owed) })}</span>}
        </div>
        <div className="pg-bar">
          <div className={`pg-bar-fill${done ? ' full' : ''}`} style={{ width: `${Math.round((paid / Math.max(1, sp.members.length)) * 100)}%` }} />
        </div>
      </div>

      {open && (
        <div className="lt-members">
          {sp.members.map((m) => (
            <button
              key={m.userId}
              className={`lt-member${m.paid ? ' paid' : ''}`}
              onClick={() => toggle(m.userId, !m.paid)}
              title={m.paid ? t('Pagado · clic para marcar como pendiente') : t('Pendiente · clic para marcar como pagado')}
            >
              <Icon name={m.paid ? 'check' : 'clock'} size={16} />
              <span className="pt-ellipsis">{m.name}</span>
              <strong>{silver(m.amount)}</strong>
              {m.owed > 0 && m.owed < m.amount && <span className="muted small">{t('faltan {n}', { n: silver(m.owed) })}</span>}
              {m.overpaid > 0 && <span className="muted small">{t('cobró {n} de más', { n: silver(m.overpaid) })}</span>}
            </button>
          ))}
          {sp.looters.length > 0 && (
            <div className="muted small lt-looters">{t('Loot según el log: {list}', { list: sp.looters.map((l) => `${l.name} (${l.count})`).join(' · ') })}</div>
          )}
        </div>
      )}

      <footer className="pg-actions">
        <button className="btn-sm" onClick={() => setOpen(!open)}>{open ? t('Ocultar jugadores') : done ? t('Ver jugadores') : t('Marcar pagos')}</button>
        <span className="spacer" />
        {sp.messageUrl && <a className="btn btn-sm btn-ghost" href={sp.messageUrl} target="_blank" rel="noreferrer">{t('Ver en Discord')}</a>}
        <button className="btn-sm btn-ghost pg-cancel" onClick={remove}>{t('Borrar')}</button>
      </footer>
    </article>
  );
}
