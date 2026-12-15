/**
 * Pestaña "Banco": tesorería del gremio, saldos de los miembros (efectivo y banco), solicitudes de
 * retiro por pagar, movimientos manuales (depósito, ajuste, tesorería), historial y ajustes. Los
 * miembros usan el banco desde Discord con /banco.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { fmtDate } from '../types';
import type { BankData, BankSettings, BankTxKind, GuildData } from '../types';
import { useToast } from './Toast';
import { getLang, locale, t } from '../i18n';

type Run = (fn: () => Promise<BankData>, okText?: string) => Promise<boolean>;

/** Plata con separador de miles, como en el bot: 12.500.000. */
export const silver = (n: number) => {
  const s = String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, getLang() === 'en' ? ',' : '.');
  return n < 0 ? `-${s}` : s;
};

/** Plata en corto para las cifras grandes: 12,5 M. */
function short(n: number): string {
  const abs = Math.abs(n);
  const f = (v: number) => v.toLocaleString(locale(), { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 1 });
  if (abs >= 1e9) return `${f(n / 1e9)} B`;
  if (abs >= 1e6) return `${f(n / 1e6)} M`;
  if (abs >= 1e3) return `${f(n / 1e3)} K`;
  return String(n);
}

/**
 * Lee una cantidad como en el bot: "2500000", "2.500.000", "2,5m", "800k", con signo opcional.
 * Devuelve null si no se entiende.
 */
export function parseSilverInput(raw: string): number | null {
  const m = raw.trim().toLowerCase().replace(/\s+/g, '').match(/^([+-]?)(\d[\d.,]*)(k|kk|m|b)?$/);
  if (!m) return null;
  const mult = m[3] ? { k: 1e3, kk: 1e6, m: 1e6, b: 1e9 }[m[3] as 'k' | 'kk' | 'm' | 'b'] : 1;
  let n: number;
  if (mult > 1) n = Number(m[2].replace(/[.,](?=.*[.,])/g, '').replace(',', '.'));
  else if (/^\d{1,3}([.,]\d{3})+$/.test(m[2]) || /^\d+$/.test(m[2])) n = Number(m[2].replace(/[.,]/g, ''));
  else return null;
  const out = Math.round(n * mult);
  if (!Number.isSafeInteger(out)) return null;
  return m[1] === '-' ? -out : out;
}

const KIND: Record<BankTxKind, { icon: string; label: string }> = {
  deposit: { icon: '📥', label: 'Depósito' },
  withdraw: { icon: '📤', label: 'Retiro' },
  adjust: { icon: '✏️', label: 'Ajuste' },
  transfer: { icon: '💸', label: 'Transferencia' },
  store: { icon: '🏦', label: 'Guardado en el banco' },
  regear: { icon: '🩹', label: 'Regear en plata' },
  loot_tax: { icon: '💰', label: 'Recargo de loot' },
  treasury: { icon: '🏛️', label: 'Tesorería' },
};

/** Carga el banco del servidor y muestra sus secciones. */
export function BankTab({ data }: { data: GuildData }) {
  const guildId = data.guild.id;
  const [bank, setBank] = useState<BankData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.bank(guildId).then(setBank, (e: Error) => setError(e.message));
  }, [guildId]);

  const run: Run = useCallback(
    async (fn, okText = t('Guardado')) => {
      try {
        setBank(await fn());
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
  if (!bank) return <p className="muted">{t('Cargando el banco…')}</p>;

  const settings = <SettingsCard bank={bank} data={data} run={run} />;
  if (!bank.settings.enabled) return <div className="stack"><div className="card">{settings}</div></div>;

  const { totals } = bank;
  return (
    <div className="stack">
      {bank.issues.map((i) => <p key={i} className="notice">⚠️ {t(i)}</p>)}
      <div className="kpis">
        <Kpi value={short(totals.treasury)} label={t('Tesorería')} hint={t('plata propia del gremio')} tone="gold" />
        <Kpi value={short(totals.cash + totals.bank)} label={t('Plata de los miembros')} hint={t('efectivo {cash} · banco {bank}', { cash: short(totals.cash), bank: short(totals.bank) })} />
        <Kpi value={totals.pendingCount} label={t('Retiros por pagar')} hint={totals.pendingCount ? short(totals.pendingAmount) : t('ninguno')} tone={totals.pendingCount ? 'accent' : undefined} />
        <Kpi value={bank.accounts.length} label={t('Cuentas')} hint={t('miembros con saldo')} />
      </div>
      <WithdrawalsCard bank={bank} guildId={guildId} run={run} />
      <MoveCard bank={bank} guildId={guildId} run={run} />
      <AccountsCard bank={bank} />
      <HistoryCard bank={bank} guildId={guildId} />
      <details className="card pt-settings">
        <summary>
          <strong>{t('⚙️ Ajustes del banco')}</strong>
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

function SettingsCard({ bank, data, run }: { bank: BankData; data: GuildData; run: Run }) {
  const [s, setS] = useState<BankSettings>(bank.settings);
  useEffect(() => setS(bank.settings), [bank.settings]);
  const dirty = JSON.stringify(s) !== JSON.stringify(bank.settings);

  return (
    <div className="stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Banco del gremio')}</h2>
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
          {t('Activado')}
        </label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        <span
          dangerouslySetInnerHTML={{
            __html: t(
              'El bot lleva la cuenta de la plata de cada miembro: <strong>efectivo</strong> (lo que el gremio le debe y aún no cobró) y <strong>banco</strong> (lo que tiene guardado en el gremio). Los miembros ven su saldo con <code>/banco saldo</code>, piden retiros con <code>/banco retirar</code> y se transfieren plata con <code>/banco transferir</code>.'
            ),
          }}
        />
      </p>
      {s.enabled && (
        <div className="grid-2">
          <label className="field">
            {t('Rol de banquero')}
            <select value={s.bankerRoleId ?? ''} onChange={(e) => setS({ ...s, bankerRoleId: e.target.value || null })}>
              <option value="">{t('Ninguno')}</option>
              {data.discord.roles.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
            <span className="muted small">{t('Registra depósitos, ajustes y movimientos de tesorería y paga los retiros. Gestionar servidor ya puede.')}</span>
          </label>
          <label className="field">
            {t('Canal de retiros')}
            <select value={s.channelId ?? ''} onChange={(e) => setS({ ...s, channelId: e.target.value || null })}>
              <option value="">{t('El canal donde se pide')}</option>
              {data.discord.channels.map((c) => (
                <option key={c.id} value={c.id}>#{c.name}{c.botCanSend ? '' : t(' (el bot no puede escribir)')}</option>
              ))}
            </select>
            <span className="muted small">{t('Donde llegan las solicitudes con los botones Pagado y Rechazar.')}</span>
          </label>
        </div>
      )}
      {s.enabled && (
        <p className="muted small" style={{ margin: 0 }}>
          {bank.pro
            ? t('💎 Premium: el recargo de cada reparto de loot entra solo en la tesorería, los regears se pueden pagar en plata, historial completo y CSV.')
            : t('💎 Con Premium: el recargo de cada reparto de loot entra solo en la tesorería, los regears se pueden pagar en plata, historial completo y CSV.')}
        </p>
      )}
      <div className="row">
        <span className="spacer" />
        <button className="btn-primary" disabled={!dirty} onClick={() => void run(() => api.saveBankSettings(data.guild.id, s))}>
          {t('Guardar')}
        </button>
      </div>
    </div>
  );
}

function WithdrawalsCard({ bank, guildId, run }: { bank: BankData; guildId: string; run: Run }) {
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  if (bank.withdrawals.length === 0) return null;
  return (
    <div className="card stack pt-pending">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('📤 Retiros por pagar')}</h2>
        <span className="muted small">{t('Entrega la plata en el juego y márcalo como pagado')}</span>
      </div>
      <div className="pt-pending-list">
        {bank.withdrawals.map((w) => (
          <div key={w.id} className="pt-pending-item">
            <div style={{ minWidth: 0 }}>
              <strong className="pt-ellipsis">{w.name}</strong>
              <div className="muted small">
                🪙 {silver(w.amount)} · {fmtDate(w.createdAt, true)}
                {w.messageUrl && (
                  <>
                    {' · '}
                    <a href={w.messageUrl} target="_blank" rel="noopener noreferrer">{t('Mensaje')}</a>
                  </>
                )}
              </div>
              {rejecting === w.id && (
                <div className="rg-reject" style={{ marginTop: 8 }}>
                  <input value={reason} maxLength={200} autoFocus onChange={(e) => setReason(e.target.value)} placeholder={t('Motivo (opcional, lo verá el miembro)')} />
                  <button className="btn-sm btn-ghost" onClick={() => setRejecting(null)}>{t('Cancelar')}</button>
                  <button
                    className="btn-sm btn-danger"
                    onClick={async () => {
                      if (await run(() => api.settleWithdrawal(guildId, w.id, 'rejected', reason.trim() || undefined), t('Retiro rechazado'))) setRejecting(null);
                    }}
                  >
                    {t('Rechazar')}
                  </button>
                </div>
              )}
            </div>
            {rejecting !== w.id && (
              <div className="row" style={{ gap: 6 }}>
                <button className="btn-sm btn-ghost pg-cancel" onClick={() => { setReason(''); setRejecting(w.id); }}>{t('Rechazar')}</button>
                <button className="btn-sm btn-primary" onClick={() => void run(() => api.settleWithdrawal(guildId, w.id, 'paid'), t('Retiro pagado'))}>{t('✅ Pagado')}</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function MoveCard({ bank, guildId, run }: { bank: BankData; guildId: string; run: Run }) {
  const [kind, setKind] = useState<'deposit' | 'adjust' | 'treasury'>('deposit');
  const [userId, setUserId] = useState('');
  const [other, setOther] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [note, setNote] = useState('');
  const signed = kind !== 'deposit';
  const amount = parseSilverInput(amountRaw);
  const target = userId === 'other' ? other.trim() : userId;
  const validAmount = amount !== null && amount !== 0 && (signed || amount > 0) && Math.abs(amount) <= 100_000_000_000;
  const validUser = kind === 'treasury' || /^\d{15,25}$/.test(target);

  const submit = async () => {
    if (!validAmount || !validUser) return;
    const ok = await run(
      () => api.bankMove(guildId, { kind, ...(kind === 'treasury' ? {} : { userId: target }), amount: amount!, ...(note.trim() ? { note: note.trim() } : {}) }),
      t('Movimiento registrado')
    );
    if (ok) {
      setAmountRaw('');
      setNote('');
    }
  };

  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('✍️ Registrar un movimiento')}</h2>
      </div>
      <div className="grid-2">
        <label className="field">
          {t('Tipo')}
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="deposit">{t('Depósito: el miembro entregó plata en el juego')}</option>
            <option value="adjust">{t('Ajuste del saldo de un miembro')}</option>
            <option value="treasury">{t('Ingreso o gasto de la tesorería')}</option>
          </select>
        </label>
        {kind !== 'treasury' && (
          <label className="field">
            {t('Miembro')}
            <select value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">{t('Elige un miembro')}</option>
              {bank.accounts.map((a) => (
                <option key={a.userId} value={a.userId}>{a.name}</option>
              ))}
              <option value="other">{t('Otro (por ID de Discord)…')}</option>
            </select>
            {userId === 'other' && <input value={other} onChange={(e) => setOther(e.target.value)} placeholder={t('ID de Discord del miembro')} inputMode="numeric" />}
          </label>
        )}
        <label className="field">
          {t('Cantidad')}
          <input value={amountRaw} onChange={(e) => setAmountRaw(e.target.value)} placeholder={signed ? t('+5m para sumar, -800k para restar') : t('2500000, 2,5m, 800k…')} />
          <span className="muted small">{amount !== null && amountRaw ? `🪙 ${silver(amount)}` : signed ? t('Con signo: + suma, - resta.') : t('Se suma al banco del miembro.')}</span>
        </label>
        <label className="field">
          {t('Nota (opcional)')}
          <input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder={t('Se guarda en el historial')} />
        </label>
      </div>
      <div className="row">
        <span className="spacer" />
        <button className="btn-primary" disabled={!validAmount || !validUser} onClick={() => void submit()}>{t('Registrar')}</button>
      </div>
    </div>
  );
}

function AccountsCard({ bank }: { bank: BankData }) {
  const [q, setQ] = useState('');
  const rows = bank.accounts.filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('🏦 Saldos')}</h2>
        {bank.accounts.length > 8 && <input style={{ maxWidth: 220 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Buscar miembro')} />}
      </div>
      {bank.accounts.length === 0 ? (
        <div className="pt-empty">
          <div style={{ fontSize: '2rem' }}>🏦</div>
          <strong>{t('Nadie tiene saldo todavía')}</strong>
          <span className="muted small">{t('Registra un depósito o un ajuste para empezar.')}</span>
        </div>
      ) : (
        <div className="pt-table" role="table">
          <div className="bk-row muted small" role="row">
            <span className="pt-pos">#</span>
            <span>{t('Miembro')}</span>
            <span className="pt-pts">{t('Efectivo')}</span>
            <span className="pt-pts">{t('Banco')}</span>
            <span className="pt-pts">{t('Total')}</span>
          </div>
          {rows.map((a) => (
            <div key={a.userId} className="bk-row" role="row">
              <span className="pt-pos">{a.rank}</span>
              <span className="pt-ellipsis">{a.name}</span>
              <span className="pt-pts">{silver(a.cash)}</span>
              <span className="pt-pts">{silver(a.bank)}</span>
              <strong className="pt-pts">{silver(a.total)}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function HistoryCard({ bank, guildId }: { bank: BankData; guildId: string }) {
  const [who, setWho] = useState('');
  const list = useMemo(() => (who ? bank.history.filter((h) => h.deltas.some((d) => d.userId === who)) : bank.history), [bank.history, who]);
  const range = bank.historyDays ? t('últimos {n} días', { n: bank.historyDays }) : t('todo el historial');
  const sign = (n: number) => `${n > 0 ? '+' : ''}${silver(n)}`;
  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('📜 Historial')}</h2>
        <span className="muted small">{range}</span>
        <select style={{ maxWidth: 220, marginLeft: 'auto' }} value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">{t('Todos los movimientos')}</option>
          {bank.accounts.map((a) => (
            <option key={a.userId} value={a.userId}>{a.name}</option>
          ))}
        </select>
        {bank.pro ? (
          <a className="btn btn-sm" href={api.bankCsvUrl(guildId)} download>{t('Exportar CSV')}</a>
        ) : (
          <span className="muted small" title={t('El historial completo y el CSV son Premium')}>💎 CSV</span>
        )}
      </div>
      {list.length === 0 ? (
        <p className="muted small">{t('Sin movimientos.')}</p>
      ) : (
        <div className="pt-timeline">
          {list.map((h) => (
            <div key={h.id} className="pt-event">
              <span className="pt-event-icon">{KIND[h.kind].icon}</span>
              <div style={{ minWidth: 0 }}>
                <strong>{t(KIND[h.kind].label)}</strong>
                <span className="muted small"> · {fmtDate(h.at, true)}{h.byName ? ` · ${h.byName}` : ''}</span>
                {h.note && <div className="muted small">«{h.note}»</div>}
                <div className="pt-entries">
                  {h.deltas.map((d) => (
                    <span key={d.userId}>
                      {d.name}{' '}
                      {h.kind === 'store' ? (
                        <span className="muted">{t('efectivo → banco {n}', { n: silver(d.bank) })}</span>
                      ) : (
                        <span className={`pt-delta ${d.cash + d.bank >= 0 ? 'pos' : 'neg'}`}>{sign(d.cash + d.bank)}</span>
                      )}
                    </span>
                  ))}
                  {h.treasury !== 0 && (
                    <span>
                      {t('Tesorería')} <span className={`pt-delta ${h.treasury > 0 ? 'pos' : 'neg'}`}>{sign(h.treasury)}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
