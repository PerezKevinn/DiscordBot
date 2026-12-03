/**
 * Pestaña "Killboard": canal del feed, gremios que se siguen y filtros. El bot consulta la API de
 * Albion cada pocos minutos y publica las kills y muertes nuevas en el canal.
 */
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ALBION_SERVER_LABEL } from '../types';
import type { GuildData, KillfeedData, KillfeedSettings } from '../types';
import { AlbionGuildSearch } from './AlbionTab';
import { useToast } from './Toast';

/** Plata en corto para las ayudas de los campos: 12500000 → "12,5 M". */
function silver(n: number): string {
  const fmt = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 });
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
  if (!kf || !s) return <p className="muted">Cargando killboard…</p>;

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
    void call(() => api.saveKillfeed(guildId, { ...rest, guildIds: guilds.map((g) => g.albionId) }), 'Guardado');
  };

  const channelSelect = (value: string | null, onChange: (v: string | null) => void, empty: string, disabled = false) => (
    <select value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{empty}</option>
      {data.discord.channels.map((c) => (
        <option key={c.id} value={c.id}>#{c.name}{c.botCanSend ? '' : ' (el bot no puede escribir)'}</option>
      ))}
    </select>
  );
  const premiumTag = pro ? '' : ' (💎 Premium)';
  const channelName = (id: string | null) => data.discord.channels.find((c) => c.id === id)?.name;
  const live = kf.settings.enabled && Boolean(kf.settings.channelId) && kf.settings.guilds.length > 0;
  const status = !s.enabled
    ? { cls: 'off', text: 'Desactivado' }
    : !s.channelId
      ? { cls: 'warn', text: 'Falta el canal' }
      : s.guilds.length === 0
        ? { cls: 'warn', text: 'Falta un gremio' }
        : { cls: 'ok', text: 'Activo' };
  const MODES: Array<{ id: KillfeedSettings['mode']; label: string }> = [
    { id: 'all', label: 'Kills y muertes' },
    { id: 'kills', label: 'Solo kills' },
    { id: 'deaths', label: 'Solo muertes' },
  ];

  return (
    <div className="stack">
      <div className={`card kf-hero kf-${status.cls}`}>
        <div className="kf-hero-main">
          <div className="kf-hero-icon">💀</div>
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 8 }}>
              <h2 style={{ margin: 0 }}>Killboard</h2>
              <span className={`kf-state kf-state-${status.cls}`}>{status.text}</span>
            </div>
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              {s.enabled && s.channelId
                ? `Publica en #${channelName(s.channelId) ?? 'canal'}${pro && s.deathsChannelId ? ` (muertes en #${channelName(s.deathsChannelId) ?? 'canal'})` : ''} · ${s.guilds.length} ${s.guilds.length === 1 ? 'gremio' : 'gremios'} · cada 3 min`
                : 'Las kills y muertes de tu gremio en un canal, con tarjeta, valor estimado, inventario y daño.'}
            </p>
          </div>
        </div>
        <div className="kf-hero-actions">
          {live && !dirty && (
            <button className="btn-sm" disabled={busy} onClick={() => void call(() => api.testKillfeed(guildId), 'Publicado el último evento')}>
              🧪 Publicar evento de prueba
            </button>
          )}
          <label className="kf-switch">
            <input type="checkbox" checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
            <span className="kf-switch-track" aria-hidden="true" />
            <span className="small">{s.enabled ? 'Activado' : 'Desactivado'}</span>
          </label>
        </div>
      </div>

      {kf.issues.length > 0 && (
        <div className="notice">
          {kf.issues.map((i) => (
            <div key={i}>⚠️ {i}</div>
          ))}
        </div>
      )}

      {s.enabled && (
        <>
          <div className="card stack">
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h2 style={{ margin: 0 }}>🛡️ Gremios que sigues</h2>
              <span className="muted small">
                {s.guilds.length} de {kf.limits.maxGuilds} · {ALBION_SERVER_LABEL[kf.server]}
              </span>
            </div>
            {s.guilds.length === 0 ? (
              <p className="notice" style={{ margin: 0 }}>Añade al menos un gremio para empezar a publicar.</p>
            ) : (
              <div className="kf-guilds">
                {s.guilds.map((g, i) => (
                  <span key={g.albionId} className={`kf-guild${i >= kf.limits.maxGuilds ? ' off' : ''}`} title={i >= kf.limits.maxGuilds ? 'No se sigue con tu plan' : undefined}>
                    🛡️ {g.name}
                    <button aria-label={`Quitar ${g.name}`} onClick={() => setS({ ...s, guilds: s.guilds.filter((x) => x.albionId !== g.albionId) })}>✕</button>
                  </span>
                ))}
              </div>
            )}
            {atLimit ? (
              <p className="muted small" style={{ margin: 0 }}>
                Tu plan permite seguir {kf.limits.maxGuilds} gremio{kf.limits.maxGuilds === 1 ? '' : 's'}
                {pro ? '.' : '. Con 💎 Premium, hasta 3.'}
              </p>
            ) : (
              <AlbionGuildSearch
                guildId={guildId}
                server={kf.server}
                actions={(g, done) =>
                  s.guilds.some((x) => x.albionId === g.id) ? (
                    <span className="muted small">Ya añadido</span>
                  ) : (
                    <button
                      className="btn-sm"
                      onClick={() => {
                        setS({ ...s, guilds: [...s.guilds, { albionId: g.id, name: g.name }] });
                        done();
                      }}
                    >
                      Añadir
                    </button>
                  )
                }
              />
            )}
            <p className="muted small" style={{ margin: 0 }}>
              El servidor de Albion es el de la pestaña Vincular personaje. Al añadir un gremio, el bot publica desde ese momento, sin el historial anterior.
            </p>
          </div>

          <div className="kf-grid">
            <div className="card stack">
              <h2 style={{ margin: 0 }}>📣 Dónde y qué publicar</h2>
              <label className="field">
                Canal
                {channelSelect(s.channelId, (v) => setS({ ...s, channelId: v }), 'Elige un canal…')}
                <span className="muted small">Donde salen las kills (y las muertes, si no eliges otro canal).</span>
              </label>
              <label className="field">
                Canal de muertes{premiumTag}
                {channelSelect(s.deathsChannelId, (v) => setS({ ...s, deathsChannelId: v }), 'El mismo canal', !pro)}
              </label>
              <div className="field" style={{ display: 'grid', gap: 6 }}>
                Qué publicar
                <div className="segmented" role="radiogroup" aria-label="Qué publicar" style={{ justifySelf: 'start' }}>
                  {MODES.map((m) => (
                    <button key={m.id} role="radio" aria-checked={s.mode === m.id} className={s.mode === m.id ? 'active' : ''} onClick={() => setS({ ...s, mode: m.id })}>
                      {m.label}
                    </button>
                  ))}
                </div>
                <span className="muted small">Cuenta como kill si el asesino o alguien que ayudó es de tu gremio.</span>
              </div>
            </div>

            <div className="card stack">
              <h2 style={{ margin: 0 }}>🔎 Filtros</h2>
              <label className="field">
                Fama mínima
                <input type="number" min={0} step={10000} value={s.minFame} onChange={(e) => setS({ ...s, minFame: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })} />
                <span className="muted small">{s.minFame > 0 ? `Solo eventos de ${silver(s.minFame)} de fama o más.` : '0 publica todo.'}</span>
              </label>
              <label className="field">
                Valor mínimo (plata)
                <input type="number" min={0} step={100000} value={s.minValue} onChange={(e) => setS({ ...s, minValue: toSilver(e.target.value) })} />
                <span className="muted small">{s.minValue > 0 ? `Solo eventos de ${silver(s.minValue)} o más.` : '0 publica todo.'} Equipo y bolsa de la víctima.</span>
              </label>
              <label className="field">
                IP mínima de la víctima{premiumTag}
                <input type="number" min={0} max={2500} step={50} disabled={!pro} value={s.minIp} onChange={(e) => setS({ ...s, minIp: Math.min(2500, Math.max(0, Math.trunc(Number(e.target.value) || 0))) })} />
                <span className="muted small">Para no publicar muertes de recolectores o con equipo barato.</span>
              </label>
            </div>
          </div>

          <div className={`card stack kf-pro${pro ? '' : ' locked'}`}>
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h2 style={{ margin: 0 }}>💎 Extras Premium</h2>
              {!pro && <span className="muted small">Con Premium se activan estas opciones</span>}
            </div>
            <div className="kf-pro-grid">
              <div className="kf-pro-item">
                <strong>🔥 Destacar las grandes</strong>
                <label className="field">
                  Desde (plata)
                  <input type="number" min={0} step={1000000} disabled={!pro} value={s.highlightValue} onChange={(e) => setS({ ...s, highlightValue: toSilver(e.target.value) })} />
                </label>
                <label className="field">
                  Mencionar a
                  <select value={s.highlightRoleId ?? ''} disabled={!pro || !s.highlightValue} onChange={(e) => setS({ ...s, highlightRoleId: e.target.value || null })}>
                    <option value="">Sin mención</option>
                    {data.discord.roles.map((r) => (
                      <option key={r.id} value={r.id}>@{r.name}{r.mentionable ? '' : ' (no mencionable)'}</option>
                    ))}
                  </select>
                </label>
                <span className="muted small">
                  {s.highlightValue > 0 ? `Desde ${silver(s.highlightValue)} salen en dorado como «Gran kill» o «Gran pérdida».` : '0 no destaca ninguna.'}
                </span>
              </div>
              <div className="kf-pro-item">
                <strong>🏰 Batallas</strong>
                <label className="field">
                  Agrupar desde
                  <select value={s.battleMinEvents} disabled={!pro} onChange={(e) => setS({ ...s, battleMinEvents: Number(e.target.value) })}>
                    <option value={0}>No agrupar</option>
                    {[3, 5, 8, 10, 15, 20].map((n) => (
                      <option key={n} value={n}>{n} kills y muertes</option>
                    ))}
                  </select>
                </label>
                <span className="muted small">Un solo mensaje por pelea, con kills, muertes, plata, top jugadores y rivales, que se va actualizando.</span>
              </div>
              <div className="kf-pro-item">
                <strong>📊 Resumen semanal</strong>
                <label className="kf-check small">
                  <input type="checkbox" style={{ width: 18, height: 18 }} disabled={!pro} checked={s.weeklySummary} onChange={(e) => setS({ ...s, weeklySummary: e.target.checked })} />
                  Publicar cada lunes
                </label>
                <span className="muted small">Lunes a las 12:00 UTC: K/D, fama, plata, top asesinos, mejor kill y peor muerte.</span>
              </div>
              <div className="kf-pro-item">
                <strong>🔗 Jugadores vinculados</strong>
                <label className="kf-check small">
                  <input type="checkbox" style={{ width: 18, height: 18 }} disabled={!pro} checked={s.linkedOnly} onChange={(e) => setS({ ...s, linkedOnly: e.target.checked })} />
                  Solo eventos de vinculados
                </label>
                <label className="kf-check small">
                  <input type="checkbox" style={{ width: 18, height: 18 }} disabled={!pro} checked={s.includeLinked} onChange={(e) => setS({ ...s, includeLinked: e.target.checked })} />
                  Seguir también a los que no están en estos gremios
                </label>
                {pro && s.includeLinked && (
                  <span className="muted small">Hasta {kf.limits.maxLinkedPlayers} jugadores, cada uno cada 15 minutos. Hay {kf.linkedCount} vinculados.</span>
                )}
              </div>
            </div>
          </div>

          <div className="card stack">
            <h2 style={{ margin: 0 }}>👀 Así sale en Discord</h2>
            <div className="kf-preview">
              <div className="kf-preview-embed">
                <strong>⚔️ LIZMOR mató a Covardaria</strong>
                <span>🗡️ <b>LIZMOR</b> · Kingdom of Silent · IP <b>1176</b></span>
                <span>🩸 <b>Covardaria</b> · Sin gremio · IP <b>1257</b></span>
                <span>✨ 288 de fama · 💰 ≈ 6,76 M · 👥 1 jugador</span>
                <div className="kf-preview-card">
                  <span>Tarjeta con el equipo de los dos lados, el daño y el inventario de la víctima</span>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {dirty && (
        <div className="savebar" role="status">
          <span>✏️ Tienes cambios sin guardar</span>
          <span className="spacer" />
          <button className="btn-ghost btn-sm" onClick={() => setS(kf.settings)}>Descartar</button>
          <button className="btn-primary btn-sm" disabled={busy || (s.enabled && !s.channelId)} onClick={save}>
            {s.enabled && !s.channelId ? 'Elige un canal para guardar' : 'Guardar cambios'}
          </button>
        </div>
      )}
    </div>
  );
}
