/**
 * Pestaña "Albion": vínculo de cuentas de Discord con personajes de Albion, roles automáticos por
 * gremio o alianza, solicitudes pendientes y lista de vinculados. Los jugadores se vinculan en
 * Discord con /vincular; aquí se configura y se revisa.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api';
import { ALBION_SERVER_LABEL, fmtDate } from '../types';
import type { AlbionData, AlbionGuildMatch, AlbionRoleRule, AlbionServer, AlbionSettings, GuildData } from '../types';
import { useToast } from './Toast';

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
    async (fn, okText = 'Guardado') => {
      try {
        const next = await fn();
        setAlbion(next);
        if (next.problems?.length) toast(next.problems.join(' '), true);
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
  if (!albion) return <p className="muted">Cargando vínculos…</p>;

  return (
    <div className="stack">
      <SettingsCard albion={albion} data={data} run={run} />
      {albion.settings.enabled && (
        <>
          {albion.issues.length > 0 && (
            <div className="notice">
              {albion.issues.map((i) => (
                <div key={i}>⚠️ {i}</div>
              ))}
            </div>
          )}
          <SyncCard albion={albion} guildId={guildId} run={run} />
          <LinksCard albion={albion} guildId={guildId} run={run} />
        </>
      )}
    </div>
  );
}

function SettingsCard({ albion, data, run }: { albion: AlbionData; data: GuildData; run: Run }) {
  const [s, setS] = useState<AlbionSettings>(albion.settings);
  useEffect(() => setS(albion.settings), [albion.settings]);
  const dirty = JSON.stringify(s) !== JSON.stringify(albion.settings);
  const roles = data.discord.roles;
  const atLimit = s.rules.length >= albion.limits.maxRules;
  const premium = data.plan.tier === 'premium';

  const roleSelect = (value: string | null, onChange: (v: string | null) => void, empty = 'Ninguno') => (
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
    <div className="card stack">
      <div className="card-head">
        <h2 style={{ margin: 0 }}>Vínculo de cuentas</h2>
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
          Activado
        </label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Cada jugador conecta su Discord con su personaje usando <code>/vincular</code>. El bot le da los roles de su gremio o su alianza del juego y se los quita
        si se va: lo revisa cada {albion.limits.syncHours === 1 ? 'hora' : `${albion.limits.syncHours} horas`}
        {premium ? '' : ' (cada hora con 💎 Premium)'}. Un rol solo se quita tras dos revisiones seguidas sin el jugador en el gremio, por si la API de Albion falla.
      </p>
      {s.enabled && (
        <>
          <div className="grid-2">
            <label className="field">
              Servidor de Albion
              <select value={s.server} onChange={(e) => setS({ ...s, server: e.target.value as AlbionServer })}>
                {SERVERS.map((v) => (
                  <option key={v} value={v}>{ALBION_SERVER_LABEL[v]}</option>
                ))}
              </select>
              <span className="muted small">Donde se buscan los gremios y el que se propone en <code>/vincular</code>.</span>
            </label>
            <label className="field">
              Canal de registro
              <select value={s.logChannelId ?? ''} onChange={(e) => setS({ ...s, logChannelId: e.target.value || null })}>
                <option value="">Ninguno</option>
                {data.discord.channels.map((c) => (
                  <option key={c.id} value={c.id}>#{c.name}{c.botCanSend ? '' : ' (el bot no puede escribir)'}</option>
                ))}
              </select>
              <span className="muted small">Llegan las solicitudes con botones para aprobar, los avisos de personajes reclamados dos veces y los roles quitados.</span>
            </label>
            <label className="field">
              Rol de oficiales
              {roleSelect(s.officerRoleId, (v) => setS({ ...s, officerRoleId: v }), 'Solo con Gestionar servidor')}
              <span className="muted small">Aprueba y rechaza solicitudes desde Discord.</span>
            </label>
            <label className="field">
              Rol de vinculado
              {roleSelect(s.linkedRoleId, (v) => setS({ ...s, linkedRoleId: v }))}
              <span className="muted small">Para todos los vinculados, estén o no en tu gremio.</span>
            </label>
          </div>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.requireApproval} onChange={(e) => setS({ ...s, requireApproval: e.target.checked })} />
            Un oficial aprueba cada vínculo
          </label>
          <p className="muted small" style={{ margin: '-8px 0 0 26px' }}>
            La API de Albion no permite comprobar que un personaje es de quien lo reclama. Con la aprobación, nadie recibe roles por vincular el personaje de otro.
            Los aceptados en un ticket de reclutamiento con ese personaje se aprueban solos.
          </p>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.setNickname} onChange={(e) => setS({ ...s, setNickname: e.target.checked })} />
            Poner como apodo el nombre del personaje
          </label>

          <h3 style={{ margin: '8px 0 0' }}>Roles por gremio o alianza</h3>
          {s.rules.length === 0 && <p className="muted small" style={{ margin: 0 }}>Sin reglas: los vinculados solo reciben el rol de vinculado.</p>}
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
              Tu plan permite {albion.limits.maxRules} regla{albion.limits.maxRules === 1 ? '' : 's'}
              {premium ? '.' : '. Con 💎 Premium, hasta 5 gremios o alianzas.'}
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
                    <button className="btn-sm" onClick={() => add({ kind: 'guild', albionId: g.id, name: g.name })}>Rol por gremio</button>
                    {g.alliance && (
                      <button className="btn-sm" onClick={() => add({ kind: 'alliance', albionId: g.alliance!.id, name: g.alliance!.name, tag: g.alliance!.tag || undefined })}>
                        Rol por alianza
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
          Guardar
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
        <div className="muted small">{rule.kind === 'guild' ? 'Gremio' : 'Alianza'}{inactive ? ' · no se aplica con tu plan' : ''}</div>
      </div>
      <div style={{ minWidth: 180 }}>{roleSelect(rule.roleId || null, (v) => onChange({ ...rule, roleId: v ?? '' }), 'Elige el rol…')}</div>
      <button className="btn-sm btn-danger" onClick={onRemove}>Quitar</button>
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
          placeholder={`Buscar gremio en ${ALBION_SERVER_LABEL[server]}…`}
          value={q}
          maxLength={40}
          style={{ flex: 1, minWidth: 180 }}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void search()}
        />
        <button className="btn-sm" disabled={busy || q.trim().length < 2} onClick={() => void search()}>
          {busy ? 'Buscando…' : 'Buscar'}
        </button>
      </div>
      {results && results.length === 0 && <p className="muted small" style={{ margin: 0 }}>No hay gremios con ese nombre.</p>}
      {results && results.length > 0 && (
        <div className="list">
          {results.map((g) => (
            <div key={g.id} className="list-item">
              <div style={{ flex: 1, minWidth: 160 }}>
                <strong>{g.name}</strong>
                {g.alliance && <span className="muted small"> · alianza {g.alliance.name}{g.alliance.tag ? ` [${g.alliance.tag}]` : ''}</span>}
              </div>
              {actions(g, done)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SyncCard({ albion, guildId, run }: { albion: AlbionData; guildId: string; run: Run }) {
  const last = albion.sync.last;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const [busy, setBusy] = useState(false);
  const sync = async (confirmRemovals: boolean) => {
    setBusy(true);
    await run(() => api.syncAlbion(guildId, confirmRemovals), 'Revisión terminada');
    setBusy(false);
  };
  const wait = Math.max(0, Math.ceil((albion.sync.manualAvailableAt - now) / 60_000));

  return (
    <div className="card stack">
      <div className="card-head">
        <h2 style={{ margin: 0 }}>Revisión de roles</h2>
        <span className="spacer" />
        <button className="btn-sm" disabled={busy || wait > 0} onClick={() => void sync(false)}>
          {busy ? 'Revisando…' : wait > 0 ? `Revisar ahora (en ${wait} min)` : 'Revisar ahora'}
        </button>
      </div>
      {!last ? (
        <p className="muted small" style={{ margin: 0 }}>Todavía no se ha hecho ninguna revisión.</p>
      ) : (
        <>
          <p className="muted small" style={{ margin: 0 }}>
            Última: {fmtDate(last.at, true)} · {last.checked} revisados · {last.added} roles dados · {last.removed} quitados
            {last.left ? ` · ${last.left} vínculos borrados por salir del servidor` : ''}
          </p>
          {last.problems.length > 0 && (
            <div className="notice">
              {last.problems.map((p) => (
                <div key={p}>⚠️ {p}</div>
              ))}
            </div>
          )}
          {last.held > 0 && (
            <div className="row">
              <span className="muted small" style={{ flex: 1 }}>
                Si de verdad se fueron del gremio, confirma y se quitarán los {last.held} roles retenidos (los que sigan fuera en una revisión nueva).
              </span>
              <button className="btn-sm btn-danger" disabled={busy} onClick={() => void sync(true)}>Confirmar y quitar</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function LinksCard({ albion, guildId, run }: { albion: AlbionData; guildId: string; run: Run }) {
  const [filter, setFilter] = useState('');
  const pending = albion.links.filter((l) => l.status === 'pending');
  const verified = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return albion.links.filter((l) => l.status === 'verified' && (!f || l.name.toLowerCase().includes(f) || l.userName.toLowerCase().includes(f) || (l.guildName ?? '').toLowerCase().includes(f)));
  }, [albion.links, filter]);

  const unlink = (l: AlbionData['links'][number]) => {
    if (!confirm(`¿Quitar el vínculo de ${l.userName} con ${l.name}? Se le quitarán los roles de Albion.`)) return;
    void run(() => api.deleteAlbionLink(guildId, l.userId), 'Vínculo quitado');
  };

  const verifiedLabel = (by: string | null) => (by === 'auto' ? 'sin aprobación' : by === 'ticket' ? 'por ticket' : 'aprobado por un oficial');

  return (
    <>
      {pending.length > 0 && (
        <div className="card stack">
          <div className="card-head">
            <h2 style={{ margin: 0 }}>Solicitudes pendientes ({pending.length})</h2>
          </div>
          <div className="list">
            {pending.map((l) => (
              <div key={l.userId} className="list-item">
                <div style={{ flex: 1, minWidth: 180 }}>
                  <strong>{l.userName}</strong> → {l.name}
                  <div className="muted small">
                    {l.guildName ?? 'Sin gremio'}{l.allianceTag ? ` [${l.allianceTag}]` : ''} · {ALBION_SERVER_LABEL[l.server]} · pedido el {fmtDate(l.createdAt, true)} ·{' '}
                    <a href={`https://albiononline.com/killboard/player/${l.playerId}`} target="_blank" rel="noopener noreferrer">killboard</a>
                  </div>
                </div>
                <button className="btn-sm btn-primary" onClick={() => void run(() => api.approveAlbionLink(guildId, l.userId), 'Vínculo aprobado')}>Aprobar</button>
                <button className="btn-sm btn-danger" onClick={() => void run(() => api.rejectAlbionLink(guildId, l.userId), 'Solicitud rechazada')}>Rechazar</button>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="card stack">
        <div className="card-head">
          <h2 style={{ margin: 0 }}>Vinculados ({albion.links.length - pending.length})</h2>
          <span className="spacer" />
          <input placeholder="Filtrar por nombre o gremio…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ maxWidth: 240 }} />
        </div>
        {verified.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>{filter ? 'Nadie coincide con el filtro.' : 'Nadie se ha vinculado todavía. Diles que usen /vincular en Discord.'}</p>
        ) : (
          <div className="list">
            {verified.map((l) => (
              <div key={l.userId} className="list-item">
                <div style={{ flex: 1, minWidth: 180 }}>
                  <strong>{l.userName}</strong> → {l.name}
                  {l.losingRoles && <span className="badge danger" style={{ marginLeft: 8 }}>Fuera del gremio</span>}
                  <div className="muted small">
                    {l.guildName ?? 'Sin gremio'}{l.allianceTag ? ` [${l.allianceTag}]` : ''} · {ALBION_SERVER_LABEL[l.server]} · {verifiedLabel(l.verifiedBy)} ·
                    revisado {fmtDate(l.checkedAt, true)}
                  </div>
                </div>
                <button className="btn-sm btn-danger" onClick={() => unlink(l)}>Desvincular</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
