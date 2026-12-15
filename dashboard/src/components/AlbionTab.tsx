/**
 * Pestaña "Vincular personaje": vínculo de cuentas de Discord con personajes de Albion, roles automáticos por
 * gremio o alianza, solicitudes pendientes y lista de vinculados. Los jugadores se vinculan en
 * Discord con /vincular; aquí se configura y se revisa.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api';
import { ALBION_SERVER_LABEL, fmtDate, tierLabel, upgradeWith } from '../types';
import type { AlbionData, AlbionGuildMatch, AlbionRoleRule, AlbionServer, AlbionSettings, GuildData } from '../types';
import { useToast } from './Toast';
import { t, tServer } from '../i18n';

type Run = (fn: () => Promise<AlbionData>, okText?: string) => Promise<boolean>;

const SERVERS: AlbionServer[] = ['americas', 'europe', 'asia'];

// Id local para una regla nueva, del mismo formato que los demás ids del panel.
const newId = () => `r${Math.random().toString(36).slice(2, 10)}`;

/** Carga el vínculo de Albion del servidor y muestra sus secciones. */
export function AlbionTab({ data }: { data: GuildData }) {
  const guildId = data.guild.id;
  const [albion, setAlbion] = useState<AlbionData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.albion(guildId).then(setAlbion, (e: Error) => setError(e.message));
  }, [guildId]);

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
  if (!albion) return <p className="muted">{t('Cargando vínculos…')}</p>;

  const settings = <SettingsCard albion={albion} data={data} run={run} />;
  if (!albion.settings.enabled) return <div className="stack"><div className="card">{settings}</div></div>;

  const pending = albion.links.filter((l) => l.status === 'pending');
  const verified = albion.links.filter((l) => l.status === 'verified');
  const outside = verified.filter((l) => l.losingRoles).length;
  const last = albion.sync.last;

  return (
    <div className="stack">
      <div className="kpis">
        <Kpi value={verified.length} label={t('Vinculados')} hint={t('con su personaje')} />
        <Kpi value={pending.length} label={t('Por aprobar')} hint={pending.length ? t('esperan a un oficial') : t('nada pendiente')} tone={pending.length ? 'gold' : undefined} />
        <Kpi value={outside} label={t('Fuera del gremio')} hint={outside ? t('perderán sus roles') : t('todos en su sitio')} tone={outside ? 'warn' : undefined} />
        <Kpi value={last ? agoShort(last.at) : '—'} label={t('Última revisión')} hint={albion.limits.syncHours === 1 ? t('cada hora') : t('cada {n} h', { n: albion.limits.syncHours })} />
      </div>
      {albion.issues.length > 0 && (
        <div className="notice">
          {albion.issues.map((i) => (
            <div key={i}>⚠️ {tServer(i)}</div>
          ))}
        </div>
      )}
      {pending.length > 0 && <PendingCard pending={pending} guildId={guildId} run={run} />}
      <SyncCard albion={albion} data={data} guildId={guildId} run={run} />
      <LinksCard albion={albion} guildId={guildId} run={run} />
      <details className="card pt-settings">
        <summary>
          <strong>{t('⚙️ Ajustes y roles por gremio')}</strong>
          <span className="muted small">
            {' '}· {t(ALBION_SERVER_LABEL[albion.settings.server])} · {albion.settings.requireApproval ? t('con aprobación') : t('sin aprobación')} ·{' '}
            {albion.settings.rules.length === 1 ? t('1 regla') : t('{n} reglas', { n: albion.settings.rules.length })}
          </span>
        </summary>
        <div style={{ marginTop: 16 }}>{settings}</div>
      </details>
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

function SettingsCard({ albion, data, run }: { albion: AlbionData; data: GuildData; run: Run }) {
  const [s, setS] = useState<AlbionSettings>(albion.settings);
  useEffect(() => setS(albion.settings), [albion.settings]);
  const dirty = JSON.stringify(s) !== JSON.stringify(albion.settings);
  const roles = data.discord.roles;
  const atLimit = s.rules.length >= albion.limits.maxRules;
  const moreRules = upgradeWith(data.plan, (l) => l.albionRoleRules > albion.limits.maxRules);

  const roleSelect = (value: string | null, onChange: (v: string | null) => void, empty = t('Ninguno')) => (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{empty}</option>
      {roles.map((r) => (
        <option key={r.id} value={r.id}>{r.name}</option>
      ))}
    </select>
  );

  const save = () =>
    void run(() =>
      api.saveAlbionSettings(data.guild.id, { ...s, rules: s.rules.map(({ id, kind, albionId, roleId }) => ({ id, kind, albionId, roleId })) })
    );

  return (
    <div className="stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Vincular personaje')}</h2>
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
          {t('Activado')}
        </label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        <span
          dangerouslySetInnerHTML={{
            __html:
              albion.limits.syncHours === 1
                ? t('Cada jugador conecta su Discord con su personaje usando <code>/vincular</code>. El bot le da los roles de su gremio o su alianza del juego y se los quita si se va: lo revisa cada hora. Un rol solo se quita tras dos revisiones seguidas sin el jugador en el gremio, por si la API de Albion falla.')
                : t('Cada jugador conecta su Discord con su personaje usando <code>/vincular</code>. El bot le da los roles de su gremio o su alianza del juego y se los quita si se va: lo revisa cada {n} horas (más seguido con un plan de pago). Un rol solo se quita tras dos revisiones seguidas sin el jugador en el gremio, por si la API de Albion falla.', { n: albion.limits.syncHours }),
          }}
        />
      </p>
      {s.enabled && (
        <>
          <div className="grid-2">
            <label className="field">
              {t('Servidor de Albion')}
              <select value={s.server} onChange={(e) => setS({ ...s, server: e.target.value as AlbionServer })}>
                {SERVERS.map((v) => (
                  <option key={v} value={v}>{t(ALBION_SERVER_LABEL[v])}</option>
                ))}
              </select>
              <span className="muted small" dangerouslySetInnerHTML={{ __html: t('Donde se buscan los gremios y el que se propone en <code>/vincular</code>.') }} />
            </label>
            <label className="field">
              {t('Canal de registro')}
              <select value={s.logChannelId ?? ''} onChange={(e) => setS({ ...s, logChannelId: e.target.value || null })}>
                <option value="">{t('Ninguno')}</option>
                {data.discord.channels.map((c) => (
                  <option key={c.id} value={c.id}>#{c.name}{c.botCanSend ? '' : t(' (el bot no puede escribir)')}</option>
                ))}
              </select>
              <span className="muted small">{t('Llegan las solicitudes con botones para aprobar, los avisos de personajes reclamados dos veces y los roles quitados.')}</span>
            </label>
            <label className="field">
              {t('Rol de oficiales')}
              {roleSelect(s.officerRoleId, (v) => setS({ ...s, officerRoleId: v }), t('Solo con Gestionar servidor'))}
              <span className="muted small">{t('Aprueba y rechaza solicitudes desde Discord.')}</span>
            </label>
            <label className="field">
              {t('Rol de vinculado')}
              {roleSelect(s.linkedRoleId, (v) => setS({ ...s, linkedRoleId: v }))}
              <span className="muted small">{t('Para todos los vinculados, estén o no en tu gremio.')}</span>
            </label>
          </div>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.requireApproval} onChange={(e) => setS({ ...s, requireApproval: e.target.checked })} />
            {t('Un oficial aprueba cada vínculo')}
          </label>
          <p className="muted small" style={{ margin: '-8px 0 0 26px' }}>
            {t('La API de Albion no permite comprobar que un personaje es de quien lo reclama. Con la aprobación, nadie recibe roles por vincular el personaje de otro. Los aceptados en un ticket de reclutamiento con ese personaje se aprueban solos.')}
          </p>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.setNickname} onChange={(e) => setS({ ...s, setNickname: e.target.checked })} />
            {t('Poner como apodo el nombre del personaje')}
          </label>

          <h3 style={{ margin: '8px 0 0' }}>{t('Roles por gremio o alianza')}</h3>
          {s.rules.length === 0 && <p className="muted small" style={{ margin: 0 }}>{t('Sin reglas: los vinculados solo reciben el rol de vinculado.')}</p>}
          <div className="list">
            {s.rules.map((r, i) => (
              <RuleRow
                key={r.id}
                rule={r}
                inactive={i >= albion.limits.maxRules}
                roleSelect={roleSelect}
                onChange={(next) => setS({ ...s, rules: s.rules.map((x) => (x.id === r.id ? next : x)) })}
                onRemove={() => setS({ ...s, rules: s.rules.filter((x) => x.id !== r.id) })}
              />
            ))}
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
                const add = (rule: Omit<AlbionRoleRule, 'id' | 'roleId'>) => {
                  setS({ ...s, rules: [...s.rules, { ...rule, id: newId(), roleId: '' }] });
                  done();
                };
                return (
                  <>
                    <button className="btn-sm" onClick={() => add({ kind: 'guild', albionId: g.id, name: g.name })}>{t('Rol por gremio')}</button>
                    {g.alliance && (
                      <button className="btn-sm" onClick={() => add({ kind: 'alliance', albionId: g.alliance!.id, name: g.alliance!.name, tag: g.alliance!.tag || undefined })}>
                        {t('Rol por alianza')}
                      </button>
                    )}
                  </>
                );
              }}
            />
          )}
        </>
      )}
      <div className="row">
        <span className="spacer" />
        <button className="btn-primary" disabled={!dirty || s.rules.some((r) => !r.roleId)} onClick={save}>
          {t('Guardar')}
        </button>
      </div>
    </div>
  );
}

function RuleRow({
  rule,
  inactive,
  roleSelect,
  onChange,
  onRemove,
}: {
  rule: AlbionRoleRule;
  inactive: boolean;
  roleSelect: (value: string | null, onChange: (v: string | null) => void, empty?: string) => ReactNode;
  onChange: (r: AlbionRoleRule) => void;
  onRemove: () => void;
}) {
  return (
    <div className="list-item">
      <span className="emoji">{rule.kind === 'guild' ? '🛡️' : '🤝'}</span>
      <div style={{ flex: 1, minWidth: 160 }}>
        <strong>{rule.name}</strong>
        {rule.tag && <span className="muted"> [{rule.tag}]</span>}
        <div className="muted small">{rule.kind === 'guild' ? t('Gremio') : t('Alianza')}{inactive ? t(' · no se aplica con tu plan') : ''}</div>
      </div>
      <div style={{ minWidth: 180 }}>{roleSelect(rule.roleId || null, (v) => onChange({ ...rule, roleId: v ?? '' }), t('Elige el rol…'))}</div>
      <button className="btn-sm btn-danger" onClick={onRemove}>{t('Quitar')}</button>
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

function SyncCard({ albion, data, guildId, run }: { albion: AlbionData; data: GuildData; guildId: string; run: Run }) {
  const last = albion.sync.last;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const [busy, setBusy] = useState(false);
  const sync = async (confirmRemovals: boolean) => {
    setBusy(true);
    await run(() => api.syncAlbion(guildId, confirmRemovals), t('Revisión terminada'));
    setBusy(false);
  };
  const wait = Math.max(0, Math.ceil((albion.sync.manualAvailableAt - now) / 60_000));
  const roleName = (id: string | null) => data.discord.roles.find((r) => r.id === id)?.name;
  const { rules, linkedRoleId } = albion.settings;

  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('🔄 Roles automáticos')}</h2>
        <button className="btn-sm" style={{ marginLeft: 'auto' }} disabled={busy || wait > 0} onClick={() => void sync(false)}>
          {busy ? t('Revisando…') : wait > 0 ? t('Revisar ahora (en {n} min)', { n: wait }) : t('Revisar ahora')}
        </button>
      </div>

      <div className="al-rules">
        {linkedRoleId && (
          <div className="al-rule">
            <span className="al-rule-from">{t('🔗 Todo vinculado')}</span>
            <span className="al-arrow">→</span>
            <span className="al-role">@{roleName(linkedRoleId) ?? t('rol borrado')}</span>
          </div>
        )}
        {rules.map((r, i) => (
          <div key={r.id} className={`al-rule${i >= albion.limits.maxRules ? ' off' : ''}`}>
            <span className="al-rule-from">
              {r.kind === 'guild' ? '🛡️' : '🤝'} {r.name}
              {r.tag ? ` [${r.tag}]` : ''}
              <span className="muted small"> · {r.kind === 'guild' ? t('gremio') : t('alianza')}</span>
            </span>
            <span className="al-arrow">→</span>
            <span className="al-role">@{roleName(r.roleId) ?? t('rol borrado')}</span>
          </div>
        ))}
        {!linkedRoleId && rules.length === 0 && (
          <p className="muted small" style={{ margin: 0 }}>{t('Todavía no das roles automáticos. Añádelos en «Ajustes y roles por gremio».')}</p>
        )}
      </div>

      {!last ? (
        <p className="muted small" style={{ margin: 0 }}>{t('Todavía no se ha hecho ninguna revisión.')}</p>
      ) : (
        <>
          <div className="al-sync small">
            <span dangerouslySetInnerHTML={{ __html: t('Última revisión <strong>{date}</strong>', { date: fmtDate(last.at, true) }) }} />
            <span>{t('👀 {n} revisados', { n: last.checked })}</span>
            <span className="al-plus">{t('＋ {n} roles dados', { n: last.added })}</span>
            <span className="al-minus">{t('− {n} quitados', { n: last.removed })}</span>
            {last.left > 0 && <span>{t('🚪 {n} salieron del servidor', { n: last.left })}</span>}
          </div>
          {last.problems.length > 0 && (
            <div className="notice">
              {last.problems.map((p) => (
                <div key={p}>⚠️ {tServer(p)}</div>
              ))}
            </div>
          )}
          {last.held > 0 && (
            <div className="al-held">
              <span dangerouslySetInnerHTML={{ __html: t('⏸️ <strong>{n} roles retenidos</strong>: se iban a quitar muchos de golpe y el bot esperó por si era un fallo de la API. Si de verdad se fueron del gremio, confírmalo.', { n: last.held }) }} />
              <button className="btn-sm btn-danger" disabled={busy} onClick={() => void sync(true)}>{t('Confirmar y quitar')}</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

type Link = AlbionData['links'][number];

function PendingCard({ pending, guildId, run }: { pending: Link[]; guildId: string; run: Run }) {
  return (
    <div className="card stack pt-pending">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('🙋 Por aprobar')}</h2>
        <span className="muted small">{t('Comprueba en el killboard que el personaje es suyo')}</span>
      </div>
      <div className="pt-pending-list">
        {pending.map((l) => (
          <div key={l.userId} className="al-row al-row-pending">
            <Initial name={l.userName} />
            <div style={{ minWidth: 0 }}>
              <div className="pt-ellipsis">
                <strong>{l.userName}</strong> <span className="muted">→</span> 🎮 <strong>{l.name}</strong>
              </div>
              <div className="muted small pt-ellipsis">
                {l.guildName ?? t('Sin gremio')}
                {l.allianceTag ? ` [${l.allianceTag}]` : ''} · {t(ALBION_SERVER_LABEL[l.server])} · {t('pedido {date}', { date: fmtDate(l.createdAt, true) })}
              </div>
            </div>
            <div className="al-actions">
              <a className="btn btn-sm btn-ghost" href={`https://albiononline.com/killboard/player/${l.playerId}`} target="_blank" rel="noopener noreferrer">{t('Killboard')}</a>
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
        <h2 style={{ margin: 0 }}>{t('👥 Miembros vinculados')}</h2>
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
          <div style={{ fontSize: '2rem' }}>{filter || view !== 'all' ? '🔍' : '🔗'}</div>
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
                  <strong>{l.name}</strong> <span className="muted small">· {l.userName}</span>
                </div>
                <div className="muted small pt-ellipsis">
                  {verifiedLabel(l.verifiedBy)} · {t('revisado {ago}', { ago: l.checkedAt ? agoShort(l.checkedAt) : '—' })}
                </div>
              </div>
              <span className={`al-guild${l.losingRoles ? ' out' : ''}`} title={l.losingRoles ? t('Ya no está en el gremio: perderá los roles en la próxima revisión') : undefined}>
                {l.losingRoles ? '⚠️ ' : ''}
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
