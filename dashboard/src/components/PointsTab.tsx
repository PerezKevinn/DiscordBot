/**
 * Pestaña "Puntos": ajustes, ranking, historial de repartos y ajustes manuales. El reparto también
 * se puede hacer desde Discord al terminar una salida.
 */
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { featureTier, fmtDate } from '../types';
import type { GuildData, PointsData, PointsEditor, SeasonId } from '../types';
import { useToast } from './Toast';
import { esc, locale, t } from '../i18n';
import { Icon } from './Icon';

// Como Save, pero para las llamadas que devuelven PointsData.
type Run = (fn: () => Promise<PointsData>, okText?: string) => Promise<boolean>;


/** Carga los puntos del servidor para la temporada elegida y muestra sus secciones. */
export function PointsTab({ data }: { data: GuildData }) {
  const guildId = data.guild.id;
  const [period, setPeriod] = useState<SeasonId>('current');
  const [points, setPoints] = useState<PointsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState<{ userId: string; name: string } | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.points(guildId, period).then(setPoints, (e: Error) => setError(e.message));
  }, [guildId, period]);

  const run: Run = useCallback(
    async (fn, okText = t('Guardado')) => {
      try {
        setPoints(await fn());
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
  if (!points) return <p className="muted">{t('Cargando puntos…')}</p>;

  const pending = points.pending.filter((p) => p.awarded === null);
  const scored = points.pending.filter((p) => p.awarded !== null);
  const totalPts = points.ranking.reduce((n, r) => n + r.points, 0);
  const settings = <SettingsCard points={points} run={(fn) => run(fn)} guildId={guildId} period={period} />;

  return (
    <div className="stack">
      {!points.settings.enabled ? (
        <div className="card">{settings}</div>
      ) : (
        <>
          <div className="kpis">
            <Kpi value={totalPts.toLocaleString(locale())} label={t('Puntos repartidos')} hint={periodHint(points)} />
            <Kpi value={points.ranking.length} label={t('Jugadores')} hint={t('con puntos en el ranking')} />
            <Kpi value={pending.length} label={t('Por puntuar')} hint={t('salidas terminadas')} tone={pending.length ? 'gold' : undefined} />
            <Kpi value={points.ranking[0]?.name ?? '—'} label={t('Líder')} hint={points.ranking[0] ? t('{n} pts', { n: points.ranking[0].points.toLocaleString(locale()) }) : t('todavía nadie')} small />
          </div>

          {pending.length > 0 && (
            <div className="card stack pt-pending">
              <div className="card-head" style={{ marginBottom: 0 }}>
                <h2 style={{ margin: 0 }}>{t('Salidas por puntuar')}</h2>
                <span className="muted small">{t('Se guardan 3 días tras el GG')}</span>
              </div>
              <div className="pt-pending-list">
                {pending.map((p) => (
                  <div key={p.pingId} className="pt-pending-item">
                    <div style={{ minWidth: 0 }}>
                      <strong className="pt-ellipsis">{p.title}</strong>
                      <div className="muted small">
                        {p.contentName} · {p.callerName} · {t('{n} jugadores', { n: p.participants })} · {fmtDate(p.closedAt, true)}
                      </div>
                    </div>
                    <button className="btn-sm btn-primary" onClick={() => setEditing(p.pingId)}>{t('Repartir puntos')}</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <RankingCard points={points} setPeriod={setPeriod} onAdjust={setAdjusting} run={run} guildId={guildId} channels={data.discord.channels} />

          <HistoryCard points={points} run={run} guildId={guildId} period={period} scored={scored} onEdit={setEditing} />

          <details className="card pt-settings">
            <summary>
              <strong>{t('Ajustes de puntos')}</strong>
              <span className="muted small">{t(' · {n} pts por defecto · máximo {max} por salida', { n: points.settings.defaultAward, max: points.settings.maxPerActivity })}</span>
            </summary>
            <div style={{ marginTop: 16 }}>{settings}</div>
          </details>
        </>
      )}

      {editing && (
        <AwardEditor
          guildId={guildId}
          pingId={editing}
          onClose={() => setEditing(null)}
          onSave={async (entries) => {
            if (await run(() => api.saveActivityPoints(guildId, period, editing, entries), t('Puntos guardados'))) setEditing(null);
          }}
        />
      )}

      {adjusting && (
        <AdjustDialog
          target={adjusting}
          onClose={() => setAdjusting(null)}
          onSave={async (body) => {
            if (await run(() => api.adjustPoints(guildId, period, body), t('Ajuste guardado'))) setAdjusting(null);
          }}
        />
      )}
    </div>
  );
}

function periodHint(points: PointsData): string {
  const { season } = points;
  const from = season.start ? fmtDate(season.start) : t('el principio');
  return season.end ? t('{name} · terminada', { name: season.name }) : t('{name} · desde {from}', { name: season.name, from });
}

function Kpi({ value, label, hint, tone, small }: { value: number | string; label: string; hint: string; tone?: 'gold'; small?: boolean }) {
  return (
    <div className={`kpi${tone ? ` kpi-${tone}` : ''}`}>
      <div className={`kpi-value${small ? ' kpi-value-sm' : ''}`} title={String(value)}>{value}</div>
      <div className="kpi-label">{label}</div>
      <div className="muted small">{hint}</div>
    </div>
  );
}

function SettingsCard({ points, run, guildId, period }: { points: PointsData; run: (fn: () => Promise<PointsData>) => Promise<boolean>; guildId: string; period: SeasonId }) {
  const [s, setS] = useState(points.settings);
  useEffect(() => setS(points.settings), [points.settings]);
  const dirty = JSON.stringify(s) !== JSON.stringify(points.settings);
  const valid = Number.isInteger(s.defaultAward) && Number.isInteger(s.maxPerActivity) && s.maxPerActivity >= 1 && s.defaultAward >= 0 && s.defaultAward <= s.maxPerActivity;

  return (
    <div className="stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Puntos de actividad')}</h2>
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" style={{ width: 18, height: 18 }} checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
          {t('Activados')}
        </label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        <span dangerouslySetInnerHTML={{ __html: t('Al terminar una salida (GG), el Caller o un oficial reparte puntos a cada participante desde Discord (botón <strong>Repartir puntos</strong>) o desde aquí. Los jugadores ven su puesto con <code>/puntos</code> y la tabla con <code>/ranking</code>. Los puntos solo sirven para el ranking.') }} />
      </p>
      {s.enabled && (
        <div className="grid-2">
          <label className="field">
            {t('Puntos por defecto a cada participante')}
            <input type="number" min={0} max={s.maxPerActivity} value={s.defaultAward} onChange={(e) => setS({ ...s, defaultAward: Math.trunc(Number(e.target.value)) })} />
          </label>
          <label className="field">
            {t('Máximo por jugador en una salida')}
            <input type="number" min={1} max={10000} value={s.maxPerActivity} onChange={(e) => setS({ ...s, maxPerActivity: Math.trunc(Number(e.target.value)) })} />
          </label>
        </div>
      )}
      {s.enabled && !valid && <p className="notice">{t('Los puntos por defecto no pueden superar el máximo.')}</p>}
      <div className="row">
        <span className="spacer" />
        <button className="btn-primary" disabled={!dirty || !valid} onClick={() => void run(() => api.savePointsSettings(guildId, period, s))}>
          {t('Guardar')}
        </button>
      </div>
    </div>
  );
}

function RankingCard({ points, setPeriod, onAdjust, run, guildId, channels }: {
  points: PointsData;
  setPeriod: (p: SeasonId) => void;
  onAdjust: (t: { userId: string; name: string }) => void;
  run: Run;
  guildId: string;
  channels: GuildData['discord']['channels'];
}) {
  const [adjustId, setAdjustId] = useState('');
  const [closing, setClosing] = useState(false);
  const live = points.season.end === null;
  const top = points.ranking[0]?.points || 1;
  const podium = points.ranking.slice(0, 3);
  const rest = points.ranking.slice(3);
  // Puestos compartidos (empate a puntos), para marcarlos.
  const shared = new Set(points.ranking.filter((r, _, all) => all.filter((x) => x.rank === r.rank).length > 1).map((r) => r.rank));
  const range = (s: { start: number | null; end: number | null }) =>
    `${s.start ? fmtDate(s.start) : t('el principio')} – ${s.end ? fmtDate(s.end) : t('hoy')}`;

  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <div>
          <h2 style={{ margin: 0 }}>
            {points.season.name} <span className={`pt-season-badge${live ? ' live' : ''}`}>{live ? t('En curso') : t('Terminada')}</span>
          </h2>
          <span className="muted small">
            {range(points.season)} · {t('{n} jugadores · {pts} pts', { n: points.season.players, pts: points.season.totalPoints.toLocaleString(locale()) })}
          </span>
        </div>
        {points.seasons.length > 1 && (
          <label className="pt-season-select">
            <span className="muted small">{t('Temporada')}</span>
            <select value={points.season.id} onChange={(e) => setPeriod(e.target.value)}>
              {points.seasons.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.end === null ? t(' (en curso)') : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!points.pro && (
        <p className="muted small" style={{ margin: 0 }}>
          <span dangerouslySetInnerHTML={{ __html: t('En Discord, <code>/ranking</code> muestra el top {n}. {plan} añade temporadas con su historial, ajustes manuales y top 25.', { plan: featureTier('pointsPro'), n: points.rankingSize }) }} />
        </p>
      )}

      {points.ranking.length === 0 ? (
        <div className="pt-empty">
          <Icon name="points" size={28} />
          <strong>{live ? t('Todavía nadie tiene puntos en esta temporada') : t('Nadie tuvo puntos en esta temporada')}</strong>
          {live && <span className="muted small">{t('Reparte puntos al terminar una salida y aparecerán aquí.')}</span>}
        </div>
      ) : (
        <>
          <div className="pt-podium">
            {podium.map((r, i) => (
              <div key={r.userId} className={`pt-podium-item pt-pos-${i + 1}${i === 0 ? ' pt-first' : ''}`}>
                <div className="pt-medal">{r.rank}</div>
                {shared.has(r.rank) && <span className="pt-tie">{t('Empate · {n}.º', { n: r.rank })}</span>}
                <div className="pt-podium-name" title={r.name}>{r.name}</div>
                <div className="pt-podium-points">{r.points.toLocaleString(locale())} <span>pts</span></div>
                <div className="muted small">{r.activities === 1 ? t('1 salida') : t('{n} salidas', { n: r.activities })}</div>
                {points.pro && live && (
                  <button className="btn-sm btn-ghost" onClick={() => onAdjust({ userId: r.userId, name: r.name })}>{t('Ajustar')}</button>
                )}
              </div>
            ))}
          </div>

          {rest.length > 0 && (
            <div className="pt-table" role="table">
              {rest.map((r) => (
                <div key={r.userId} className="pt-row" role="row">
                  <span className="pt-pos" title={shared.has(r.rank) ? t('Empatado en el puesto {n}', { n: r.rank }) : undefined}>
                    {shared.has(r.rank) ? `=${r.rank}` : r.rank}
                  </span>
                  <div className="pt-who">
                    <span className="pt-ellipsis">{r.name}</span>
                    <div className="pt-bar"><div style={{ width: `${Math.max(3, Math.round((r.points / top) * 100))}%` }} /></div>
                  </div>
                  <span className="muted small pt-acts">{r.activities === 1 ? t('1 salida') : t('{n} salidas', { n: r.activities })}</span>
                  <strong className="pt-pts">{r.points.toLocaleString(locale())}</strong>
                  {points.pro && live ? (
                    <button className="btn-sm btn-ghost" onClick={() => onAdjust({ userId: r.userId, name: r.name })}>{t('Ajustar')}</button>
                  ) : (
                    <span />
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {!live && (
        <p className="muted small" style={{ margin: 0 }}>
          {t('Clasificación final guardada al cerrar la temporada.')}{' '}
          <button className="pt-link" onClick={() => setPeriod('current')}>{t('Volver a la temporada en curso')}</button>
        </p>
      )}

      {points.pro && live && (
        <div className="row pt-tools">
          <input
            style={{ maxWidth: 240 }}
            value={adjustId}
            onChange={(e) => setAdjustId(e.target.value.trim())}
            placeholder={t('ID de usuario para ajustar a otro')}
          />
          <button className="btn-sm" disabled={!/^\d{15,25}$/.test(adjustId)} onClick={() => onAdjust({ userId: adjustId, name: t('usuario {id}', { id: adjustId }) })}>
            {t('Ajustar')}
          </button>
          <span className="spacer" />
          <button className="btn-sm" onClick={() => setClosing(true)}>{t('Cerrar temporada')}</button>
        </div>
      )}

      {closing && (
        <SeasonDialog
          current={points.season.name}
          next={t('Temporada {n}', { n: points.seasons.length + 1 })}
          channels={channels}
          onClose={() => setClosing(false)}
          onSave={async (body) => {
            if (await run(() => api.newSeason(guildId, body), `${points.season.name} cerrada`)) {
              setClosing(false);
              setPeriod('current');
            }
          }}
        />
      )}
    </div>
  );
}

/** Cerrar la temporada: nombre de la siguiente y canal donde anunciar el podio. */
function SeasonDialog({ current, next, channels, onClose, onSave }: {
  current: string;
  next: string;
  channels: GuildData['discord']['channels'];
  onClose: () => void;
  onSave: (body: { name: string; announceChannelId: string | null }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [channel, setChannel] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={t('Cerrar temporada')} style={{ width: 'min(480px, 100%)' }}>
        <div className="modal-head">
          <div className="row">
            <h3 style={{ margin: 0 }}>{t('Cerrar {name}', { name: current })}</h3>
            <span className="spacer" />
            <button className="btn-sm btn-ghost" onClick={onClose} aria-label={t('Cerrar')}><Icon name="close" size={14} /></button>
          </div>
        </div>
        <div className="modal-body stack">
          <p className="muted small" style={{ margin: 0 }}>
            <span dangerouslySetInnerHTML={{ __html: t('Se guarda la clasificación final de <strong>{name}</strong> (podrás verla cuando quieras) y todos vuelven a cero en la nueva. El historial de repartos se conserva.', { name: esc(current) }) }} />
          </p>
          <label className="field">
            {t('Nombre de la nueva temporada')}
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={t('{next} (o p. ej. «Invierno 2026»)', { next })} autoFocus />
          </label>
          <label className="field">
            {t('Anunciar el podio final en')}
            <select value={channel} onChange={(e) => setChannel(e.target.value)}>
              <option value="">{t('No anunciar')}</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id} disabled={!c.botCanSend}>
                  #{c.name}
                  {c.botCanSend ? '' : t(' (el bot no puede escribir)')}
                </option>
              ))}
            </select>
          </label>
          <div className="row">
            <span className="spacer" />
            <button className="btn-ghost" onClick={onClose}>{t('Cancelar')}</button>
            <button
              className="btn-primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await onSave({ name: name.trim(), announceChannelId: channel || null });
                setBusy(false);
              }}
            >
              {t('Cerrar y empezar {name}', { name: name.trim() || next })}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function HistoryCard({ points, run, guildId, period, scored, onEdit }: {
  points: PointsData;
  run: Run;
  guildId: string;
  period: SeasonId;
  scored: PointsData['pending'];
  onEdit: (pingId: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const undo = (id: string, title: string) => {
    if (!window.confirm(t('¿Deshacer “{title}”? Se quitan esos puntos del ranking.', { title }))) return;
    void run(() => api.deletePointsAward(guildId, period, id), t('Deshecho'));
  };
  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Historial')}</h2>
        <span className="muted small">{points.pro ? t('Últimos 100 movimientos') : t('Últimos 10 movimientos ({plan}: 100)', { plan: featureTier('pointsPro') })}</span>
      </div>
      {scored.length > 0 && (
        <p className="muted small" style={{ margin: 0 }}>
          {t('¿Te equivocaste en un reparto reciente?')}{' '}
          {scored.map((p, i) => (
            <span key={p.pingId}>
              {i > 0 && ' · '}
              <button className="pt-link" onClick={() => onEdit(p.pingId)}>{t('Corregir «{title}»', { title: p.title })}</button>
            </span>
          ))}
        </p>
      )}
      {points.awards.length === 0 ? (
        <p className="empty">{t('Sin movimientos todavía.')}</p>
      ) : (
        <div className="pt-timeline">
          {points.awards.map((a) => (
            <div key={a.id} className="pt-event">
              <span className="pt-event-icon"><Icon name={a.kind === 'adjust' ? 'edit' : 'points'} size={16} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <strong className="pt-ellipsis">{a.kind === 'adjust' ? t('Ajuste a {name}', { name: a.entries[0]?.name ?? '' }) : a.title}</strong>
                  <span className={`pt-delta ${a.total < 0 ? 'neg' : 'pos'}`}>
                    {a.total > 0 ? '+' : ''}
                    {a.total.toLocaleString(locale())} pts
                  </span>
                </div>
                <div className="muted small">
                  {fmtDate(a.at, true)} · {t('por {name}', { name: a.byName ?? a.by })}
                  {a.kind === 'activity' && ` · ${t('{n} jugadores', { n: a.entries.length })}`}
                  {a.updatedAt && t(' · corregido')}
                  {a.note && ` · «${a.note}»`}
                </div>
                {open === a.id && (
                  <div className="pt-entries">
                    {a.entries.map((e) => (
                      <span key={e.userId}>
                        {e.name} <strong>{e.points}</strong>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="pt-event-actions">
                {a.kind === 'activity' && (
                  <button className="btn-sm btn-ghost" onClick={() => setOpen(open === a.id ? null : a.id)}>
                    {open === a.id ? t('Ocultar') : t('Jugadores')}
                  </button>
                )}
                <button className="btn-sm btn-ghost pg-cancel" onClick={() => undo(a.id, a.kind === 'adjust' ? t('Ajuste') : a.title)}>{t('Deshacer')}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AwardEditor({ guildId, pingId, onClose, onSave }: {
  guildId: string;
  pingId: string;
  onClose: () => void;
  onSave: (entries: Array<{ userId: string; points: number }>) => Promise<void>;
}) {
  const [editor, setEditor] = useState<PointsEditor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.pointsEditor(guildId, pingId).then(setEditor, (e: Error) => setError(e.message));
  }, [guildId, pingId]);

  const setPts = (userId: string, value: number) =>
    setEditor((ed) => ed && { ...ed, entries: ed.entries.map((e) => (e.userId === userId ? { ...e, points: value } : e)) });
  const setAll = (value: number) => setEditor((ed) => ed && { ...ed, entries: ed.entries.map((e) => ({ ...e, points: value })) });

  const valid = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;
  const invalid = editor?.entries.some((e) => !valid(e.points, editor.max)) ?? true;
  const total = editor?.entries.reduce((s, e) => s + (e.points || 0), 0) ?? 0;
  const withPoints = editor?.entries.filter((e) => e.points > 0).length ?? 0;
  // Atajos para "poner a todos": 0, unos valores redondos y el máximo.
  const presets = editor ? [...new Set([0, 5, 10, 20, editor.max].filter((n) => n <= editor.max))] : [];
  const sameForAll = editor && editor.entries.length > 0 && editor.entries.every((e) => e.points === editor.entries[0].points) ? editor.entries[0].points : null;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal aw-modal" role="dialog" aria-label={t('Repartir puntos')}>
        <div className="modal-head">
          <div className="row">
            <div className="aw-title">
              <span className="aw-icon"><Icon name="points" size={20} /></span>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ margin: 0 }}>{editor?.title ?? t('Repartir puntos')}</h3>
                <span className="muted small">
                  {editor ? t('{n} participantes · máximo {max} por jugador', { n: editor.entries.length, max: editor.max }) : t('Cargando…')}
                </span>
              </div>
            </div>
            <span className="spacer" />
            <button className="btn-sm btn-ghost" onClick={onClose} aria-label={t('Cerrar')}><Icon name="close" size={14} /></button>
          </div>
          {editor && editor.entries.length > 0 && (
            <div className="aw-presets">
              <span className="muted small">{t('A todos:')}</span>
              {presets.map((n) => (
                <button key={n} className={`ip-chip${sameForAll === n ? ' on' : ''}`} onClick={() => setAll(n)}>
                  {n === 0 ? t('Sin puntos') : t('{n} pts', { n })}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="modal-body">
          {error ? (
            <p className="error">{error}</p>
          ) : !editor ? (
            <p className="muted">{t('Cargando participantes…')}</p>
          ) : editor.entries.length === 0 ? (
            <div className="pt-empty">
              <div className="pg-empty-icon"><Icon name="users" size={28} /></div>
              <strong>{t('Nadie se anotó en esta salida')}</strong>
              <span className="muted small">{t('Puedes añadir jugadores desde Discord con el botón 🏆 Repartir puntos.')}</span>
            </div>
          ) : (
            <div className="aw-list">
              {editor.entries.map((e) => {
                const bad = !valid(e.points, editor.max);
                return (
                  <div key={e.userId} className={`aw-row${bad ? ' bad' : e.points > 0 ? ' on' : ''}`}>
                    <span className="aw-avatar" aria-hidden="true">{e.name.slice(0, 1).toUpperCase()}</span>
                    <span className="aw-name">{e.name}</span>
                    <div className="aw-stepper">
                      <button className="btn-sm btn-ghost" aria-label={t('Restar a {name}', { name: e.name })} disabled={!(e.points > 0)} onClick={() => setPts(e.userId, Math.max(0, (e.points || 0) - 1))}>−</button>
                      <input
                        type="number"
                        min={0}
                        max={editor.max}
                        value={Number.isNaN(e.points) ? '' : e.points}
                        onChange={(ev) => setPts(e.userId, ev.target.value === '' ? NaN : Math.trunc(Number(ev.target.value)))}
                        aria-label={t('Puntos de {name}', { name: e.name })}
                        aria-invalid={bad}
                      />
                      <button className="btn-sm btn-ghost" aria-label={t('Sumar a {name}', { name: e.name })} disabled={(e.points || 0) >= editor.max} onClick={() => setPts(e.userId, Math.min(editor.max, (e.points || 0) + 1))}>+</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {editor && editor.entries.length > 0 && (
          <div className="aw-foot">
            <div>
              <strong className="aw-total">{total} pts</strong>
              <div className="muted small">
                {invalid ? <span className="aw-warn">{t('Revisa los valores: de 0 a {max}', { max: editor.max })}</span> : t('{n} de {total} jugadores reciben puntos', { n: withPoints, total: editor.entries.length })}
              </div>
            </div>
            <span className="spacer" />
            <button className="btn-ghost" onClick={onClose}>{t('Cancelar')}</button>
            <button
              className="btn-primary"
              disabled={invalid || busy}
              onClick={async () => {
                setBusy(true);
                await onSave(editor.entries.map(({ userId, points }) => ({ userId, points })));
                setBusy(false);
              }}
            >
              {busy ? t('Guardando…') : t('Guardar puntos')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function AdjustDialog({ target, onClose, onSave }: {
  target: { userId: string; name: string };
  onClose: () => void;
  onSave: (body: { userId: string; points: number; note?: string }) => Promise<void>;
}) {
  const [mode, setMode] = useState<'add' | 'sub'>('add');
  const [pts, setPts] = useState('');
  const [note, setNote] = useState('');
  const abs = Number(pts);
  const ok = pts !== '' && Number.isInteger(abs) && abs > 0 && abs <= 100000;
  const n = mode === 'add' ? abs : -abs;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={t('Ajustar puntos')} style={{ width: 'min(440px, 100%)' }}>
        <div className="modal-head">
          <div className="row">
            <div className="aw-title">
              <span className="aw-avatar" aria-hidden="true">{target.name.slice(0, 1).toUpperCase()}</span>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ margin: 0 }}>{t('Ajustar puntos')}</h3>
                <span className="muted small">{target.name}</span>
              </div>
            </div>
            <span className="spacer" />
            <button className="btn-sm btn-ghost" onClick={onClose} aria-label={t('Cerrar')}><Icon name="close" size={14} /></button>
          </div>
        </div>
        <div className="modal-body stack">
          <div className="segmented" role="tablist" style={{ justifySelf: 'start' }}>
            <button role="tab" aria-selected={mode === 'add'} className={mode === 'add' ? 'active' : ''} onClick={() => setMode('add')}>{t('Sumar')}</button>
            <button role="tab" aria-selected={mode === 'sub'} className={mode === 'sub' ? 'active' : ''} onClick={() => setMode('sub')}>{t('Restar')}</button>
          </div>
          <label className="field">
            {t('Puntos')}
            <input type="number" min={1} value={pts} onChange={(e) => setPts(e.target.value.replace('-', ''))} placeholder={t('Ej: 20')} autoFocus />
          </label>
          <div className="aw-presets">
            {[5, 10, 25, 50].map((v) => (
              <button key={v} className={`ip-chip${abs === v ? ' on' : ''}`} onClick={() => setPts(String(v))}>
                {mode === 'add' ? '+' : '−'}{v}
              </button>
            ))}
          </div>
          <label className="field">
            {t('Motivo (opcional)')}
            <input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder={mode === 'add' ? t('Ej: ayudó a organizar la ZvZ') : t('Ej: no se presentó a la salida')} />
          </label>
          {ok && (
            <div className={`aw-preview ${mode}`}>
              {t(mode === 'add' ? '{name} gana' : '{name} pierde', { name: target.name })} <strong>{abs} pts</strong>
              {note && <span className="muted"> · «{note}»</span>}
            </div>
          )}
          <div className="row">
            <span className="spacer" />
            <button className="btn-ghost" onClick={onClose}>{t('Cancelar')}</button>
            <button className="btn-primary" disabled={!ok} onClick={() => void onSave({ userId: target.userId, points: n, note: note || undefined })}>
              {t('Guardar ajuste')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
