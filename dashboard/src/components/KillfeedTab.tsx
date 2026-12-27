/**
 * Pestaña "Killboard": canal del feed, gremios que se siguen y filtros. El bot consulta la API de
 * Albion cada pocos minutos y publica las kills y muertes nuevas en el canal.
 */
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ALBION_SERVER_LABEL, featureTier, tierLabel, upgradeWith } from '../types';
import type { GuildData, KillfeedData, KillfeedSettings } from '../types';
import { AlbionGuildSearch } from './AlbionTab';
import { useToast } from './Toast';
import { locale, t, tServer } from '../i18n';
import { Icon } from './Icon';

/** Plata en corto para las ayudas de los campos: 12500000 → "12,5 M". */
function silver(n: number): string {
  const fmt = (v: number) => v.toLocaleString(locale(), { maximumFractionDigits: 1 });
  if (n >= 1e9) return `${fmt(n / 1e9)} B`;
  if (n >= 1e6) return `${fmt(n / 1e6)} M`;
  if (n >= 1e3) return `${fmt(n / 1e3)} K`;
  return String(n);
}

const toSilver = (raw: string) => Math.min(1e12, Math.max(0, Math.trunc(Number(raw) || 0)));

/** Carga el killboard del servidor y muestra sus ajustes. */
export function KillfeedTab({ data }: { data: GuildData }) {
  const guildId = data.guild.id;
  const [kf, setKf] = useState<KillfeedData | null>(null);
  const [s, setS] = useState<KillfeedSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api.killfeed(guildId).then(
      (d) => {
        setKf(d);
        setS(d.settings);
      },
      (e: Error) => setError(e.message)
    );
  }, [guildId]);

  if (error) return <div className="card empty"><p>{error}</p></div>;
  if (!kf || !s) return <p className="muted">{t('Cargando killboard…')}</p>;

  const pro = kf.limits.pro;
  const dirty = JSON.stringify(s) !== JSON.stringify(kf.settings);
  const atLimit = s.guilds.length >= kf.limits.maxGuilds;

  const call = async (fn: () => Promise<KillfeedData>, ok: string) => {
    setBusy(true);
    try {
      const d = await fn();
      setKf(d);
      setS(d.settings);
      toast(ok);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    const { guilds, ...rest } = s;
    void call(() => api.saveKillfeed(guildId, { ...rest, guildIds: guilds.map((g) => g.albionId) }), t('Guardado'));
  };

  const channelSelect = (value: string | null, onChange: (v: string | null) => void, empty: string, disabled = false) => (
    <select value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{empty}</option>
      {data.discord.channels.map((c) => (
        <option key={c.id} value={c.id}>#{c.name}{c.botCanSend ? '' : t(' (el bot no puede escribir)')}</option>
      ))}
    </select>
  );
  const premiumTag = pro ? '' : ` (${featureTier('killfeedPro')})`;
  const moreGuilds = upgradeWith(data.plan, (l) => l.killfeedGuilds > kf.limits.maxGuilds);
  const channelName = (id: string | null) => data.discord.channels.find((c) => c.id === id)?.name;
  const live = kf.settings.enabled && Boolean(kf.settings.channelId) && kf.settings.guilds.length > 0;
  const status = !s.enabled
    ? { cls: 'off', text: t('Desactivado') }
    : !s.channelId
      ? { cls: 'warn', text: t('Falta el canal') }
      : s.guilds.length === 0
        ? { cls: 'warn', text: t('Falta un gremio') }
        : { cls: 'ok', text: t('Activo') };
  const MODES: Array<{ id: KillfeedSettings['mode']; label: string }> = [
    { id: 'all', label: t('Kills y muertes') },
    { id: 'kills', label: t('Solo kills') },
    { id: 'deaths', label: t('Solo muertes') },
  ];

  return (
    <div className="stack">
      <div className={`card kf-hero kf-${status.cls}`}>
        <div className="kf-hero-main">
          <div className="kf-hero-icon"><Icon name="killboard" size={22} /></div>
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 8 }}>
              <h2 style={{ margin: 0 }}>Killboard</h2>
              <span className={`kf-state kf-state-${status.cls}`}>{status.text}</span>
            </div>
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              {s.enabled && s.channelId
                ? t(pro && s.deathsChannelId ? 'Publica en #{channel} (muertes en #{deaths}) · {guilds} · cada 3 min' : 'Publica en #{channel} · {guilds} · cada 3 min', {
                    channel: channelName(s.channelId) ?? t('canal'),
                    deaths: channelName(s.deathsChannelId) ?? t('canal'),
                    guilds: s.guilds.length === 1 ? t('1 gremio') : t('{n} gremios', { n: s.guilds.length }),
                  })
                : t('Las kills y muertes de tu gremio en un canal, con tarjeta, valor estimado, inventario y daño.')}
            </p>
          </div>
        </div>
        <div className="kf-hero-actions">
          {live && !dirty && (
            <button className="btn-sm" disabled={busy} onClick={() => void call(() => api.testKillfeed(guildId), t('Publicado el último evento'))}>
              {t('Publicar evento de prueba')}
            </button>
          )}
          <label className="kf-switch">
            <input type="checkbox" checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
            <span className="kf-switch-track" aria-hidden="true" />
            <span className="small">{s.enabled ? t('Activado') : t('Desactivado')}</span>
          </label>
        </div>
      </div>

      {kf.issues.length > 0 && (
        <div className="notice">
          {kf.issues.map((i) => (
            <div key={i}>{tServer(i)}</div>
          ))}
        </div>
      )}

      {s.enabled && (
        <>
          <div className="card stack">
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h2 style={{ margin: 0 }}>{t('Gremios que sigues')}</h2>
              <span className="muted small">
                {t('{n} de {max}', { n: s.guilds.length, max: kf.limits.maxGuilds })} · {t(ALBION_SERVER_LABEL[kf.server])}
              </span>
            </div>
            {s.guilds.length === 0 ? (
              <p className="notice" style={{ margin: 0 }}>{t('Añade al menos un gremio para empezar a publicar.')}</p>
            ) : (
              <div className="kf-guilds">
                {s.guilds.map((g, i) => (
                  <span key={g.albionId} className={`kf-guild${i >= kf.limits.maxGuilds ? ' off' : ''}`} title={i >= kf.limits.maxGuilds ? t('No se sigue con tu plan') : undefined}>
                    {g.name}
                    <button aria-label={t('Quitar {name}', { name: g.name })} onClick={() => setS({ ...s, guilds: s.guilds.filter((x) => x.albionId !== g.albionId) })}><Icon name="close" size={14} /></button>
                  </span>
                ))}
              </div>
            )}
            {atLimit ? (
              <p className="muted small" style={{ margin: 0 }}>
                {kf.limits.maxGuilds === 1 ? t('Tu plan permite seguir 1 gremio') : t('Tu plan permite seguir {n} gremios', { n: kf.limits.maxGuilds })}
                {moreGuilds ? t('. Con {plan}, hasta {n}.', { plan: tierLabel(moreGuilds), n: data.plan.allLimits[moreGuilds].killfeedGuilds }) : '.'}
              </p>
            ) : (
              <AlbionGuildSearch
                guildId={guildId}
                server={kf.server}
                actions={(g, done) =>
                  s.guilds.some((x) => x.albionId === g.id) ? (
                    <span className="muted small">{t('Ya añadido')}</span>
                  ) : (
                    <button
                      className="btn-sm"
                      onClick={() => {
                        setS({ ...s, guilds: [...s.guilds, { albionId: g.id, name: g.name }] });
                        done();
                      }}
                    >
                      {t('Añadir')}
                    </button>
                  )
                }
              />
            )}
            <p className="muted small" style={{ margin: 0 }}>
              {t('El servidor de Albion es el de la pestaña Vincular personaje. Al añadir un gremio, el bot publica desde ese momento, sin el historial anterior.')}
            </p>
          </div>

          <div className="kf-grid">
            <div className="card stack">
              <h2 style={{ margin: 0 }}>{t('Dónde y qué publicar')}</h2>
              <label className="field">
                {t('Canal')}
                {channelSelect(s.channelId, (v) => setS({ ...s, channelId: v }), t('Elige un canal…'))}
                <span className="muted small">{t('Donde salen las kills (y las muertes, si no eliges otro canal).')}</span>
              </label>
              <label className="field">
                {t('Canal de muertes')}{premiumTag}
                {channelSelect(s.deathsChannelId, (v) => setS({ ...s, deathsChannelId: v }), t('El mismo canal'), !pro)}
              </label>
              <div className="field" style={{ display: 'grid', gap: 6 }}>
                {t('Qué publicar')}
                <div className="segmented" role="radiogroup" aria-label={t('Qué publicar')} style={{ justifySelf: 'start' }}>
                  {MODES.map((m) => (
                    <button key={m.id} role="radio" aria-checked={s.mode === m.id} className={s.mode === m.id ? 'active' : ''} onClick={() => setS({ ...s, mode: m.id })}>
                      {m.label}
                    </button>
                  ))}
                </div>
                <span className="muted small">{t('Cuenta como kill si el asesino o alguien que ayudó es de tu gremio.')}</span>
              </div>
            </div>

            <div className="card stack">
              <h2 style={{ margin: 0 }}>{t('Filtros')}</h2>
              <label className="field">
                {t('Fama mínima')}
                <input type="number" min={0} step={10000} value={s.minFame} onChange={(e) => setS({ ...s, minFame: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })} />
                <span className="muted small">{s.minFame > 0 ? t('Solo eventos de {n} de fama o más.', { n: silver(s.minFame) }) : t('0 publica todo.')}</span>
              </label>
              <label className="field">
                {t('Valor mínimo (plata)')}
                <input type="number" min={0} step={100000} value={s.minValue} onChange={(e) => setS({ ...s, minValue: toSilver(e.target.value) })} />
                <span className="muted small">{s.minValue > 0 ? t('Solo eventos de {n} o más.', { n: silver(s.minValue) }) : t('0 publica todo.')} {t('Equipo y bolsa de la víctima.')}</span>
              </label>
              <label className="field">
                {t('IP mínima de la víctima')}{premiumTag}
                <input type="number" min={0} max={2500} step={50} disabled={!pro} value={s.minIp} onChange={(e) => setS({ ...s, minIp: Math.min(2500, Math.max(0, Math.trunc(Number(e.target.value) || 0))) })} />
                <span className="muted small">{t('Para no publicar muertes de recolectores o con equipo barato.')}</span>
              </label>
            </div>
          </div>

          <div className={`card stack kf-pro${pro ? '' : ' locked'}`}>
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h2 style={{ margin: 0 }}>{t('Extras {plan}', { plan: featureTier('killfeedPro') })}</h2>
              {!pro && <span className="muted small">{t('Se activan desde {plan}', { plan: featureTier('killfeedPro') })}</span>}
            </div>
            <div className="kf-pro-grid">
              <div className="kf-pro-item">
                <strong>{t('Destacar las grandes')}</strong>
                <label className="field">
                  {t('Desde (plata)')}
                  <input type="number" min={0} step={1000000} disabled={!pro} value={s.highlightValue} onChange={(e) => setS({ ...s, highlightValue: toSilver(e.target.value) })} />
                </label>
                <label className="field">
                  {t('Mencionar a')}
                  <select value={s.highlightRoleId ?? ''} disabled={!pro || !s.highlightValue} onChange={(e) => setS({ ...s, highlightRoleId: e.target.value || null })}>
                    <option value="">{t('Sin mención')}</option>
                    {data.discord.roles.map((r) => (
                      <option key={r.id} value={r.id}>@{r.name}{r.mentionable ? '' : t(' (no mencionable)')}</option>
                    ))}
                  </select>
                </label>
                <span className="muted small">
                  {s.highlightValue > 0 ? t('Desde {n} salen en dorado como «Gran kill» o «Gran pérdida».', { n: silver(s.highlightValue) }) : t('0 no destaca ninguna.')}
                </span>
              </div>
              <div className="kf-pro-item">
                <strong>{t('Batallas')}</strong>
                <label className="field">
                  {t('Agrupar desde')}
                  <select value={s.battleMinEvents} disabled={!pro} onChange={(e) => setS({ ...s, battleMinEvents: Number(e.target.value) })}>
                    <option value={0}>{t('No agrupar')}</option>
                    {[3, 5, 8, 10, 15, 20].map((n) => (
                      <option key={n} value={n}>{t('{n} kills y muertes', { n })}</option>
                    ))}
                  </select>
                </label>
                <span className="muted small">{t('Un solo mensaje por pelea, con kills, muertes, plata, top jugadores y rivales, que se va actualizando.')}</span>
              </div>
              <div className="kf-pro-item">
                <strong>{t('Resumen semanal')}</strong>
                <label className="kf-check small">
                  <input type="checkbox" style={{ width: 18, height: 18 }} disabled={!pro} checked={s.weeklySummary} onChange={(e) => setS({ ...s, weeklySummary: e.target.checked })} />
                  {t('Publicar cada lunes')}
                </label>
                <span className="muted small">{t('Lunes a las 12:00 UTC: K/D, fama, plata, top asesinos, mejor kill y peor muerte.')}</span>
              </div>
              <div className="kf-pro-item">
                <strong>{t('Jugadores vinculados')}</strong>
                <label className="kf-check small">
                  <input type="checkbox" style={{ width: 18, height: 18 }} disabled={!pro} checked={s.linkedOnly} onChange={(e) => setS({ ...s, linkedOnly: e.target.checked })} />
                  {t('Solo eventos de vinculados')}
                </label>
                <label className="kf-check small">
                  <input type="checkbox" style={{ width: 18, height: 18 }} disabled={!pro} checked={s.includeLinked} onChange={(e) => setS({ ...s, includeLinked: e.target.checked })} />
                  {t('Seguir también a los que no están en estos gremios')}
                </label>
                {pro && s.includeLinked && (
                  <span className="muted small">{t('Hasta {max} jugadores, cada uno cada 15 minutos. Hay {n} vinculados.', { max: kf.limits.maxLinkedPlayers, n: kf.linkedCount })}</span>
                )}
              </div>
            </div>
          </div>

          <div className="card stack">
            <h2 style={{ margin: 0 }}>{t('Así sale en Discord')}</h2>
            <div className="kf-preview">
              <div className="kf-preview-embed">
                <strong>⚔️ LIZMOR mató a Covardaria</strong>
                <span>🗡️ <b>LIZMOR</b> · Kingdom of Silent · IP <b>1176</b></span>
                <span>🩸 <b>Covardaria</b> · Sin gremio · IP <b>1257</b></span>
                <span>✨ 288 de fama · 💰 ≈ 6,76 M · 👥 1 jugador</span>
                <div className="kf-preview-card">
                  <span>{t('Tarjeta con el equipo de los dos lados, el daño y el inventario de la víctima')}</span>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {dirty && (
        <div className="savebar" role="status">
          <span>{t('Tienes cambios sin guardar')}</span>
          <span className="spacer" />
          <button className="btn-ghost btn-sm" onClick={() => setS(kf.settings)}>{t('Descartar')}</button>
          <button className="btn-primary btn-sm" disabled={busy || (s.enabled && !s.channelId)} onClick={save}>
            {s.enabled && !s.channelId ? t('Elige un canal para guardar') : t('Guardar cambios')}
          </button>
        </div>
      )}
    </div>
  );
}
