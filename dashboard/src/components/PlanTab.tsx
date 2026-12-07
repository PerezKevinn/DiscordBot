/**
 * Pestaña "Plan" del panel: estado del Premium, compra con Mercado Pago, canje de códigos e historial.
 */
import { useEffect, useState } from 'react';
import { api } from '../api';
import { cop, EVENT_LABELS, fmtDate, type GuildData, type PremiumPackage } from '../types';
import type { Save } from './GuildPanel';
import { useToast } from './Toast';
import { t } from '../i18n';

const SOURCE_LABEL = { manual: 'Premium concedido', code: 'Código canjeado', payment: 'Premium pagado', trial: 'Prueba gratuita' } as const;

/**
 * Muestra el plan del servidor y permite comprar o canjear Premium.
 * Si la URL trae ?pago=<orden> (vuelta desde Mercado Pago), consulta la orden hasta que se resuelva.
 */
export function PlanTab({ data, save }: { data: GuildData; save: Save }) {
  const { plan } = data;
  const premium = plan.tier === 'premium';
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const [returning, setReturning] = useState<'waiting' | 'paid' | 'rejected' | 'pending' | null>(null);
  const toast = useToast();
  const lifetime = Boolean(plan.timed && !plan.timed.until);

  // Al volver de Mercado Pago la orden puede seguir sin confirmar: el webhook llega servidor a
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
        void save(() => api.guild(data.guild.id), t('¡Pago aprobado! Premium activado'));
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

  const buy = async (pkg: PremiumPackage) => {
    setPaying(pkg.id);
    try {
      const { url } = await api.checkout(data.guild.id, pkg.id);
      // El pago se hace en la web de Mercado Pago; al terminar vuelve a /pago/respuesta/<orden>.
      window.location.assign(url);
    } catch (e) {
      toast(t((e as Error).message), true);
      setPaying(null);
    }
  };

  const trial = async () => {
    setBusy(true);
    await save(() => api.startTrial(data.guild.id), t('Prueba activada: ¡{n} días de Premium!', { n: plan.trial.days }));
    setBusy(false);
  };

  const redeem = async () => {
    setBusy(true);
    const ok = await save(() => api.redeem(data.guild.id, code.trim()), t('Código canjeado: ¡Premium activado!'));
    setBusy(false);
    if (ok) setCode('');
  };

  const until = plan.timed?.until ?? plan.subscription?.endsAt ?? null;
  const daysLeft = until ? Math.max(0, Math.ceil((until - Date.now()) / 86_400_000)) : null;
  const monthly = (p: PremiumPackage) => Math.round(p.priceCop / (p.days / 30));
  const base = plan.payments?.packages.find((p) => p.days <= 31);
  const saving = (p: PremiumPackage) => (base && p.days > 31 ? Math.round((1 - monthly(p) / base.priceCop) * 100) : 0);
  const best = plan.payments?.packages.reduce<PremiumPackage | null>((a, p) => (!a || saving(p) > saving(a) ? p : a), null);

  return (
    <div className="stack">
      <div className={`card pl-hero${premium ? ' premium' : ''}`}>
        <div className="pl-hero-icon">{premium ? '💎' : '🆓'}</div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="muted small">{t('Tu plan')}</div>
          <h2 style={{ margin: '2px 0 4px' }}>{premium ? 'Premium' : t('Gratis')}</h2>
          <div className="muted small">
            {premium
              ? plan.subscription && !plan.subscription.endsAt
                ? t('💳 Suscripción de Discord activa: se renueva sola.')
                : lifetime
                  ? `🎟️ ${t(SOURCE_LABEL[plan.timed!.source])} · ${t('de por vida')}`
                  : `${plan.timed ? `🎟️ ${t(SOURCE_LABEL[plan.timed.source])}` : t('💳 Suscripción cancelada')} · ${t('hasta el {date}', { date: until ? fmtDate(until) : '—' })}`
              : t('Todo lo esencial, para siempre y sin tarjeta.')}
          </div>
        </div>
        {premium && daysLeft !== null && !lifetime && !(plan.subscription && !plan.subscription.endsAt) && (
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
          {returning === 'waiting' && t('⏳ Esperando la confirmación de Mercado Pago… Puede tardar unos segundos.')}
          {returning === 'paid' && t('✅ Pago aprobado. Tu Premium ya está activo.')}
          {returning === 'rejected' && t('❌ El pago no se aprobó. No se te cobró; puedes intentarlo de nuevo.')}
          {returning === 'pending' &&
            t('⏳ El pago sigue pendiente (por ejemplo, PSE o Efecty). Cuando Mercado Pago lo confirme, el Premium se activa solo.')}
        </p>
      )}

      {!premium && plan.trial.available && (
        <div className="card pl-trial">
          <div style={{ fontSize: '2rem' }}>🎁</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ margin: 0 }}>{t('Prueba Premium {n} días gratis', { n: plan.trial.days })}</h2>
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              {t('Únete al servidor de soporte de MassUp y actívala. Una por servidor; al terminar vuelves a Gratis sin perder nada.')}
            </p>
          </div>
          <div className="row">
            <a className="btn btn-sm" href={plan.trial.supportUrl} target="_blank" rel="noopener">{t('1. Unirme al soporte')}</a>
            <button className="btn-primary btn-sm" disabled={busy} onClick={() => void trial()}>{t('2. Activar la prueba')}</button>
          </div>
        </div>
      )}

      {plan.payments && (
        <div className="card stack">
          <div className="card-head" style={{ marginBottom: 0 }}>
            <h2 style={{ margin: 0 }}>{premium ? t('Añadir tiempo de Premium') : t('Pasar a Premium')}</h2>
            {plan.payments.test && <span className="badge">{t('Modo prueba')}</span>}
          </div>
          {lifetime ? (
            <p className="muted" style={{ margin: 0 }}>{t('Este servidor ya tiene Premium de por vida.')}</p>
          ) : (
            <>
              <div className="pl-packages">
                {plan.payments.packages.map((p) => (
                  <div key={p.id} className={`pl-package${best && saving(best) > 0 && best.id === p.id ? ' best' : ''}`}>
                    {best && saving(best) > 0 && best.id === p.id && <span className="pl-best">{t('Mejor precio')}</span>}
                    <strong>{t(p.label)}</strong>
                    <div className="pl-price">{cop(p.priceCop)}</div>
                    <div className="muted small">
                      {p.days > 31 ? t('{price} al mes', { price: cop(monthly(p)) }) : t('{n} días', { n: p.days })}
                      {saving(p) > 0 && <span className="pl-save">{t(' · ahorras {n} %', { n: saving(p) })}</span>}
                    </div>
                    <button className={p.id === best?.id ? 'btn-primary' : ''} disabled={paying !== null} onClick={() => void buy(p)}>
                      {paying === p.id ? t('Abriendo…') : t('Pagar')}
                    </button>
                  </div>
                ))}
              </div>
              <p className="muted small" style={{ margin: 0 }}>
                {t('Pago único con tarjeta, PSE, Efecty o saldo de Mercado Pago. Los días se suman al Premium que ya tengas; sin renovación automática, te avisamos antes de que venza.')}
              </p>
            </>
          )}
        </div>
      )}

      {plan.storeUrl && !plan.subscription && (
        <div className="row">
          <a className="btn btn-primary" href={plan.storeUrl} target="_blank" rel="noopener">{t('💎 Suscribirse con Discord')}</a>
          <span className="muted small" dangerouslySetInnerHTML={{ __html: t('El pago lo gestiona Discord. También puedes usar <code>/plan</code> en tu servidor.') }} />
        </div>
      )}

      <div className="card stack">
        <h2 style={{ margin: 0 }}>{t('Gratis y Premium')}</h2>
        <div className="pl-compare" role="table">
          <div className="pl-compare-row pl-compare-head" role="row">
            <span />
            <span className={premium ? '' : 'current'} data-current={` · ${t('tu plan')}`}>{t('🆓 Gratis')}</span>
            <span className={premium ? 'current' : ''} data-current={` · ${t('tu plan')}`}>💎 Premium</span>
          </div>
          {COMPARE.map(([feature, free, pro]) => (
            <div key={feature} className="pl-compare-row" role="row">
              <span>{t(feature)}</span>
              <span className={free === '—' ? 'muted' : ''}>{t(free)}</span>
              <span className="pl-pro">{t(pro)}</span>
            </div>
          ))}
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

// Comparación de planes. Tiene que coincidir con PLAN_LIMITS de src/utils/plans.ts.
const COMPARE: Array<[string, string, string]> = [
  ['Pings abiertos a la vez', '3', '25'],
  ['Tipos de contenido', '12', '25'],
  ['Marca propia: nombre, siglas, lema, color y logo', '—', '✓'],
  ['Pings sin «Creado con MassUp»', '—', '✓'],
  ['Ranking de puntos', 'Temporada actual, top 10', 'Temporadas con historial, ajustes, top 25'],
  ['Tickets', '3 tipos, 1 panel, transcripción en texto', '10 tipos, 5 paneles, transcripción HTML'],
  ['Ficha de Albion con gremios anteriores', '—', '✓'],
  ['Reparto de loot', 'A partes iguales', '+ log del loot logger, historial y CSV'],
  ['Roles por gremio o alianza', '1 regla, revisión cada 6 h', '5 reglas, revisión cada hora'],
  ['Killboard', '1 gremio con tarjeta', '3 gremios, destacados, batallas y resumen semanal'],
  ['Regear', '30 días de historial', 'Historial completo, CSV y avisos por privado'],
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
