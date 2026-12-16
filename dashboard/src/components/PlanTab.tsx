/**
 * Pestaña "Plan" del panel: plan del servidor (Aprendiz, Adepto, Maestro o Anciano), compra
 * (Mercado Pago en Colombia, Polar en el resto del mundo), canje de códigos e historial.
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import {
  EVENT_LABELS,
  fmtDate,
  money,
  PAID_TIERS,
  TIER_INFO,
  tierLabel,
  type GuildData,
  type PaidTier,
  type PaymentMethod,
  type PlanTier,
  type PremiumPackage,
} from '../types';
import type { Save } from './GuildPanel';
import { useToast } from './Toast';
import { getLang, t } from '../i18n';

const SOURCE_LABEL = { manual: 'Plan concedido', code: 'Código canjeado', payment: 'Plan pagado', trial: 'Prueba gratuita' } as const;

const METHOD_KEY = 'massup-pay-method';

const ALL_TIERS: PlanTier[] = ['free', ...PAID_TIERS];

/** Nivel de tier de Albion que representa cada plan en su insignia. */
const TIER_LEVEL: Record<PlanTier, string> = { free: 'T3', adept: 'T4', master: 'T6', elder: 'T8' };

/** Insignia inclinada con el tier del plan, en el color del plan. */
function TierBadge({ tier, big = false }: { tier: PlanTier; big?: boolean }) {
  return (
    <span className={`f-tier-badge tier-${tier}${big ? ' pl-badge-big' : ''}`} aria-hidden>
      <span>{TIER_LEVEL[tier]}</span>
    </span>
  );
}

/** Textos de cada pasarela: botón del selector y nota bajo los paquetes. */
const METHOD_INFO: Record<PaymentMethod['id'], { tab: string; note: string }> = {
  mercadopago: {
    tab: '🇨🇴 Colombia · Mercado Pago',
    note: 'Pago único en pesos colombianos con tarjeta, PSE, Efecty o saldo de Mercado Pago. Sin renovación automática: te avisamos antes de que venza.',
  },
  polar: {
    tab: '🌎 Internacional · Tarjeta',
    note: 'Pago único en dólares con tarjeta de débito o crédito de cualquier país, a través de Polar (incluye los impuestos de tu país). Sin renovación automática: te avisamos antes de que venza.',
  },
};

/** Frase y puntos fuertes de cada plan, para las tarjetas del selector. */
const TIER_PITCH: Record<PlanTier, { tagline: string; points: string[] }> = {
  free: {
    tagline: 'Todo lo básico, para siempre y sin tarjeta.',
    points: ['2 pings a la vez y 3 tipos de contenido', 'Tickets, puntos, loot, regear y banco', 'Killboard de 1 gremio y alertas'],
  },
  adept: {
    tagline: 'Tu marca, sin el pie de MassUp y más espacio.',
    points: ['Marca y logo del gremio', 'Sin «Creado con MassUp»', '5 pings y 8 tipos de contenido', 'Log del loot logger y transcripción HTML'],
  },
  master: {
    tagline: 'Todas las herramientas para tu gremio.',
    points: ['15 pings y los 16 tipos de contenido de Albion', 'Temporadas de ranking y top 25', 'Killboard de 3 gremios con batallas', 'Regear en plata e historial completo'],
  },
  elder: {
    tagline: 'Los límites más altos, para gremios grandes y alianzas.',
    points: ['Todo lo de Maestro', '25 pings y 25 tipos de contenido', 'Killboard de 6 gremios', '10 reglas de roles de Albion', '10 paneles y 15 tipos de ticket'],
  },
};

/**
 * Pasarela que se muestra primero: la última que eligió el usuario o, si no, Mercado Pago para quien
 * parece estar en Colombia (zona horaria de Bogotá o navegador es-CO) y Polar (internacional) para los demás.
 */
function preferredMethod(methods: PaymentMethod[]): PaymentMethod['id'] | null {
  if (!methods.length) return null;
  const ids = methods.map((m) => m.id);
  try {
    const stored = localStorage.getItem(METHOD_KEY) as PaymentMethod['id'] | null;
    if (stored && ids.includes(stored)) return stored;
  } catch {
    // Sin almacenamiento.
  }
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const colombia = tz === 'America/Bogota' || (navigator.languages ?? [navigator.language]).some((l) => /-co$/i.test(l));
  const wanted: PaymentMethod['id'][] = colombia ? ['mercadopago'] : ['polar'];
  return wanted.find((id) => ids.includes(id)) ?? ids[0];
}

/**
 * Muestra el plan del servidor y permite comprar o canjear un plan.
 * Si la URL trae ?pago=<orden> (vuelta desde Mercado Pago o Polar), consulta la orden hasta que se resuelva.
 */
export function PlanTab({ data, save }: { data: GuildData; save: Save }) {
  const { plan } = data;
  const paid = plan.tier !== 'free';
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const [returning, setReturning] = useState<'waiting' | 'paid' | 'rejected' | 'pending' | null>(null);
  const methods = plan.payments?.methods ?? [];
  const [method, setMethod] = useState<PaymentMethod['id'] | null>(() => preferredMethod(methods));
  // Plan que se está mirando para comprar: el que ya se tiene por tiempo o, si no, Maestro.
  const [selected, setSelected] = useState<PaidTier>(plan.timedTier ?? 'master');
  const buyRef = useRef<HTMLHeadingElement>(null);
  // Elige un plan; desde la tabla, además, baja hasta sus paquetes.
  const pick = (tier: PaidTier, scroll = false) => {
    setSelected(tier);
    if (scroll) requestAnimationFrame(() => buyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const current = methods.find((m) => m.id === method) ?? methods[0];
  const currency = current?.currency ?? 'COP';
  const priceOf = (p: PremiumPackage) => (currency === 'USD' ? p.priceUsd : p.priceCop);
  const toast = useToast();
  const lifetime = Boolean(plan.timed && !plan.timed.until);
  const offer = plan.payments?.tiers.find((o) => o.tier === selected);
  const packages = offer?.packages ?? [];

  // Al volver de la pasarela la orden puede seguir sin confirmar: el webhook llega servidor a
  // servidor y tarda unos segundos. Se consulta cada 3 s durante unos 2 min; si no se resuelve,
  // se muestra como pendiente (con PSE o Efecty la confirmación puede tardar más).
  useEffect(() => {
    const invoice = new URLSearchParams(window.location.search).get('pago');
    if (!invoice) return;
    // Quita ?pago= de la URL para que recargar la página no repita la espera.
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    setReturning('waiting');
    let tries = 0;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      tries++;
      const r = await api.order(data.guild.id, invoice).catch(() => null);
      if (r?.status === 'paid') {
        setReturning('paid');
        void save(() => api.guild(data.guild.id), t('¡Pago aprobado! Plan activado'));
        return;
      }
      if (r?.status === 'rejected' || r?.status === 'reversed') return setReturning('rejected');
      if (tries >= 40) return setReturning('pending');
      setTimeout(() => void tick(), 3000);
    };
    void tick();
    return () => {
      stop = true;
    };
    // Solo al montar: la URL de vuelta se procesa una vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chooseMethod = (id: PaymentMethod['id']) => {
    setMethod(id);
    try {
      localStorage.setItem(METHOD_KEY, id);
    } catch {
      // Sin almacenamiento: solo dura esta visita.
    }
  };

  const buy = async (pkg: PremiumPackage) => {
    if (!current) return;
    setPaying(pkg.id);
    try {
      const { url } = await api.checkout(data.guild.id, selected, pkg.id, current.id, getLang());
      // El pago se hace en la web de la pasarela; al terminar vuelve al panel con ?pago=<orden>.
      window.location.assign(url);
    } catch (e) {
      toast(t((e as Error).message), true);
      setPaying(null);
    }
  };

  const trial = async () => {
    setBusy(true);
    await save(() => api.startTrial(data.guild.id), t('Prueba activada: ¡{n} días de {plan}!', { n: plan.trial.days, plan: tierLabel('master') }));
    setBusy(false);
  };

  const redeem = async () => {
    setBusy(true);
    const ok = await save(() => api.redeem(data.guild.id, code.trim()), t('Código canjeado: ¡plan activado!'));
    setBusy(false);
    if (ok) setCode('');
  };

  const until = plan.timed?.until ?? plan.subscription?.endsAt ?? null;
  const daysLeft = until ? Math.max(0, Math.ceil((until - Date.now()) / 86_400_000)) : null;
  // Precio mensual equivalente: pesos sin decimales, dólares con dos.
  const monthly = (p: PremiumPackage) => {
    const m = priceOf(p) / (p.days / 30);
    return currency === 'USD' ? Math.round(m * 100) / 100 : Math.round(m);
  };
  const base = packages.find((p) => p.days <= 31);
  const saving = (p: PremiumPackage) => (base && p.days > 31 ? Math.round((1 - monthly(p) / priceOf(base)) * 100) : 0);
  const best = packages.reduce<PremiumPackage | null>((a, p) => (!a || saving(p) > saving(a) ? p : a), null);
  const monthOf = (tier: PaidTier) => {
    const p = plan.payments?.tiers.find((o) => o.tier === tier)?.packages.find((x) => x.days <= 31);
    return p ? money(priceOf(p), currency) : null;
  };
  // Lo que queda se redondea hacia arriba (como el contador de arriba) y lo convertido hacia abajo.
  const daysText = (n: number) => (n === 1 ? t('1 día') : t('{n} días', { n }));

  return (
    <div className="stack">
      <div className={`card pl-hero${paid ? ' premium' : ''}`}>
        <div className="pl-hero-icon"><TierBadge tier={plan.tier} big /></div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="muted small">{t('Tu plan')}</div>
          <h2 style={{ margin: '2px 0 4px' }}>{t(TIER_INFO[plan.tier].name)}</h2>
          <div className="muted small">
            {paid
              ? plan.subscription && !plan.subscription.endsAt
                ? t('💳 Suscripción de Discord activa: se renueva sola.')
                : lifetime
                  ? `🎟️ ${t(SOURCE_LABEL[plan.timed!.source])} · ${t('de por vida')}`
                  : `${plan.timed ? `🎟️ ${t(SOURCE_LABEL[plan.timed.source])}` : t('💳 Suscripción cancelada')} · ${t('hasta el {date}', { date: until ? fmtDate(until) : '—' })}`
              : t('Todo lo básico, para siempre y sin tarjeta.')}
          </div>
        </div>
        {paid && daysLeft !== null && !lifetime && !(plan.subscription && !plan.subscription.endsAt) && (
          <div className={`pl-days${daysLeft <= 5 ? ' low' : ''}`}>
            <div className="pl-days-value">{daysLeft}</div>
            <div className="small">{daysLeft === 1 ? t('día') : t('días')}</div>
          </div>
        )}
      </div>

      {plan.subscription && (
        <p className="muted small" style={{ margin: 0 }}>
          {t('La suscripción de Discord la gestiona quien la paga en Discord → Ajustes de usuario → Suscripciones.')}
        </p>
      )}

      {returning && (
        <p className="notice">
          {returning === 'waiting' && t('⏳ Esperando la confirmación del pago… Puede tardar unos segundos.')}
          {returning === 'paid' && t('✅ Pago aprobado. Tu plan ya está activo.')}
          {returning === 'rejected' && t('❌ El pago no se aprobó. No se te cobró; puedes intentarlo de nuevo.')}
          {returning === 'pending' &&
            t('⏳ El pago sigue pendiente (por ejemplo, PSE, Efecty o una revisión del banco). Cuando se confirme, el plan se activa solo.')}
        </p>
      )}

      {!paid && plan.trial.available && (
        <div className="card pl-trial">
          <div style={{ fontSize: '2rem' }}>🎁</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ margin: 0 }}>{t('Prueba {plan} {n} días gratis', { plan: tierLabel('master'), n: plan.trial.days })}</h2>
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              {t('Únete al servidor de soporte de MassUp y actívala. Una por servidor; al terminar vuelves a Aprendiz sin perder nada.')}
            </p>
          </div>
          <div className="row">
            <a className="btn btn-sm" href={plan.trial.supportUrl} target="_blank" rel="noopener">{t('1. Unirme al soporte')}</a>
            <button className="btn-primary btn-sm" disabled={busy} onClick={() => void trial()}>{t('2. Activar la prueba')}</button>
          </div>
        </div>
      )}

      <div className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2 style={{ margin: 0 }}>{t('Planes')}</h2>
          {current?.test && <span className="badge">{t('Modo prueba')}</span>}
        </div>
        <p className="muted small" style={{ margin: 0 }}>{t('Lo básico siempre es gratis. Los planes de pago añaden marca propia, más espacio y herramientas avanzadas.')}</p>
        {methods.length > 1 && !lifetime && (
          <div className="segmented pl-methods" role="tablist" aria-label={t('Forma de pago')}>
            {methods.map((m) => (
              <button key={m.id} role="tab" aria-selected={m.id === current?.id} className={m.id === current?.id ? 'active' : ''} onClick={() => chooseMethod(m.id)}>
                {t(METHOD_INFO[m.id].tab)}
              </button>
            ))}
          </div>
        )}
        <div className="pl-tiers">
          {ALL_TIERS.map((tier, rank) => {
            const isPaid = tier !== 'free';
            const isCurrent = plan.tier === tier;
            const pickable = isPaid && Boolean(plan.payments) && !lifetime;
            const isSelected = pickable && selected === tier;
            const price = isPaid ? monthOf(tier as PaidTier) : null;
            // Un <div> con rol de botón: un <button> centra su contenido y descuadra la tarjeta.
            return (
              <div
                key={tier}
                role={pickable ? 'button' : undefined}
                tabIndex={pickable ? 0 : undefined}
                className={`pl-tier tier-${tier}${pickable ? ' pickable' : ''}${tier === 'master' ? ' popular' : ''}${isSelected ? ' selected' : ''}${isCurrent ? ' current' : ''}`}
                aria-pressed={pickable ? isSelected : undefined}
                onClick={pickable ? () => pick(tier as PaidTier) : undefined}
                onKeyDown={
                  pickable
                    ? (e) => {
                        if (e.key !== 'Enter' && e.key !== ' ') return;
                        e.preventDefault();
                        pick(tier as PaidTier);
                      }
                    : undefined
                }
              >
                {tier === 'master' && <span className="pl-ribbon">{t('⭐ Más elegido')}</span>}
                <div className="pl-tier-head">
                  <TierBadge tier={tier} />
                  <div className="pl-tier-title">
                    <span className="pl-tier-name">{t(TIER_INFO[tier].name)}</span>
                    <span className="pl-tier-sub">
                      <span className="pl-pips" title={t('Nivel {n} de 4', { n: rank + 1 })}>
                        {ALL_TIERS.map((_, i) => (
                          <i key={i} className={i <= rank ? 'on' : ''} />
                        ))}
                      </span>
                      {isCurrent && <span className="pl-current">{t('tu plan')}</span>}
                    </span>
                  </div>
                </div>
                <div className="pl-tier-price">
                  {isPaid ? (
                    price ? (
                      <>
                        {price}
                        <small>{t(' /mes')}</small>
                      </>
                    ) : (
                      '—'
                    )
                  ) : (
                    <>
                      {t('Gratis')}
                      <small>{t(' para siempre')}</small>
                    </>
                  )}
                </div>
                <p className="pl-tier-tagline">{t(TIER_PITCH[tier].tagline)}</p>
                <ul className="pl-tier-points">
                  {TIER_PITCH[tier].points.map((pt) => (
                    <li key={pt}>{t(pt)}</li>
                  ))}
                </ul>
                <span className="pl-tier-cta">
                  {pickable
                    ? isSelected
                      ? t('✓ Elegido')
                      : isCurrent
                        ? t('Añadir tiempo')
                        : t('Elegir {plan}', { plan: t(TIER_INFO[tier].name) })
                    : isCurrent
                      ? t('Tu plan actual')
                      : t('Incluido siempre')}
                </span>
              </div>
            );
          })}
        </div>

        {plan.payments &&
          (lifetime ? (
            <p className="muted" style={{ margin: 0 }}>{t('Este servidor ya tiene {plan} de por vida.', { plan: tierLabel(plan.timedTier ?? 'master') })}</p>
          ) : (
            <>
              <h3 ref={buyRef} style={{ margin: '6px 0 0', scrollMarginTop: 80 }}>
                {plan.timedTier === selected ? t('Añadir tiempo de {plan}', { plan: tierLabel(selected) }) : t('Pasar a {plan}', { plan: tierLabel(selected) })}
              </h3>
              {offer?.change && (
                <p className="notice" style={{ margin: 0 }}>
                  {t('🔄 Al pagar, tus {days} de {from} se convierten en {converted} de {to} (mismo valor), y se suman los días que compres.', {
                    days: daysText(Math.ceil(offer.change.remainingDays)),
                    from: tierLabel(offer.change.from),
                    converted: daysText(Math.floor(offer.change.convertedDays)),
                    to: tierLabel(selected),
                  })}
                </p>
              )}
              <div className="pl-packages">
                {packages.map((p) => (
                  <div key={p.id} className={`pl-package${best && saving(best) > 0 && best.id === p.id ? ' best' : ''}`}>
                    {best && saving(best) > 0 && best.id === p.id && <span className="pl-best">{t('Mejor precio')}</span>}
                    <strong>{t(p.label)}</strong>
                    <div className="pl-price">{money(priceOf(p), currency)}</div>
                    <div className="muted small">
                      {p.days > 31 ? t('{price} al mes', { price: money(monthly(p), currency) }) : t('{n} días', { n: p.days })}
                      {saving(p) > 0 && <span className="pl-save">{t(' · ahorras {n} %', { n: saving(p) })}</span>}
                    </div>
                    <button className={p.id === best?.id ? 'btn-primary' : ''} disabled={paying !== null} onClick={() => void buy(p)}>
                      {paying === p.id ? t('Abriendo…') : t('Pagar')}
                    </button>
                  </div>
                ))}
              </div>
              <p className="muted small" style={{ margin: 0 }}>
                {current && t(METHOD_INFO[current.id].note)}
              </p>
            </>
          ))}
      </div>

      {plan.storeUrl && !plan.subscription && (
        <div className="row">
          <a className="btn btn-primary" href={plan.storeUrl} target="_blank" rel="noopener">{t('💎 Suscribirse a {plan} con Discord', { plan: tierLabel('master') })}</a>
          <span className="muted small" dangerouslySetInnerHTML={{ __html: t('El pago lo gestiona Discord. También puedes usar <code>/plan</code> en tu servidor.') }} />
        </div>
      )}

      <div className="card stack">
        <h2 style={{ margin: 0 }}>{t('Comparar planes')}</h2>
        <div className="pl-compare" role="table">
          <div className="pl-compare-row pl-compare-head" role="row">
            <span role="columnheader" />
            {ALL_TIERS.map((tier) => {
              const price = tier === 'free' ? t('Gratis') : monthOf(tier as PaidTier);
              return (
                <span key={tier} role="columnheader" className={`pl-col tier-${tier}${plan.tier === tier ? ' is-current' : ''}`}>
                  <TierBadge tier={tier} />
                  <strong>{t(TIER_INFO[tier].name)}</strong>
                  {price && <small>{tier === 'free' ? price : `${price}${t(' /mes')}`}</small>}
                  {plan.tier === tier && <em>{t('tu plan')}</em>}
                </span>
              );
            })}
          </div>
          {COMPARE.map((group) => (
            <div key={group.title} className="pl-compare-group" role="rowgroup">
              <div className="pl-compare-group-title" role="row">
                <span role="rowheader">{group.icon} {t(group.title)}</span>
              </div>
              {group.rows.map(([feature, ...values]) => (
                <div key={feature} className="pl-compare-row" role="row">
                  <span role="rowheader">{t(feature)}</span>
                  {values.map((v, i) => {
                    const tier = ALL_TIERS[i];
                    return (
                      <span key={tier} role="cell" className={`pl-col tier-${tier}${plan.tier === tier ? ' is-current' : ''}`} data-tier={`${TIER_LEVEL[tier]} · ${t(TIER_INFO[tier].name)}`}>
                        {v === '✓' ? (
                          <span className="pl-yes" aria-label={t('Incluido')}>✓</span>
                        ) : v === '—' ? (
                          <span className="pl-no" aria-label={t('No incluido')}>—</span>
                        ) : (
                          <span className={i > 0 && values[i - 1] !== v ? 'pl-up' : ''}>{t(v)}</span>
                        )}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
          {plan.payments && !lifetime && (
            <div className="pl-compare-row pl-compare-foot" role="row">
              <span role="rowheader" />
              {ALL_TIERS.map((tier) => (
                <span key={tier} role="cell" className={`pl-col tier-${tier}${plan.tier === tier ? ' is-current' : ''}`}>
                  {tier === 'free' ? (
                    <span className="muted small">{t('Incluido siempre')}</span>
                  ) : (
                    <button className={`btn-sm${tier === 'master' ? ' btn-primary' : ''}`} onClick={() => pick(tier as PaidTier, true)}>
                      {plan.timedTier === tier ? t('Añadir tiempo') : t('Elegir {plan}', { plan: t(TIER_INFO[tier].name) })}
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card stack">
        <h2 style={{ margin: 0 }}>{t('🎟️ Canjear un código')}</h2>
        <div className="row">
          <input
            value={code}
            placeholder="MASS-XXXX-XXXX"
            maxLength={32}
            style={{ maxWidth: 260, fontFamily: 'monospace', textTransform: 'uppercase' }}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && code.trim().length >= 8 && !busy && void redeem()}
          />
          <button className="btn-primary" disabled={code.trim().length < 8 || busy} onClick={() => void redeem()}>
            {t('Canjear')}
          </button>
          <span className="muted small">{t('Se suma al tiempo que ya tengas.')}</span>
        </div>
      </div>

      {plan.history.length > 0 && (
        <div className="card stack">
          <h2 style={{ margin: 0 }}>{t('Historial')}</h2>
          <div className="pt-timeline">
            {plan.history.map((e, i) => (
              <div key={i} className="pt-event">
                <span className="pt-event-icon">{EVENT_ICON[e.type] ?? '•'}</span>
                <div style={{ minWidth: 0 }}>
                  <strong>{t(EVENT_LABELS[e.type])}</strong>
                  {e.tier && <span className="muted"> · {tierLabel(e.tier)}</span>}
                  {e.days !== undefined && e.type !== 'revoke' && <span className="muted"> · {e.days === null ? t('de por vida') : t('{n} días', { n: e.days })}</span>}
                  {e.code && <span className="muted small"> · {e.code}</span>}
                  <div className="muted small">{fmtDate(e.at, true)}</div>
                </div>
                <span />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Comparación de planes por grupos: Aprendiz, Adepto, Maestro y Anciano. Tiene que coincidir con PLAN_LIMITS de src/utils/plans.ts.
type CompareRow = [string, string, string, string, string];
const COMPARE: Array<{ icon: string; title: string; rows: CompareRow[] }> = [
  {
    icon: '📣',
    title: 'Pings y contenidos',
    rows: [
      ['Pings abiertos a la vez', '2', '5', '15', '25'],
      ['Tipos de contenido', '3', '8', '16 (todos los de Albion)', '25 (con variantes)'],
      ['Panel de Callers y alertas', '2 alertas guardadas', 'Estilo propio, 5 alertas', 'Estilo propio, 15 alertas', 'Estilo propio, 25 alertas'],
      ['Canal de publicación de las alertas', 'General', 'General y por tipo', 'General y por tipo', 'General y por tipo'],
    ],
  },
  {
    icon: '🎨',
    title: 'Marca',
    rows: [
      ['Marca propia: nombre, siglas, lema, color y logo', '—', '✓', '✓', '✓'],
      ['Pings sin «Creado con MassUp»', '—', '✓', '✓', '✓'],
    ],
  },
  {
    icon: '🏰',
    title: 'Gremio',
    rows: [
      ['Ranking de puntos', 'Top 10', 'Top 15', 'Top 25, temporadas y ajustes', 'Top 25, temporadas y ajustes'],
      ['Tickets', '1 panel, 2 tipos', '2 paneles, 5 tipos, HTML', '5 paneles, 10 tipos, HTML', '10 paneles, 15 tipos, HTML'],
      ['Roles por gremio o alianza', '1 regla, una vez al día', '2 reglas, cada 6 h', '5 reglas, cada hora', '10 reglas, cada hora'],
      ['Ficha de Albion con gremios anteriores', '—', '✓', '✓', '✓'],
    ],
  },
  {
    icon: '💰',
    title: 'Economía',
    rows: [
      ['Reparto de loot', 'A partes iguales, 7 días de historial', '+ loot logger, historial y CSV', '+ loot logger, historial y CSV', '+ loot logger, historial y CSV'],
      ['Regear', '7 días de historial', '90 días de historial', 'Historial completo, CSV y avisos', 'Historial completo, CSV y avisos'],
      ['Banco del gremio', '7 días de historial', '90 días de historial', '+ regear en plata, historial y CSV', '+ regear en plata, historial y CSV'],
    ],
  },
  {
    icon: '💀',
    title: 'Killboard',
    rows: [['Gremios en el killboard', '1 gremio', '1 gremio', '3 gremios, batallas y resumen', '6 gremios, batallas y resumen']],
  },
];

const EVENT_ICON: Partial<Record<keyof typeof EVENT_LABELS, string>> = {
  payment: '💳',
  payment_reversed: '↩️',
  grant: '🎁',
  extend: '➕',
  revoke: '⛔',
  code_redeemed: '🎟️',
  subscription_started: '💜',
  subscription_updated: '💜',
  subscription_ended: '⏹️',
  expired: '⌛',
  trial: '🎁',
};
