/**
 * Pestaña "Banco": tesorería del gremio, saldos de los miembros (🪙 plata, que sale de la tesorería,
 * y 🎒 loot, que se paga con items), solicitudes de retiro por pagar, movimientos manuales
 * (depósito, loot, ajuste, tesorería), historial y ajustes. Los
 * miembros usan el banco desde Discord con /banco.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { featureTier, fmtDate } from '../types';
import type { BankData, BankSettings, BankTxKind, GuildData, MemberHit } from '../types';
import { useToast } from './Toast';
import { getLang, locale, t } from '../i18n';
import { Icon, type IconName } from './Icon';

type Run = (fn: () => Promise<BankData>, okText?: string) => Promise<boolean>;
type MoveKind = 'deposit' | 'loot' | 'adjust' | 'treasury';
/** Miembro elegido en el formulario. */
type Target = { userId: string; name: string; avatar: string | null };

const MAX_AMOUNT = 100_000_000_000;
const HISTORY_PAGE = 25;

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

const KIND: Record<BankTxKind, { icon: IconName; label: string; tone: string }> = {
  deposit: { icon: 'deposit', label: 'Depósito', tone: 'pos' },
  withdraw: { icon: 'withdraw', label: 'Retiro', tone: 'neg' },
  adjust: { icon: 'edit', label: 'Ajuste', tone: 'neutral' },
  transfer: { icon: 'transfer', label: 'Transferencia', tone: 'neutral' },
  loot: { icon: 'loot', label: 'Loot', tone: 'neutral' },
  store: { icon: 'bank', label: 'Guardado en el banco', tone: 'neutral' },
  regear: { icon: 'regear', label: 'Regear en plata', tone: 'gold' },
  loot_tax: { icon: 'coin', label: 'Recargo de loot', tone: 'gold' },
  treasury: { icon: 'bank', label: 'Tesorería', tone: 'gold' },
};

const MOVES: Array<{ id: MoveKind; icon: IconName; label: string; hint: string }> = [
  { id: 'deposit', icon: 'deposit', label: 'Depósito', hint: 'El miembro entregó plata en el juego: se suma a su plata. Es plata que se le debe, no entra en la tesorería.' },
  { id: 'loot', icon: 'loot', label: 'Loot', hint: 'Suma o resta loot al miembro. El loot se paga con items en el juego y no toca la tesorería.' },
  { id: 'adjust', icon: 'edit', label: 'Ajuste', hint: 'Suma o resta plata al miembro. Sus retiros de plata salen de la tesorería.' },
  { id: 'treasury', icon: 'bank', label: 'Tesorería', hint: 'Ingreso o gasto de la plata propia del gremio.' },
];

const QUICK = [100_000, 500_000, 1_000_000, 5_000_000];

/** Avatar del miembro o sus iniciales sobre un color fijo para cada nombre. */
function Avatar({ name, src, size = 32 }: { name: string; src: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken) return <img className="bk-avatar" src={src} alt="" width={size} height={size} loading="lazy" onError={() => setBroken(true)} />;
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  const initials = name.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
  return (
    <span className="bk-avatar bk-initials" style={{ width: size, height: size, background: `hsl(${h} 45% 38%)`, fontSize: size * 0.38 }}>
      {initials}
    </span>
  );
}

/** Carga el banco del servidor y muestra sus secciones. */
export function BankTab({ data }: { data: GuildData }) {
  const guildId = data.guild.id;
  const [bank, setBank] = useState<BankData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<MoveKind>('deposit');
  const [target, setTarget] = useState<Target | null>(null);
  const [historyWho, setHistoryWho] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDetailsElement>(null);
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

  const startMove = (k: MoveKind, who: Target | null) => {
    setKind(k);
    if (who) setTarget(who);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const openSettings = () => {
    setSettingsOpen(true);
    setTimeout(() => settingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  const empty = bank.accounts.length === 0 && bank.history.length === 0;

  return (
    <div className="stack">
      {bank.issues.map((i) => <p key={i} className="notice">{t(i)}</p>)}
      <Hero bank={bank} />
      {empty && <Onboarding bank={bank} onSettings={openSettings} onDeposit={() => startMove('deposit', null)} />}
      <WithdrawalsCard bank={bank} guildId={guildId} run={run} />
      <div className="bk-layout">
        <AccountsCard
          bank={bank}
          onMove={startMove}
          onHistory={(userId) => {
            setHistoryWho(userId);
            historyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
        />
        <div ref={formRef} className="bk-aside">
          <MoveCard bank={bank} guildId={guildId} run={run} kind={kind} setKind={setKind} target={target} setTarget={setTarget} />
        </div>
      </div>
      <div ref={historyRef}>
        <HistoryCard bank={bank} guildId={guildId} who={historyWho} setWho={setHistoryWho} />
      </div>
      <details ref={settingsRef} className="card pt-settings" open={settingsOpen} onToggle={(e) => setSettingsOpen((e.target as HTMLDetailsElement).open)}>
        <summary>
          <strong>{t('Ajustes del banco')}</strong>
          <span className="muted small">
            {' '}· {bank.settings.bankerRoleId ? t('rol de banquero: {role}', { role: data.discord.roles.find((r) => r.id === bank.settings.bankerRoleId)?.name ?? '—' }) : t('sin rol de banquero')}
          </span>
        </summary>
        <div style={{ marginTop: 16 }}>{settings}</div>
      </details>
    </div>
  );
}

// ---------- Resumen ----------

function Hero({ bank }: { bank: BankData }) {
  const { totals } = bank;
  const members = totals.silver + totals.loot;
  // Solo la plata sale de la tesorería; el loot se paga con items.
  const free = totals.treasury - totals.silver;
  const cashPct = members > 0 ? Math.round((Math.max(totals.silver, 0) / members) * 100) : 0;
  return (
    <div className="card bk-hero">
      <div className="bk-hero-main">
        <span className="bk-hero-label">{t('Tesorería del gremio')}</span>
        <div className={`bk-hero-value${totals.treasury < 0 ? ' neg' : ''}`}>
          <span className="bk-coin"><Icon name="coin" /></span>
          {silver(totals.treasury)}
        </div>
        <span className="muted small">
          {bank.pro
            ? t('Plata que ingresa al gremio: el recargo del loot y los ingresos. Con ella se pagan los retiros de plata.')
            : t('Plata que ingresa al gremio. Con ella se pagan los retiros de plata; el loot se paga con items.')}
        </span>
        <span className={`bk-free small${free < 0 ? ' neg' : ''}`} title={t('Tesorería menos la plata que se debe a los miembros')}>
          {free < 0 ? t('Faltan {n} para cubrir toda la plata de los miembros', { n: silver(-free) }) : t('Libre tras cubrir la plata de los miembros: {n}', { n: silver(free) })}
        </span>
      </div>
      <div className="bk-hero-stats">
        <div className="bk-stat">
          <span className="bk-stat-label">{t('Saldos de los miembros')}</span>
          <strong className="bk-stat-value">{short(members)}</strong>
          <div className={`bk-split${members > 0 ? '' : ' bk-split-none'}`} title={t('plata {silver} · loot {loot}', { silver: silver(totals.silver), loot: silver(totals.loot) })}>
            <div className="bk-split-cash" style={{ width: `${cashPct}%` }} />
          </div>
          <span className="muted small">
            <span className="bk-dot cash" />{t('Plata')} {short(totals.silver)} · <span className="bk-dot bank" />{t('Loot')} {short(totals.loot)}
          </span>
        </div>
        <div className={`bk-stat${totals.pendingCount ? ' attention' : ''}`}>
          <span className="bk-stat-label">{t('Retiros por pagar')}</span>
          <strong className="bk-stat-value">{totals.pendingCount}</strong>
          <span className="muted small">
            {totals.pendingCount
              ? [totals.pendingSilver ? `${silver(totals.pendingSilver)} ${t('Plata').toLowerCase()}` : '', totals.pendingLoot ? `${silver(totals.pendingLoot)} ${t('Loot').toLowerCase()}` : ''].filter(Boolean).join(' · ')
              : t('ninguno')}
          </span>
        </div>
        <div className="bk-stat">
          <span className="bk-stat-label">{t('Cuentas')}</span>
          <strong className="bk-stat-value">{bank.accounts.length}</strong>
          <span className="muted small">{t('miembros con saldo')}</span>
        </div>
      </div>
    </div>
  );
}

function Onboarding({ bank, onSettings, onDeposit }: { bank: BankData; onSettings: () => void; onDeposit: () => void }) {
  const steps = [
    {
      n: 1,
      title: t('Elige quién maneja el banco'),
      text: t('Un rol de banquero registra depósitos y paga los retiros. Quien tiene Gestionar servidor ya puede.'),
      done: Boolean(bank.settings.bankerRoleId),
      action: <button className="btn-sm" onClick={onSettings}>{t('Elegir rol')}</button>,
    },
    {
      n: 2,
      title: t('Registra el primer depósito'),
      text: t('Cuando un miembro te entrega plata en el juego, apúntala aquí y queda en su banco.'),
      done: false,
      action: <button className="btn-sm btn-primary" onClick={onDeposit}>{t('Registrar depósito')}</button>,
    },
    {
      n: 3,
      title: t('Los miembros lo usan en Discord'),
      text: t('Ven su saldo, piden retiros y se transfieren plata con /banco.'),
      done: false,
      action: (
        <div className="bk-cmds">
          <code>/banco saldo</code>
          <code>/banco retirar</code>
          <code>/banco transferir</code>
        </div>
      ),
    },
  ];
  return (
    <div className="card bk-onboarding">
      <h2 style={{ margin: 0 }}>{t('Pon en marcha el banco')}</h2>
      <div className="bk-steps">
        {steps.map((s) => (
          <div key={s.n} className={`bk-step${s.done ? ' done' : ''}`}>
            <span className="bk-step-n">{s.done ? <Icon name="check" size={16} /> : s.n}</span>
            <div className="bk-step-body">
              <strong>{s.title}</strong>
              <span className="muted small">{s.text}</span>
              <div>{s.action}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Ajustes ----------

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
              'El bot lleva dos saldos por miembro: <strong>plata</strong> (depósitos, regears y ajustes; sus retiros salen de la tesorería) y <strong>loot</strong> (lo acredita un banquero con <code>/banco loot</code> y se paga con items en el juego). Los miembros ven su saldo con <code>/banco saldo</code>, piden retiros con <code>/banco retirar</code> y se transfieren saldo con <code>/banco transferir</code>.'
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
            ? t('{plan}: el recargo de cada reparto de loot entra solo en la tesorería, los regears se pueden pagar en plata, historial completo y CSV.', { plan: featureTier('bankPro') })
            : t('Con {plan}: el recargo de cada reparto de loot entra solo en la tesorería, los regears se pueden pagar en plata, historial completo y CSV.', { plan: featureTier('bankPro') })}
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

// ---------- Retiros ----------

function WithdrawalsCard({ bank, guildId, run }: { bank: BankData; guildId: string; run: Run }) {
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  if (bank.withdrawals.length === 0) return null;
  return (
    <div className="card stack bk-withdrawals">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Retiros por pagar')}</h2>
        <span className="lt-count">{bank.withdrawals.length}</span>
        <span className="muted small">{t('Entrega la plata o los items en el juego y márcalo como pagado')}</span>
      </div>
      <div className="bk-wd-list">
        {bank.withdrawals.map((w) => (
          <div key={w.id} className="bk-wd">
            <Avatar name={w.name} src={w.avatar} size={36} />
            <div style={{ minWidth: 0 }}>
              <strong className="pt-ellipsis">{w.name}</strong>
              <div className="muted small">
                {fmtDate(w.createdAt, true)}
                {w.messageUrl && (
                  <>
                    {' · '}
                    <a href={w.messageUrl} target="_blank" rel="noopener noreferrer">{t('Mensaje')}</a>
                  </>
                )}
              </div>
            </div>
            <div className="bk-wd-amount">
              <Icon name={w.currency === 'loot' ? 'loot' : 'coin'} size={16} /> {silver(w.amount)}
              {w.currency === 'loot' ? (
                <div className="muted small">{t('Se paga con items')}</div>
              ) : (
                w.amount > bank.totals.treasury && <div className="bk-error small">{t('La tesorería no alcanza')}</div>
              )}
            </div>
            {rejecting === w.id ? (
              <div className="rg-reject bk-wd-reject">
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
            ) : (
              <div className="row bk-wd-actions" style={{ gap: 6 }}>
                <button className="btn-sm btn-ghost pg-cancel" onClick={() => { setReason(''); setRejecting(w.id); }}>{t('Rechazar')}</button>
                <button className="btn-sm btn-primary" onClick={() => void run(() => api.settleWithdrawal(guildId, w.id, 'paid'), t('Retiro pagado'))}>{t('Pagado')}</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Movimiento manual ----------

/** Buscador de miembros: primero los que ya tienen cuenta y luego los del servidor. */
function MemberPicker({ guildId, bank, value, onChange }: { guildId: string; bank: BankData; value: Target | null; onChange: (v: Target | null) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<MemberHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setRemote([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const id = setTimeout(() => {
      api
        .searchMembers(guildId, query)
        .then((r) => !cancelled && setRemote(r.members))
        .catch(() => !cancelled && setRemote([]))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [q, guildId]);

  const options = useMemo(() => {
    const query = q.trim().toLowerCase();
    const known = bank.accounts.filter((a) => !query || a.name.toLowerCase().includes(query)).slice(0, 6);
    const ids = new Set(known.map((a) => a.userId));
    return [
      ...known.map((a) => ({ userId: a.userId, name: a.name, avatar: a.avatar, sub: t('Total {n}', { n: short(a.total) }) })),
      ...remote.filter((m) => !ids.has(m.id)).map((m) => ({ userId: m.id, name: m.name, avatar: m.avatar, sub: `@${m.username}` })),
    ];
  }, [q, bank.accounts, remote]);

  useEffect(() => setActive(0), [options.length]);

  if (value) {
    const acc = bank.accounts.find((a) => a.userId === value.userId);
    return (
      <div className="bk-picked">
        <Avatar name={value.name} src={value.avatar} size={34} />
        <div style={{ minWidth: 0 }}>
          <strong className="pt-ellipsis">{value.name}</strong>
          <div className="muted small">
            {acc ? t('Plata {silver} · Loot {loot}', { silver: silver(acc.silver), loot: silver(acc.loot) }) : t('Sin cuenta todavía')}
          </div>
        </div>
        <button
          className="btn-sm btn-ghost"
          aria-label={t('Cambiar miembro')}
          onClick={() => {
            onChange(null);
            setQ('');
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
        >
          {t('Cambiar')}
        </button>
      </div>
    );
  }

  const choose = (o: (typeof options)[number]) => {
    onChange({ userId: o.userId, name: o.name, avatar: o.avatar });
    setOpen(false);
  };

  return (
    <div className="bk-picker">
      <input
        ref={inputRef}
        value={q}
        placeholder={t('Busca por nombre o pega su ID…')}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && options[active]) {
            e.preventDefault();
            choose(options[active]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
      />
      {open && (options.length > 0 || q.trim().length >= 2) && (
        <div className="bk-picker-menu" role="listbox">
          {options.map((o, i) => (
            <button
              key={o.userId}
              type="button"
              role="option"
              aria-selected={i === active}
              className={`bk-picker-item${i === active ? ' active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(o)}
            >
              <Avatar name={o.name} src={o.avatar} size={26} />
              <span className="pt-ellipsis">{o.name}</span>
              <span className="muted small">{o.sub}</span>
            </button>
          ))}
          {options.length === 0 && <div className="muted small bk-picker-empty">{loading ? t('Buscando…') : t('Nadie con ese nombre en el servidor.')}</div>}
        </div>
      )}
    </div>
  );
}

function MoveCard({
  bank,
  guildId,
  run,
  kind,
  setKind,
  target,
  setTarget,
}: {
  bank: BankData;
  guildId: string;
  run: Run;
  kind: MoveKind;
  setKind: (k: MoveKind) => void;
  target: Target | null;
  setTarget: (t: Target | null) => void;
}) {
  const [sign, setSign] = useState<1 | -1>(1);
  const [amountRaw, setAmountRaw] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (kind === 'deposit') setSign(1);
  }, [kind]);

  const parsed = parseSilverInput(amountRaw);
  const abs = parsed === null ? null : Math.abs(parsed);
  const amount = abs === null ? null : abs * sign;
  const validAmount = abs !== null && abs > 0 && abs <= MAX_AMOUNT;
  const needsMember = kind !== 'treasury';
  const ready = validAmount && (!needsMember || target) && !busy;

  // Vista previa del saldo resultante.
  const acc = target ? bank.accounts.find((a) => a.userId === target.userId) : undefined;
  const cur = { silver: acc?.silver ?? 0, loot: acc?.loot ?? 0 };
  let preview: { rows: Array<{ label: string; from: number; to: number }>; warn?: string } | null = null;
  if (validAmount && amount !== null) {
    if (kind === 'treasury') preview = { rows: [{ label: t('Tesorería'), from: bank.totals.treasury, to: bank.totals.treasury + amount }] };
    else if (target) {
      const field = kind === 'loot' ? 'loot' : 'silver';
      preview = {
        rows: [{ label: kind === 'loot' ? t('Loot') : t('Plata'), from: cur[field], to: cur[field] + amount }],
        warn:
          -amount > cur[field]
            ? kind === 'loot'
              ? t('No tiene tanto loot: el banco rechazará el movimiento.')
              : t('No tiene tanta plata: el banco rechazará el ajuste.')
            : undefined,
      };
    }
  }

  const submit = async () => {
    if (!ready || amount === null) return;
    setBusy(true);
    const label = { deposit: t('Depósito registrado'), loot: t('Loot registrado'), adjust: t('Ajuste registrado'), treasury: t('Movimiento de tesorería registrado') }[kind];
    const ok = await run(() => api.bankMove(guildId, { kind, ...(needsMember ? { userId: target!.userId } : {}), amount, ...(note.trim() ? { note: note.trim() } : {}) }), label);
    setBusy(false);
    if (ok) {
      setAmountRaw('');
      setNote('');
    }
  };

  const move = MOVES.find((m) => m.id === kind)!;
  const submitLabel = validAmount
    ? `${t({ deposit: 'Registrar depósito', loot: sign > 0 ? 'Sumar' : 'Restar', adjust: sign > 0 ? 'Sumar' : 'Restar', treasury: sign > 0 ? 'Registrar ingreso' : 'Registrar gasto' }[kind])} · ${silver(abs!)}`
    : t('Registrar');

  return (
    <div className="card stack bk-move">
      <h2 style={{ margin: 0 }}>{t('Registrar un movimiento')}</h2>
      <div className="bk-seg" role="tablist">
        {MOVES.map((m) => (
          <button key={m.id} type="button" role="tab" aria-selected={kind === m.id} className={kind === m.id ? 'active' : ''} onClick={() => setKind(m.id)}>
            <Icon name={m.icon} size={16} /> {t(m.label)}
          </button>
        ))}
      </div>
      <p className="muted small" style={{ margin: 0 }}>{t(move.hint)}</p>

      {needsMember && (
        <label className="field">
          {t('Miembro')}
          <MemberPicker guildId={guildId} bank={bank} value={target} onChange={setTarget} />
        </label>
      )}

      <div className="field">
        <span>{t('Cantidad')}</span>
        <div className="bk-amount">
          {kind !== 'deposit' && (
            <div className="bk-sign">
              <button type="button" className={sign > 0 ? 'active pos' : ''} onClick={() => setSign(1)} title={kind === 'treasury' ? t('Ingreso') : t('Sumar')}>
                ＋
              </button>
              <button type="button" className={sign < 0 ? 'active neg' : ''} onClick={() => setSign(-1)} title={kind === 'treasury' ? t('Gasto') : t('Restar')}>
                −
              </button>
            </div>
          )}
          <div className="bk-amount-input">
            <span className="bk-coin"><Icon name="coin" /></span>
            <input
              value={amountRaw}
              inputMode="decimal"
              onChange={(e) => {
                const v = e.target.value;
                // Un signo escrito a mano mueve el selector y se quita del campo.
                if (kind !== 'deposit' && /^[+-]/.test(v)) {
                  setSign(v.startsWith('-') ? -1 : 1);
                  setAmountRaw(v.slice(1));
                } else setAmountRaw(v);
              }}
              onKeyDown={(e) => e.key === 'Enter' && void submit()}
              placeholder={t('2500000, 2,5m, 800k…')}
            />
          </div>
        </div>
        <div className="bk-quick">
          {QUICK.map((n) => (
            <button key={n} type="button" className="btn-sm btn-ghost" onClick={() => setAmountRaw(String((abs ?? 0) + n))}>
              +{short(n)}
            </button>
          ))}
          {amountRaw && <button type="button" className="btn-sm btn-ghost" onClick={() => setAmountRaw('')}>{t('Borrar')}</button>}
        </div>
        {amountRaw && !validAmount && <span className="bk-error small">{t('No entiendo esa cantidad. Escríbela como 2500000, 2,5m o 800k.')}</span>}
      </div>

      <label className="field">
        {t('Nota (opcional)')}
        <input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder={t('Se guarda en el historial')} />
      </label>

      {preview && (
        <div className={`bk-preview${preview.warn ? ' warn' : ''}`}>
          {preview.rows.map((r) => (
            <div key={r.label} className="bk-preview-row">
              <span className="muted">{r.label}</span>
              <span>{silver(r.from)}</span>
              <span className="muted">→</span>
              <strong className={r.to > r.from ? 'up' : r.to < r.from ? 'down' : ''}>{silver(r.to)}</strong>
            </div>
          ))}
          {preview.warn && <div className="small">{preview.warn}</div>}
        </div>
      )}

      <button className={`btn-primary bk-submit${sign < 0 && kind !== 'deposit' ? ' danger' : ''}`} disabled={!ready} onClick={() => void submit()}>
        {busy ? t('Guardando…') : submitLabel}
      </button>
    </div>
  );
}

// ---------- Saldos ----------

const barPct = (n: number, top: number) => (n > 0 ? Math.max(2, Math.round((n / top) * 100)) : 0);

function AccountsCard({ bank, onMove, onHistory }: { bank: BankData; onMove: (k: MoveKind, who: Target) => void; onHistory: (userId: string) => void }) {
  const [q, setQ] = useState('');
  const rows = bank.accounts.filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase()));
  const top = Math.max(1, ...bank.accounts.map((a) => a.total));
  return (
    <div className="card stack bk-accounts">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Saldos')}</h2>
        {bank.accounts.length > 6 && <input className="bk-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Buscar miembro')} />}
      </div>
      {bank.accounts.length === 0 ? (
        <div className="pt-empty">
          <Icon name="bank" size={28} />
          <strong>{t('Nadie tiene saldo todavía')}</strong>
          <span className="muted small">{t('Registra un depósito o un ajuste para empezar.')}</span>
        </div>
      ) : (
        <div className="bk-list" role="table">
          <div className="bk-acc bk-acc-head muted small" role="row">
            <span />
            <span>
              {t('Miembro')} · <span className="bk-dot cash" />{t('Plata')} <span className="bk-dot bank" />{t('Loot')}
            </span>
            <span className="num">{t('Total')}</span>
            <span />
          </div>
          {rows.map((a) => {
            const who = { userId: a.userId, name: a.name, avatar: a.avatar };
            return (
              <div key={a.userId} className="bk-acc" role="row">
                <span className={`bk-rank${a.rank <= 3 ? ' top' : ''}`}>{a.rank}</span>
                <div className="bk-who">
                  <Avatar name={a.name} src={a.avatar} size={30} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <span className="pt-ellipsis bk-name">{a.name}</span>
                    <div className="bk-bar" title={t('plata {silver} · loot {loot}', { silver: silver(a.silver), loot: silver(a.loot) })}>
                      <div className="cash" style={{ width: `${barPct(a.silver, top)}%` }} />
                      <div className="bank" style={{ width: `${barPct(a.loot, top)}%` }} />
                    </div>
                    <span className="muted small bk-parts">
                      <span><span className="bk-dot cash" />{silver(a.silver)}</span> <span><span className="bk-dot bank" />{silver(a.loot)}</span>
                    </span>
                  </div>
                </div>
                <strong className="num bk-total">{silver(a.total)}</strong>
                <div className="bk-acc-actions">
                  <button className="btn-sm btn-ghost" title={t('Registrar depósito')} onClick={() => onMove('deposit', who)}><Icon name="deposit" size={16} /></button>
                  <button className="btn-sm btn-ghost" title={t('Registrar loot')} onClick={() => onMove('loot', who)}><Icon name="loot" size={16} /></button>
                  <button className="btn-sm btn-ghost" title={t('Ajustar plata')} onClick={() => onMove('adjust', who)}><Icon name="edit" size={16} /></button>
                  <button className="btn-sm btn-ghost" title={t('Ver movimientos')} onClick={() => onHistory(a.userId)}><Icon name="history" size={16} /></button>
                </div>
              </div>
            );
          })}
          {rows.length === 0 && <p className="muted small">{t('Nadie con ese nombre.')}</p>}
        </div>
      )}
    </div>
  );
}

// ---------- Historial ----------

function dayLabel(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, today)) return t('Hoy');
  if (same(d, yesterday)) return t('Ayer');
  return d.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
}

function HistoryCard({ bank, guildId, who, setWho }: { bank: BankData; guildId: string; who: string; setWho: (v: string) => void }) {
  const [kind, setKind] = useState<'' | BankTxKind>('');
  const [limit, setLimit] = useState(HISTORY_PAGE);
  useEffect(() => setLimit(HISTORY_PAGE), [who, kind]);
  const filtered = useMemo(
    () => bank.history.filter((h) => (!who || h.deltas.some((d) => d.userId === who)) && (!kind || h.kind === kind)),
    [bank.history, who, kind]
  );
  const list = filtered.slice(0, limit);
  const groups: Array<{ day: string; items: typeof list }> = [];
  for (const h of list) {
    const day = dayLabel(h.at);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(h);
    else groups.push({ day, items: [h] });
  }
  const range = bank.historyDays ? t('últimos {n} días', { n: bank.historyDays }) : t('todo el historial');
  const sign = (n: number) => `${n > 0 ? '+' : ''}${silver(n)}`;
  const time = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Historial')}</h2>
        <span className="muted small">{range}</span>
        <div className="bk-filters">
          <select value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">{t('Todos los miembros')}</option>
            {bank.accounts.map((a) => (
              <option key={a.userId} value={a.userId}>{a.name}</option>
            ))}
          </select>
          <select value={kind} onChange={(e) => setKind(e.target.value as '' | BankTxKind)}>
            <option value="">{t('Todos los tipos')}</option>
            {(Object.keys(KIND) as BankTxKind[]).map((k) => (
              <option key={k} value={k}>{t(KIND[k].label)}</option>
            ))}
          </select>
          {bank.pro ? (
            <a className="btn btn-sm" href={api.bankCsvUrl(guildId)} download>{t('Exportar CSV')}</a>
          ) : (
            <span className="badge" title={t('El historial completo y el CSV están disponibles desde {plan}', { plan: featureTier('bankPro') })}>CSV</span>
          )}
        </div>
      </div>
      {filtered.length === 0 ? (
        <div className="pt-empty">
          <Icon name="history" size={28} />
          <span className="muted small">{who || kind ? t('Ningún movimiento con estos filtros.') : t('Sin movimientos.')}</span>
        </div>
      ) : (
        <div className="bk-timeline">
          {groups.map((g) => (
            <section key={g.day}>
              <div className="bk-day">{g.day}</div>
              {g.items.map((h) => (
                <div key={h.id} className="bk-event" title={fmtDate(h.at, true)}>
                  <span className={`bk-event-icon ${KIND[h.kind].tone}`}><Icon name={KIND[h.kind].icon} /></span>
                  <div style={{ minWidth: 0 }}>
                    <div>
                      <strong>{t(KIND[h.kind].label)}</strong>
                      <span className="muted small"> · {time(h.at)}{h.byName ? ` · ${t('por {name}', { name: h.byName })}` : ''}</span>
                    </div>
                    {h.note && <div className="muted small bk-note">«{h.note}»</div>}
                    <div className="pt-entries">
                      {h.deltas.map((d) => (
                        <span key={d.userId}>
                          {d.name}{' '}
                          {d.silver === 0 && d.loot === 0 ? (
                            <span className="muted">—</span>
                          ) : (
                            <>
                              {d.silver !== 0 && <span className={`pt-delta ${d.silver > 0 ? 'pos' : 'neg'}`}>{sign(d.silver)}</span>}
                              {d.silver !== 0 && d.loot !== 0 && ' '}
                              {d.loot !== 0 && <span className={`pt-delta ${d.loot > 0 ? 'pos' : 'neg'}`}>{sign(d.loot)}</span>}
                            </>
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
            </section>
          ))}
          {filtered.length > limit && (
            <button className="btn-sm bk-more" onClick={() => setLimit((n) => n + HISTORY_PAGE)}>
              {t('Ver más ({n} restantes)', { n: filtered.length - limit })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
