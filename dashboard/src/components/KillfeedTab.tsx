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

  return (
    <div className="stack">
      <div className="card stack">
        <div className="card-head">
          <h2 style={{ margin: 0 }}>Killboard</h2>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
            Activado
          </label>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Publica en un canal las kills y muertes de tu gremio según el killboard oficial. El bot lo consulta cada 3 minutos; la API de Albion suele ir unos
          minutos por detrás del juego. {pro ? 'Cada evento sale con una tarjeta con el equipo de los dos lados.' : 'Con 💎 Premium, cada evento sale con una tarjeta con el equipo de los dos lados.'}
        </p>

        {kf.issues.length > 0 && (
          <div className="notice">
            {kf.issues.map((i) => (
              <div key={i}>⚠️ {i}</div>
            ))}
          </div>
        )}

        {s.enabled && (
          <>
            <div className="grid-2">
              <label className="field">
                Canal
                {channelSelect(s.channelId, (v) => setS({ ...s, channelId: v }), 'Elige un canal…')}
                <span className="muted small">Donde salen las kills (y las muertes, si no eliges otro canal).</span>
              </label>
              <label className="field">
                Canal de muertes{premiumTag}
                {channelSelect(s.deathsChannelId, (v) => setS({ ...s, deathsChannelId: v }), 'El mismo canal', !pro)}
                <span className="muted small">Para separar las muertes de las kills.</span>
              </label>
              <label className="field">
                Qué publicar
                <select value={s.mode} onChange={(e) => setS({ ...s, mode: e.target.value as KillfeedSettings['mode'] })}>
                  <option value="all">Kills y muertes</option>
                  <option value="kills">Solo kills</option>
                  <option value="deaths">Solo muertes</option>
                </select>
                <span className="muted small">Cuenta como kill si el asesino o alguien que ayudó es de tu gremio.</span>
              </label>
              <label className="field">
                Fama mínima
                <input type="number" min={0} step={10000} value={s.minFame} onChange={(e) => setS({ ...s, minFame: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })} />
                <span className="muted small">Fama que dio la víctima. 0 publica todo.</span>
              </label>
              <label className="field">
                IP mínima de la víctima{premiumTag}
                <input type="number" min={0} max={2500} step={50} disabled={!pro} value={s.minIp} onChange={(e) => setS({ ...s, minIp: Math.min(2500, Math.max(0, Math.trunc(Number(e.target.value) || 0))) })} />
                <span className="muted small">Para no publicar muertes de recolectores o con equipo barato. 0 sin filtro.</span>
              </label>
              <label className="field">
                Valor mínimo (plata)
                <input type="number" min={0} step={100000} value={s.minValue} onChange={(e) => setS({ ...s, minValue: toSilver(e.target.value) })} />
                <span className="muted small">
                  {s.minValue > 0 ? `Solo eventos de ${silver(s.minValue)} o más. ` : '0 publica todo. '}
                  Valor estimado del equipo y la bolsa de la víctima, con precios del mercado.
                </span>
              </label>
            </div>

            <h3 style={{ margin: '8px 0 0' }}>Destacar las grandes{premiumTag}</h3>
            <div className="grid-2">
              <label className="field">
                Destacar desde (plata)
                <input type="number" min={0} step={1000000} disabled={!pro} value={s.highlightValue} onChange={(e) => setS({ ...s, highlightValue: toSilver(e.target.value) })} />
                <span className="muted small">
                  {s.highlightValue > 0 ? `Kills y muertes de ${silver(s.highlightValue)} o más salen en dorado como «Gran kill» o «Gran pérdida».` : '0 no destaca ninguna.'}
                </span>
              </label>
              <label className="field">
                Rol a mencionar
                <select value={s.highlightRoleId ?? ''} disabled={!pro || !s.highlightValue} onChange={(e) => setS({ ...s, highlightRoleId: e.target.value || null })}>
                  <option value="">Sin mención</option>
                  {data.discord.roles.map((r) => (
                    <option key={r.id} value={r.id}>@{r.name}{r.mentionable ? '' : ' (no mencionable)'}</option>
                  ))}
                </select>
                <span className="muted small">Se le menciona solo en los destacados.</span>
              </label>
            </div>

            <h3 style={{ margin: '8px 0 0' }}>Batallas y resumen{premiumTag}</h3>
            <div className="grid-2">
              <label className="field">
                Agrupar batallas desde
                <select value={s.battleMinEvents} disabled={!pro} onChange={(e) => setS({ ...s, battleMinEvents: Number(e.target.value) })}>
                  <option value={0}>No agrupar</option>
                  {[3, 5, 8, 10, 15, 20].map((n) => (
                    <option key={n} value={n}>{n} kills y muertes</option>
                  ))}
                </select>
                <span className="muted small">
                  En las peleas grandes, un solo mensaje con el resumen (kills, muertes, plata, top jugadores y rivales) que se va actualizando, en vez de uno por kill.
                </span>
              </label>
              <label className="field">
                Resumen semanal
                <label className="row small" style={{ gap: 8, marginTop: 6 }}>
                  <input type="checkbox" style={{ width: 18, height: 18 }} disabled={!pro} checked={s.weeklySummary} onChange={(e) => setS({ ...s, weeklySummary: e.target.checked })} />
                  Publicar cada lunes en el canal del killboard
                </label>
                <span className="muted small">
                  Lunes a las 12:00 UTC: kills, muertes, K/D, fama y plata, top asesinos, mejor kill y peor muerte de la semana. El primero sale el lunes siguiente a activarlo.
                </span>
              </label>
            </div>

            <label className="row small" style={{ gap: 8 }}>
              <input type="checkbox" style={{ width: 18, height: 18 }} disabled={!pro} checked={s.linkedOnly} onChange={(e) => setS({ ...s, linkedOnly: e.target.checked })} />
              Solo eventos de jugadores vinculados{premiumTag}
            </label>
            <label className="row small" style={{ gap: 8 }}>
              <input type="checkbox" style={{ width: 18, height: 18 }} disabled={!pro} checked={s.includeLinked} onChange={(e) => setS({ ...s, includeLinked: e.target.checked })} />
              Seguir también a los vinculados que no están en estos gremios{premiumTag}
            </label>
            {pro && s.includeLinked && (
              <p className="muted small" style={{ margin: '-8px 0 0 26px' }}>
                Hasta {kf.limits.maxLinkedPlayers} jugadores, cada uno cada 15 minutos. Hay {kf.linkedCount} vinculados en total (pestaña Vínculos de Albion).
              </p>
            )}

            <h3 style={{ margin: '8px 0 0' }}>Gremios ({ALBION_SERVER_LABEL[kf.server]})</h3>
            {s.guilds.length === 0 && <p className="muted small" style={{ margin: 0 }}>Añade al menos un gremio.</p>}
            <div className="list">
              {s.guilds.map((g, i) => (
                <div key={g.albionId} className="list-item">
                  <span className="emoji">🛡️</span>
                  <strong style={{ flex: 1 }}>{g.name}</strong>
                  {i >= kf.limits.maxGuilds && <span className="muted small">No se sigue con tu plan</span>}
                  <button className="btn-sm btn-danger" onClick={() => setS({ ...s, guilds: s.guilds.filter((x) => x.albionId !== g.albionId) })}>Quitar</button>
                </div>
              ))}
            </div>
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
              El servidor de Albion es el de la pestaña Vínculos de Albion. Al añadir un gremio, el bot empieza a publicar desde ese momento, sin el historial anterior.
            </p>
          </>
        )}

        <div className="row">
          {s.enabled && !dirty && kf.settings.guilds.length > 0 && kf.settings.channelId && (
            <button className="btn-sm" disabled={busy} onClick={() => void call(() => api.testKillfeed(guildId), 'Publicado el último evento')}>
              Publicar el último evento de prueba
            </button>
          )}
          <span className="spacer" />
          <button className="btn-primary" disabled={!dirty || busy || (s.enabled && !s.channelId)} onClick={save}>
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}
