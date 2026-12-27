/**
 * Pestaña "Vincular personaje": vínculo de cuentas de Discord con personajes de Albion, roles automáticos por
 * gremio o alianza, solicitudes pendientes y lista de vinculados. Los jugadores se vinculan en
 * Discord con /vincular; aquí se configura y se revisa.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api';
import { ALBION_SERVER_LABEL, fmtDate, tierLabel, upgradeWith } from '../types';
import type { AlbionData, AlbionGuildMatch, AlbionRoleRule, AlbionServer, AlbionSettings, GuildData } from '../types';
import { Switch } from './AlertsTab';
import { useToast } from './Toast';
import { t, tServer } from '../i18n';
import { Icon, type IconName } from './Icon';

type Run = (fn: () => Promise<AlbionData>, okText?: string) => Promise<boolean>;
type SetS = (patch: Partial<AlbionSettings>) => void;

const SERVERS: AlbionServer[] = ['americas', 'europe', 'asia'];

// Id local para una regla nueva, del mismo formato que los demás ids del panel.
const newId = () => `r${Math.random().toString(36).slice(2, 10)}`;

/** Ajustes tal como se mandan al bot: las reglas sin el nombre ni la etiqueta, que pone él. */
const toSave = (s: AlbionSettings) => ({ ...s, rules: s.rules.map(({ id, kind, albionId, roleId }) => ({ id, kind, albionId, roleId })) });

/** Carga el vínculo de Albion del servidor y muestra sus secciones. */
export function AlbionTab({ data }: { data: GuildData }) {
  const guildId = data.guild.id;
  const [albion, setAlbion] = useState<AlbionData | null>(null);
  const [s, setDraft] = useState<AlbionSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api.albion(guildId).then(
      (d) => {
        setAlbion(d);
        setDraft(d.settings);
      },
      (e: Error) => setError(e.message)
    );
  }, [guildId]);

  // Las acciones (aprobar, revisar, desvincular) no tocan los ajustes: el borrador se conserva.
  const run: Run = useCallback(
    async (fn, okText = t('Guardado')) => {
      try {
        const next = await fn();
        setAlbion(next);
        if (next.problems?.length) toast(next.problems.map(tServer).join(' '), true);
        else toast(okText);
        return true;
      } catch (e) {
        toast((e as Error).message, true);
        return false;
      }
    },
    [toast]
  );

  if (error) return <div className="card empty"><p>{error}</p></div>;
  if (!albion || !s) return <p className="muted">{t('Cargando vínculos…')}</p>;

  const set: SetS = (patch) => setDraft({ ...s, ...patch });
  const dirty = JSON.stringify(s) !== JSON.stringify(albion.settings);
  const missingRole = s.rules.some((r) => !r.roleId);
  const save = async () => {
    setSaving(true);
    try {
      const next = await api.saveAlbionSettings(guildId, toSave(s));
      setAlbion(next);
      setDraft(next.settings);
      if (next.problems?.length) toast(next.problems.map(tServer).join(' '), true);
      else toast(t('Guardado'));
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setSaving(false);
    }
  };

  const pending = albion.links.filter((l) => l.status === 'pending');
  const verified = albion.links.filter((l) => l.status === 'verified');
  const outside = verified.filter((l) => l.losingRoles).length;
  const last = albion.sync.last;
  const live = albion.settings.enabled;

  return (
    <div className="stack">
      <Hero s={s} albion={albion} set={set} />

      {albion.issues.length > 0 && (
        <div className="notice">
          {albion.issues.map((i) => (
            <div key={i}>{tServer(i)}</div>
          ))}
        </div>
      )}

      {!s.enabled ? (
        <HowItWorks syncHours={albion.limits.syncHours} />
      ) : (
        <>
          {live && (
            <div className="kpis">
              <Kpi value={verified.length} label={t('Vinculados')} hint={t('con su personaje')} />
              <Kpi value={pending.length} label={t('Por aprobar')} hint={pending.length ? t('esperan a un oficial') : t('nada pendiente')} tone={pending.length ? 'gold' : undefined} />
              <Kpi value={outside} label={t('Fuera del gremio')} hint={outside ? t('perderán sus roles') : t('todos en su sitio')} tone={outside ? 'warn' : undefined} />
              <Kpi value={last ? agoShort(last.at) : '—'} label={t('Última revisión')} hint={albion.limits.syncHours === 1 ? t('cada hora') : t('cada {n} h', { n: albion.limits.syncHours })} />
            </div>
          )}
          {live && pending.length > 0 && <PendingCard pending={pending} guildId={guildId} run={run} />}
          <div className="al-grid">
            <RolesCard s={s} set={set} albion={albion} data={data} run={run} dirty={dirty} />
            <SettingsCard s={s} set={set} data={data} />
          </div>
          {live && <LinksCard albion={albion} guildId={guildId} run={run} />}
        </>
      )}

      {dirty && (
        <div className="savebar" role="status">
          <span>{missingRole ? t('Elige el rol de cada gremio o alianza para guardar') : t('Tienes cambios sin guardar')}</span>
          <span className="spacer" />
          <button className="btn-ghost btn-sm" disabled={saving} onClick={() => setDraft(albion.settings)}>{t('Descartar')}</button>
          <button className="btn-primary btn-sm" disabled={saving || missingRole} onClick={() => void save()}>
            {saving ? t('Guardando…') : t('Guardar cambios')}
          </button>
        </div>
      )}
    </div>
  );
}

/** Cabecera con el estado del vínculo de un vistazo y el interruptor. */
function Hero({ s, albion, set }: { s: AlbionSettings; albion: AlbionData; set: SetS }) {
  const givesRoles = Boolean(s.linkedRoleId) || s.rules.length > 0;
  const status = !s.enabled
    ? { cls: 'off', text: t('Desactivado') }
    : !givesRoles
      ? { cls: 'warn', text: t('Sin roles que dar') }
      : { cls: 'ok', text: t('Activo') };
  const every = albion.limits.syncHours === 1 ? t('revisa cada hora') : t('revisa cada {n} h', { n: albion.limits.syncHours });

  return (
    <div className={`card kf-hero kf-${status.cls}`}>
      <div className="kf-hero-main">
        <div className="kf-hero-icon"><Icon name="albion" /></div>
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <h2 style={{ margin: 0 }}>{t('Vincular personaje')}</h2>
            <span className={`kf-state kf-state-${status.cls}`}>{status.text}</span>
          </div>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            {s.enabled ? (
              <>
                {t(ALBION_SERVER_LABEL[s.server])} · {s.requireApproval ? t('con aprobación') : t('sin aprobación')} ·{' '}
                {s.rules.length === 1 ? t('1 regla') : t('{n} reglas', { n: s.rules.length })} · {every}
              </>
            ) : (
              <span dangerouslySetInnerHTML={{ __html: t('Tus jugadores conectan su Discord con su personaje usando <code>/vincular</code> y reciben los roles de su gremio o alianza.') }} />
            )}
          </p>
        </div>
      </div>
      <div className="kf-hero-actions">
        <label className="kf-switch">
          <input type="checkbox" checked={s.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          <span className="kf-switch-track" aria-hidden="true" />
          <span className="small">{s.enabled ? t('Activado') : t('Desactivado')}</span>
        </label>
      </div>
    </div>
  );
}

/** Los tres pasos del vínculo, para quien aún no lo ha activado. */
function HowItWorks({ syncHours }: { syncHours: number }) {
  const steps: Array<{ icon: IconName; title: string; text: string }> = [
    { icon: 'chat', title: t('El jugador usa /vincular'), text: t('Escribe el nombre de su personaje en Discord y el bot lo busca en la API de Albion.') },
    { icon: 'user', title: t('Un oficial lo aprueba'), text: t('Si quieres, con un botón en Discord o desde aquí. Así nadie se hace pasar por otro.') },
    {
      icon: 'shield',
      title: t('El bot da y quita roles'),
      text: syncHours === 1
        ? t('Los de su gremio o alianza. Lo revisa cada hora y se los quita si se va.')
        : t('Los de su gremio o alianza. Lo revisa cada {n} horas y se los quita si se va.', { n: syncHours }),
    },
  ];
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>{t('Cómo funciona')}</h2>
      <div className="al-steps">
        {steps.map((st, i) => (
          <div key={st.title} className="al-step">
            <div className="al-step-icon"><Icon name={st.icon} size={20} /><span className="al-step-n">{i + 1}</span></div>
            <strong>{st.title}</strong>
            <span className="muted small">{st.text}</span>
          </div>
        ))}
      </div>
      <p className="muted small" style={{ margin: 0 }}>{t('Actívalo arriba y guarda para empezar.')}</p>
    </div>
  );
}

function Kpi({ value, label, hint, tone }: { value: number | string; label: string; hint: string; tone?: 'gold' | 'warn' }) {
  return (
    <div className={`kpi${tone ? ` kpi-${tone}` : ''}`}>
      <div className="kpi-value">{value}</div>
      <div className="kpi-label">{label}</div>
      <div className="muted small">{hint}</div>
    </div>
  );
}

/** "25 min", "3 h", "2 d" desde un momento pasado. */
function agoShort(ms: number): string {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} d`;
}

/** Inicial del nombre para el círculo de cada jugador. */
function Initial({ name }: { name: string }) {
  const ch = [...name.replace(/^\[[^\]]*\]\s*/, '')].find((c) => /\p{L}|\p{N}/u.test(c)) ?? '?';
  return <span className="al-initial">{ch.toUpperCase()}</span>;
}

function RoleSelect({ value, onChange, roles, empty }: { value: string | null; onChange: (v: string | null) => void; roles: GuildData['discord']['roles']; empty: string }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{empty}</option>
      {roles.map((r) => (
        <option key={r.id} value={r.id}>@{r.name}</option>
      ))}
    </select>
  );
}

/**
 * Qué rol recibe cada vinculado (editable en el sitio), el buscador para añadir gremios o alianzas
 * y la última revisión con su botón.
 */
function RolesCard({ s, set, albion, data, run, dirty }: { s: AlbionSettings; set: SetS; albion: AlbionData; data: GuildData; run: Run; dirty: boolean }) {
  const roles = data.discord.roles;
  const atLimit = s.rules.length >= albion.limits.maxRules;
  const moreRules = upgradeWith(data.plan, (l) => l.albionRoleRules > albion.limits.maxRules);
  const live = albion.settings.enabled;
  const updateRule = (next: AlbionRoleRule) => set({ rules: s.rules.map((x) => (x.id === next.id ? next : x)) });

  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Roles automáticos')}</h2>
        <span className="muted small">{t('{n} de {max}', { n: s.rules.length, max: albion.limits.maxRules })}</span>
      </div>

      <div className="al-rules">
        <div className="al-rule">
          <span className="al-rule-from">
            <span className="al-rule-icon"><Icon name="albion" /></span>
            <span className="pt-ellipsis">
              {t('Todo vinculado')}
              <span className="muted small"> · {t('esté o no en tu gremio')}</span>
            </span>
          </span>
          <span className="al-arrow">→</span>
          <RoleSelect value={s.linkedRoleId} onChange={(v) => set({ linkedRoleId: v })} roles={roles} empty={t('Ningún rol')} />
          <span className="al-rule-x" />
        </div>
        {s.rules.map((r, i) => {
          const off = i >= albion.limits.maxRules;
          return (
            <div key={r.id} className={`al-rule${off ? ' off' : ''}${r.roleId ? '' : ' missing'}`} title={off ? t('No se aplica con tu plan') : undefined}>
              <span className="al-rule-from">
                <span className="al-rule-icon"><Icon name={r.kind === 'guild' ? 'shield' : 'users'} /></span>
                <span className="pt-ellipsis">
                  {r.name}
                  {r.tag ? ` [${r.tag}]` : ''}
                  <span className="muted small"> · {r.kind === 'guild' ? t('gremio') : t('alianza')}</span>
                </span>
              </span>
              <span className="al-arrow">→</span>
              <RoleSelect value={r.roleId || null} onChange={(v) => updateRule({ ...r, roleId: v ?? '' })} roles={roles} empty={t('Elige el rol…')} />
              <button className="al-rule-x" aria-label={t('Quitar {name}', { name: r.name })} onClick={() => set({ rules: s.rules.filter((x) => x.id !== r.id) })}><Icon name="close" size={14} /></button>
            </div>
          );
        })}
      </div>

      {atLimit ? (
        <p className="muted small" style={{ margin: 0 }}>
          {albion.limits.maxRules === 1 ? t('Tu plan permite 1 regla') : t('Tu plan permite {n} reglas', { n: albion.limits.maxRules })}
          {moreRules ? t('. Con {plan}, hasta {n} gremios o alianzas.', { plan: tierLabel(moreRules), n: data.plan.allLimits[moreRules].albionRoleRules }) : '.'}
        </p>
      ) : (
        <AlbionGuildSearch
          guildId={data.guild.id}
          server={s.server}
          actions={(g, done) => {
            const has = (kind: AlbionRoleRule['kind'], id: string) => s.rules.some((r) => r.kind === kind && r.albionId === id);
            const add = (rule: Omit<AlbionRoleRule, 'id' | 'roleId'>) => {
              set({ rules: [...s.rules, { ...rule, id: newId(), roleId: '' }] });
              done();
            };
            return (
              <>
                <button className="btn-sm" disabled={has('guild', g.id)} onClick={() => add({ kind: 'guild', albionId: g.id, name: g.name })}>{t('Por gremio')}</button>
                {g.alliance && (
                  <button
                    className="btn-sm"
                    disabled={has('alliance', g.alliance.id)}
                    onClick={() => add({ kind: 'alliance', albionId: g.alliance!.id, name: g.alliance!.name, tag: g.alliance!.tag || undefined })}
                  >
                    {t('Por alianza')}
                  </button>
                )}
              </>
            );
          }}
        />
      )}

      {live && <SyncStatus albion={albion} guildId={data.guild.id} run={run} dirty={dirty} />}
    </div>
  );
}

/** Última revisión de roles, con el botón para revisar a mano y los roles retenidos. */
function SyncStatus({ albion, guildId, run, dirty }: { albion: AlbionData; guildId: string; run: Run; dirty: boolean }) {
  const last = albion.sync.last;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const [busy, setBusy] = useState(false);
  const sync = async (confirmRemovals: boolean) => {
    setBusy(true);
    await run(() => api.syncAlbion(guildId, confirmRemovals), t('Revisión terminada'));
    setBusy(false);
  };
  const wait = Math.max(0, Math.ceil((albion.sync.manualAvailableAt - now) / 60_000));

  return (
    <div className="al-syncbox">
      <div className="row" style={{ gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {last ? (
            <span className="small" dangerouslySetInnerHTML={{ __html: t('Última revisión <strong>{date}</strong>', { date: fmtDate(last.at, true) }) }} />
          ) : (
            <span className="muted small">{t('Todavía no se ha hecho ninguna revisión.')}</span>
          )}
        </div>
        <button
          className="btn-sm"
          disabled={busy || wait > 0 || dirty}
          title={dirty ? t('Guarda los cambios antes de revisar') : undefined}
          onClick={() => void sync(false)}
        >
          {busy ? t('Revisando…') : wait > 0 ? t('Revisar ahora (en {n} min)', { n: wait }) : t('Revisar ahora')}
        </button>
      </div>
      {last && (
        <div className="al-chips">
          <span className="al-chip">{t('{n} revisados', { n: last.checked })}</span>
          <span className="al-chip al-plus">{t('＋ {n} roles dados', { n: last.added })}</span>
          <span className="al-chip al-minus">{t('− {n} quitados', { n: last.removed })}</span>
          {last.left > 0 && <span className="al-chip">{t('{n} salieron del servidor', { n: last.left })}</span>}
        </div>
      )}
      {last && last.problems.length > 0 && (
        <div className="notice">
          {last.problems.map((p) => (
            <div key={p}>{tServer(p)}</div>
          ))}
        </div>
      )}
      {last && last.held > 0 && (
        <div className="al-held">
          <span dangerouslySetInnerHTML={{ __html: t('<strong>{n} roles retenidos</strong>: se iban a quitar muchos de golpe y el bot esperó por si era un fallo de la API. Si de verdad se fueron del gremio, confírmalo.', { n: last.held }) }} />
          <button className="btn-sm btn-danger" disabled={busy} onClick={() => void sync(true)}>{t('Confirmar y quitar')}</button>
        </div>
      )}
      <span className="muted small">{t('Un rol solo se quita tras dos revisiones seguidas sin el jugador en el gremio, por si la API de Albion falla.')}</span>
    </div>
  );
}

/** Servidor, canal de registro, oficiales y las opciones del vínculo. */
function SettingsCard({ s, set, data }: { s: AlbionSettings; set: SetS; data: GuildData }) {
  const roles = data.discord.roles;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>{t('Ajustes')}</h2>
      <div className="field" style={{ display: 'grid', gap: 6 }}>
        <span className="small muted" style={{ fontWeight: 500 }}>{t('Servidor de Albion')}</span>
        <div className="segmented" role="radiogroup" aria-label={t('Servidor de Albion')} style={{ justifySelf: 'start' }}>
          {SERVERS.map((v) => (
            <button key={v} role="radio" aria-checked={s.server === v} className={s.server === v ? 'active' : ''} onClick={() => set({ server: v })}>
              {t(ALBION_SERVER_LABEL[v])}
            </button>
          ))}
        </div>
        <span className="muted small" dangerouslySetInnerHTML={{ __html: t('Donde se buscan los gremios y el que se propone en <code>/vincular</code>.') }} />
      </div>
      <label className="field">
        {t('Canal de registro')}
        <select value={s.logChannelId ?? ''} onChange={(e) => set({ logChannelId: e.target.value || null })}>
          <option value="">{t('Ninguno')}</option>
          {data.discord.channels.map((c) => (
            <option key={c.id} value={c.id}>#{c.name}{c.botCanSend ? '' : t(' (el bot no puede escribir)')}</option>
          ))}
        </select>
        <span className="muted small">{t('Llegan las solicitudes con botones para aprobar, los avisos de personajes reclamados dos veces y los roles quitados.')}</span>
      </label>

      <div className="ar-option">
        <div>
          <strong>{t('Un oficial aprueba cada vínculo')}</strong>
          <span className="muted small">{t('La API de Albion no permite comprobar que un personaje es de quien lo reclama. Con la aprobación, nadie recibe roles por vincular el personaje de otro. Los aceptados en un ticket de reclutamiento con ese personaje se aprueban solos.')}</span>
        </div>
        <Switch checked={s.requireApproval} onChange={(v) => set({ requireApproval: v })} label={t('Un oficial aprueba cada vínculo')} />
      </div>
      {s.requireApproval && (
        <label className="field" style={{ marginLeft: 12 }}>
          {t('Rol de oficiales')}
          <RoleSelect value={s.officerRoleId} onChange={(v) => set({ officerRoleId: v })} roles={roles} empty={t('Solo con Gestionar servidor')} />
          <span className="muted small">{t('Aprueba y rechaza solicitudes desde Discord.')}</span>
        </label>
      )}
      <div className="ar-option">
        <div>
          <strong>{t('Poner como apodo el nombre del personaje')}</strong>
          <span className="muted small">{t('Así en Discord se ve quién es quién en el juego.')}</span>
        </div>
        <Switch checked={s.setNickname} onChange={(v) => set({ setNickname: v })} label={t('Poner como apodo el nombre del personaje')} />
      </div>
    </div>
  );
}

/**
 * Buscador de gremios de Albion del panel. actions dibuja los botones de cada resultado; al
 * llamar a done() se limpian la búsqueda y los resultados.
 */
export function AlbionGuildSearch({
  guildId,
  server,
  actions,
}: {
  guildId: string;
  server: AlbionServer;
  actions: (g: AlbionGuildMatch, done: () => void) => ReactNode;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<AlbionGuildMatch[] | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const search = async () => {
    if (q.trim().length < 2) return;
    setBusy(true);
    try {
      setResults(await api.searchAlbionGuilds(guildId, server, q.trim()));
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const done = () => {
    setResults(null);
    setQ('');
  };

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row">
        <input
          placeholder={t('Buscar gremio en {server}…', { server: t(ALBION_SERVER_LABEL[server]) })}
          value={q}
          maxLength={40}
          style={{ flex: 1, minWidth: 180 }}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void search()}
        />
        <button className="btn-sm" disabled={busy || q.trim().length < 2} onClick={() => void search()}>
          {busy ? t('Buscando…') : t('Buscar')}
        </button>
      </div>
      {results && results.length === 0 && <p className="muted small" style={{ margin: 0 }}>{t('No hay gremios con ese nombre.')}</p>}
      {results && results.length > 0 && (
        <div className="list">
          {results.map((g) => (
            <div key={g.id} className="list-item">
              <div style={{ flex: 1, minWidth: 160 }}>
                <strong>{g.name}</strong>
                {g.alliance && <span className="muted small"> · {t('alianza {name}', { name: g.alliance.name + (g.alliance.tag ? ` [${g.alliance.tag}]` : '') })}</span>}
              </div>
              {actions(g, done)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

type Link = AlbionData['links'][number];

const killboardUrl = (playerId: string) => `https://albiononline.com/killboard/player/${playerId}`;

function PendingCard({ pending, guildId, run }: { pending: Link[]; guildId: string; run: Run }) {
  return (
    <div className="card stack pt-pending">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Por aprobar')}</h2>
        <span className="muted small">{t('Comprueba en el killboard que el personaje es suyo')}</span>
      </div>
      <div className="pt-pending-list">
        {pending.map((l) => (
          <div key={l.userId} className="al-row al-row-pending">
            <Initial name={l.userName} />
            <div style={{ minWidth: 0 }}>
              <div className="pt-ellipsis">
                <strong>{l.userName}</strong> <span className="muted">→</span> <strong>{l.name}</strong>
              </div>
              <div className="muted small pt-ellipsis">
                {l.guildName ?? t('Sin gremio')}
                {l.allianceTag ? ` [${l.allianceTag}]` : ''} · {t(ALBION_SERVER_LABEL[l.server])} · {t('pedido {date}', { date: fmtDate(l.createdAt, true) })}
              </div>
            </div>
            <div className="al-actions">
              <a className="btn btn-sm btn-ghost" href={killboardUrl(l.playerId)} target="_blank" rel="noopener noreferrer">{t('Killboard')}</a>
              <button className="btn-sm btn-ghost pg-cancel" onClick={() => void run(() => api.rejectAlbionLink(guildId, l.userId), t('Solicitud rechazada'))}>{t('Rechazar')}</button>
              <button className="btn-sm btn-primary" onClick={() => void run(() => api.approveAlbionLink(guildId, l.userId), t('Vínculo aprobado'))}>{t('Aprobar')}</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function LinksCard({ albion, guildId, run }: { albion: AlbionData; guildId: string; run: Run }) {
  const [filter, setFilter] = useState('');
  const [view, setView] = useState<'all' | 'in' | 'out'>('all');
  const all = albion.links.filter((l) => l.status === 'verified');
  const outside = all.filter((l) => l.losingRoles).length;
  const list = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return all
      .filter((l) => (view === 'all' ? true : view === 'out' ? l.losingRoles : !l.losingRoles))
      .filter((l) => !f || l.name.toLowerCase().includes(f) || l.userName.toLowerCase().includes(f) || (l.guildName ?? '').toLowerCase().includes(f))
      .sort((a, b) => Number(b.losingRoles) - Number(a.losingRoles) || a.name.localeCompare(b.name));
  }, [all, filter, view]);

  const unlink = (l: Link) => {
    if (!confirm(t('¿Quitar el vínculo de {user} con {name}? Se le quitarán los roles de Albion.', { user: l.userName, name: l.name }))) return;
    void run(() => api.deleteAlbionLink(guildId, l.userId), t('Vínculo quitado'));
  };
  const verifiedLabel = (by: string | null) => (by === 'auto' ? t('sin aprobación') : by === 'ticket' ? t('por ticket') : t('aprobado'));

  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Miembros vinculados')}</h2>
        <input className="al-filter" placeholder={t('Buscar jugador, personaje o gremio…')} value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <div className="segmented" role="tablist" aria-label={t('Filtrar vinculados')} style={{ justifySelf: 'start' }}>
        <button role="tab" aria-selected={view === 'all'} className={view === 'all' ? 'active' : ''} onClick={() => setView('all')}>
          {t('Todos')} <span className="lt-count muted-count">{all.length}</span>
        </button>
        <button role="tab" aria-selected={view === 'in'} className={view === 'in' ? 'active' : ''} onClick={() => setView('in')}>{t('En el gremio')}</button>
        <button role="tab" aria-selected={view === 'out'} className={view === 'out' ? 'active' : ''} onClick={() => setView('out')}>
          {t('Fuera del gremio')} {outside > 0 && <span className="lt-count al-count-out">{outside}</span>}
        </button>
      </div>
      {list.length === 0 ? (
        <div className="pt-empty">
          <Icon name={filter || view !== 'all' ? 'search' : 'albion'} size={28} />
          <strong>{filter || view !== 'all' ? t('Nadie coincide') : t('Nadie se ha vinculado todavía')}</strong>
          {!filter && view === 'all' && <span className="muted small">{t('Diles que usen /vincular en Discord.')}</span>}
        </div>
      ) : (
        <div className="al-list">
          {list.map((l) => (
            <div key={l.userId} className={`al-row${l.losingRoles ? ' al-row-out' : ''}`}>
              <Initial name={l.userName} />
              <div style={{ minWidth: 0 }}>
                <div className="pt-ellipsis">
                  <a className="al-name" href={killboardUrl(l.playerId)} target="_blank" rel="noopener noreferrer" title={t('Ver en el killboard')}>{l.name}</a>{' '}
                  <span className="muted small">· {l.userName}</span>
                </div>
                <div className="muted small pt-ellipsis">
                  {verifiedLabel(l.verifiedBy)} · {t('revisado {ago}', { ago: l.checkedAt ? agoShort(l.checkedAt) : '—' })}
                </div>
              </div>
              <span className={`al-guild${l.losingRoles ? ' out' : ''}`} title={l.losingRoles ? t('Ya no está en el gremio: perderá los roles en la próxima revisión') : undefined}>
                {l.losingRoles ? '' : ''}
                {l.guildName ?? t('Sin gremio')}
                {l.allianceTag ? ` [${l.allianceTag}]` : ''}
              </span>
              <button className="btn-sm btn-ghost pg-cancel" onClick={() => unlink(l)}>{t('Desvincular')}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
