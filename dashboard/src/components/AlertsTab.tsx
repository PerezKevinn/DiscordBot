/**
 * Pestaña "Alertas": canal donde se publican (general y por tipo), alertas guardadas (un clic desde
 * el panel de Callers), tiempos de espera, mensajes propios y quién puede lanzarlas. Se guarda con
 * PATCH /settings { alerts }.
 */
import { useState } from 'react';
import { api } from '../api';
import { featureTier, tierLabel, upgradeWith, type AlertChannelIssue, type AlertPreset, type AlertSettings, type GuildData } from '../types';
import type { Save } from './GuildPanel';
import { RoleSelect } from './SettingsTab';
import { t } from '../i18n';
import { Icon } from './Icon';

type Mention = AlertSettings['mention'];
/** Lo que se edita y se envía: los avisos de canales los calcula el servidor. */
type Editable = Omit<AlertSettings, 'channelIssues'>;
const editable = ({ channelIssues: _i, ...rest }: AlertSettings): Editable => rest;

/** Texto de un problema de canal de alertas. */
const issueText = (problem: AlertChannelIssue['problem'], channel: string) =>
  ({
    missing: t('El canal ya no existe.'),
    type: t('{channel} no es un canal de texto ni de anuncios.', { channel }),
    view: t('El bot no puede ver {channel}.', { channel }),
    send: t('El bot no puede enviar mensajes en {channel}.', { channel }),
    embed: t('Al bot le falta el permiso Insertar enlaces en {channel}.', { channel }),
    mention: t('Al bot le falta el permiso Mencionar @everyone en {channel}: las alertas con @everyone, @here o roles no mencionables saldrán en otro canal.', { channel }),
  })[problem];

const EXAMPLES: AlertPreset[] = [
  { id: null, emoji: '🗡️', label: 'Gente de TG', message: 'gente de TG, ¡vamos!', mention: 'everyone', roleId: null },
  { id: null, emoji: '⚔️', label: 'Pelea', message: 'pelea, todos a voz', mention: 'everyone', roleId: null },
  { id: null, emoji: '🛡️', label: 'Defensa', message: 'nos atacan, ¡a defender!', mention: 'everyone', roleId: null },
];

const QUICK_EMOJIS = ['🚨', '⚔️', '🛡️', '🗡️', '🏰', '💰', '🔥', '📣', '🐺', '⏰'];
const WAIT_CHIPS = [0, 10, 30, 60, 300];
const HOUR_CHIPS = [0, 5, 10, 20, 30];
const PANEL_BUTTONS = 5;

const waitLabel = (s: number) => (s === 0 ? t('Sin espera') : s < 60 ? `${s} s` : s % 60 === 0 ? `${s / 60} min` : `${Math.floor(s / 60)} min ${s % 60} s`);
const clampNum = (v: string, max: number) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
const blank = (): AlertPreset => ({ id: null, emoji: null, label: '', message: '', mention: 'everyone', roleId: null });

export function AlertsTab({ data, save }: { data: GuildData; save: Save }) {
  const [a, setA] = useState<Editable>(() => editable(data.settings.alerts));
  const [open, setOpen] = useState<number | null>(null);
  const set = <K extends keyof Editable>(k: K, v: Editable[K]) => setA((prev) => ({ ...prev, [k]: v }));
  const dirty = JSON.stringify(a) !== JSON.stringify(editable(data.settings.alerts));
  const channels = data.discord.channels;
  const typeChannels = data.plan.limits.alertTypeChannels;
  const channelName = (id: string | null | undefined) => {
    const c = id ? channels.find((x) => x.id === id) : undefined;
    return c ? `#${c.name}` : id ? t('#canal-borrado') : null;
  };
  const issues = data.settings.alerts.channelIssues ?? [];
  const issueLabel = (i: AlertChannelIssue) => {
    const p = i.presetId ? data.settings.alerts.presets.find((x) => x.id === i.presetId) : null;
    return p ? t('Alerta «{name}»', { name: p.label || p.message }) : t('Canal general');
  };
  /** Canal donde sale una alerta guardada (o los mensajes propios): el suyo, el general o donde se lance. */
  const destOf = (p?: AlertPreset) => channelName(p?.channelId && typeChannels ? p.channelId : a.channelId) ?? t('el canal donde se lance');
  const roles = data.discord.roles;
  const max = data.plan.limits.maxAlertPresets;
  const moreAlerts = upgradeWith(data.plan, (l) => l.maxAlertPresets > max);
  const atLimit = a.presets.length >= max;
  const roleName = (id: string | null | undefined) => roles.find((r) => r.id === id)?.name;
  const mentionText = (m: Mention, roleId: string | null | undefined) =>
    m === 'everyone' ? '@everyone' : m === 'here' ? '@here' : m === 'role' ? `@${roleName(roleId) ?? t('rol')}` : null;

  const setPresets = (presets: AlertPreset[]) => set('presets', presets);
  const setPreset = (i: number, patch: Partial<AlertPreset>) => setPresets(a.presets.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...a.presets];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    setPresets(next);
    setOpen(i + d);
  };
  const add = (p: AlertPreset) => {
    setPresets([...a.presets, p]);
    setOpen(a.presets.length);
  };
  const remove = (i: number) => {
    setPresets(a.presets.filter((_, j) => j !== i));
    setOpen(null);
  };

  const shown: AlertPreset | undefined = a.presets[open ?? 0];
  const shownMention = shown ? mentionText(shown.mention, shown.roleId) : mentionText(a.mention, a.roleId);
  const shownDest = destOf(shown);
  const panelButtons = a.presetButtons ? a.presets.slice(0, Math.min(PANEL_BUTTONS, max)) : [];

  return (
    <div className="stack">
      <p className="muted" style={{ margin: 0 }}>
        <span dangerouslySetInnerHTML={{ __html: t('Avisos al momento sin armar un ping. Guarda aquí las que más usáis y salen <strong>con un clic</strong> desde el panel de Callers (<code>/panel-ping</code>), desde su botón 🚨 o con <code>/alerta plantilla</code>.') }} />
      </p>

      {/* Estado y resumen */}
      <div className={`card ar-hero${a.enabled ? ' on' : ''}`}>
        <div className="ar-hero-main">
          <span className="ar-hero-icon" aria-hidden><Icon name="alerts" size={22} /></span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ margin: 0 }}>{t('Alertas rápidas')}</h2>
            <span className="muted small">{a.enabled ? t('Los Callers pueden lanzarlas ahora mismo.') : t('Desactivadas: nadie puede lanzar alertas.')}</span>
          </div>
          <Switch checked={a.enabled} onChange={(v) => set('enabled', v)} label={t('Activado')} />
        </div>
        {a.enabled && (
          <div className="ar-stats">
            <Stat value={`${Math.min(a.presets.length, max)}/${max}`} label={t('guardadas')} />
            <Stat value={waitLabel(a.cooldownSeconds)} label={t('por Caller')} />
            <Stat value={waitLabel(a.serverCooldownSeconds)} label={t('en el servidor')} />
            <Stat value={a.maxPerHour === 0 ? '∞' : String(a.maxPerHour)} label={t('por hora')} />
          </div>
        )}
      </div>

      {a.enabled && (
        <>
          {/* Dónde se publican */}
          <div className="card stack">
            <h2 style={{ margin: 0 }}>{t('Dónde se publican')}</h2>
            <label className="field">
              {t('Canal general de alertas')}
              <ChannelSelect value={a.channelId} onChange={(v) => set('channelId', v)} channels={channels} emptyLabel={t('Donde se lance la alerta')} />
            </label>
            <span className="muted small">
              {a.channelId
                ? t('Todas las alertas salen en {channel}, salvo las guardadas que tengan su propio canal. A quien la lanza le llega en privado el enlace al mensaje.', { channel: channelName(a.channelId) ?? '' })
                : t('Sin canal general, cada alerta sale en el canal donde se lanza: el del panel de Callers o donde se use /alerta.')}
            </span>
            <div className="ar-note">
              {typeChannels
                ? `${t('Cada alerta guardada puede tener su propio canal, que manda sobre el general. Si no tiene, usa el general.')}`
                : `${t('Canal propio por cada alerta guardada desde {plan}.', { plan: featureTier('alertTypeChannels') })}`}
            </div>
            {issues.length > 0 && (
              <div className="notice stack" style={{ gap: 4 }}>
                <b>{t('Revisa los canales de las alertas')}</b>
                {issues.map((i) => (
                  <span key={`${i.presetId}-${i.channelId}`}>
                    <b>{issueLabel(i)}:</b> {issueText(i.problem, channelName(i.channelId) ?? '')}
                  </span>
                ))}
                <span className="muted small">{t('Mientras tanto, esas alertas salen en el siguiente canal que funcione: el general o donde se lancen.')}</span>
              </div>
            )}
          </div>

          <div className="cp-grid">
            {/* Editor de alertas guardadas */}
            <div className="card stack">
              <div className="card-head" style={{ marginBottom: 0 }}>
                <h2 style={{ margin: 0 }}>{t('Alertas guardadas')}</h2>
                <span className={`ar-count${atLimit ? ' full' : ''}`}>{t('{n} de {max}', { n: a.presets.length, max })}</span>
              </div>

              {a.presets.length === 0 ? (
                <div className="ar-empty">
                  <span className="ar-empty-icon" aria-hidden><Icon name="alerts" size={28} /></span>
                  <strong>{t('Todavía no hay alertas guardadas.')}</strong>
                  <span className="muted small">{t('Crea las que más uséis y los Callers las lanzan con un solo clic.')}</span>
                  <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
                    <button className="btn-primary btn-sm" onClick={() => { setPresets(EXAMPLES.slice(0, max)); setOpen(0); }}>{t('Añadir ejemplos')}</button>
                    <button className="btn-sm" onClick={() => add(blank())}>+ {t('Crear desde cero')}</button>
                  </div>
                </div>
              ) : (
                <div className="ar-list">
                  {a.presets.map((p, i) => {
                    const isOpen = open === i;
                    const mention = mentionText(p.mention, p.roleId);
                    return (
                      <div key={i} className={`ar-preset${isOpen ? ' open' : ''}${i >= max ? ' over' : ''}`}>
                        <button type="button" className="ar-preset-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : i)}>
                          <span className="ar-preset-emoji">{p.emoji || '🚨'}</span>
                          <span className="ar-preset-title">
                            <strong>{p.label || p.message || t('Sin nombre')}</strong>
                            <span className="muted small">{p.message || t('Sin mensaje')}</span>
                          </span>
                          <span className="ar-tags">
                            {i >= max ? (
                              <span className="ar-tag danger">{t('No se usa con tu plan')}</span>
                            ) : (
                              mention && <span className="ar-tag">{mention}</span>
                            )}
                            {p.channelId && (
                              <span className={`ar-tag${typeChannels ? '' : ' danger'}`} title={typeChannels ? t('Canal propio') : t('El canal propio no se usa con tu plan')}>
                                {channelName(p.channelId)}
                              </span>
                            )}
                            {a.presetButtons && i < Math.min(PANEL_BUTTONS, max) && (
                              <span className="ar-tag gold" title={t('Sale como botón en el panel de Callers')}>{t('Botón')}</span>
                            )}
                          </span>
                          <span className="ar-chevron" aria-hidden>▾</span>
                        </button>
                        {isOpen && (
                          <div className="ar-preset-body">
                            <div className="ar-name-row">
                              <label className="field">
                                {t('Emoji')}
                                <input className="ar-emoji" value={p.emoji ?? ''} placeholder="🚨" maxLength={64} onChange={(e) => setPreset(i, { emoji: e.target.value.trim() || null })} />
                              </label>
                              <label className="field" style={{ minWidth: 0 }}>
                                {t('Nombre del botón')}
                                <input value={p.label} placeholder={t('Gente de TG')} maxLength={40} onChange={(e) => setPreset(i, { label: e.target.value })} />
                              </label>
                            </div>
                            <div className="ar-emojis" role="group" aria-label={t('Emoji')}>
                              {QUICK_EMOJIS.map((em) => (
                                <button key={em} type="button" className={`ar-emoji-chip${p.emoji === em ? ' active' : ''}`} onClick={() => setPreset(i, { emoji: em })}>
                                  {em}
                                </button>
                              ))}
                            </div>
                            <label className="field">
                              {t('Mensaje')}
                              <textarea rows={2} value={p.message} placeholder={t('Mensaje: gente de TG, ¡vamos!')} maxLength={1500} onChange={(e) => setPreset(i, { message: e.target.value })} />
                            </label>
                            <div className="field">
                              {t('A quién mencionar')}
                              <MentionPicker value={p.mention} onChange={(m) => setPreset(i, { mention: m })} />
                            </div>
                            {p.mention === 'role' && <RoleSelect value={p.roleId} onChange={(v) => setPreset(i, { roleId: v })} roles={roles} emptyLabel={t('Elige un rol')} />}
                            <label className="field">
                              {t('Canal')}
                              <ChannelSelect
                                value={p.channelId ?? null}
                                onChange={(v) => setPreset(i, { channelId: v })}
                                channels={channels}
                                disabled={!typeChannels && !p.channelId}
                                emptyLabel={a.channelId ? t('Canal general ({channel})', { channel: channelName(a.channelId) ?? '' }) : t('Canal general (donde se lance)')}
                              />
                            </label>
                            {!typeChannels && (
                              <span className="muted small">
                                {t('Canal propio por alerta desde {plan}.', { plan: featureTier('alertTypeChannels') })} <a href={`#/g/${data.guild.id}/plan`}>{t('Ver planes')}</a>
                              </span>
                            )}
                            <div className="ar-preset-actions">
                              <button className="btn-sm btn-ghost" disabled={i === 0} onClick={() => move(i, -1)}>↑ {t('Subir')}</button>
                              <button className="btn-sm btn-ghost" disabled={i === a.presets.length - 1} onClick={() => move(i, 1)}>↓ {t('Bajar')}</button>
                              <button className="btn-sm btn-ghost" disabled={atLimit} onClick={() => add({ ...p, id: null })}>⧉ {t('Duplicar')}</button>
                              <span className="spacer" />
                              <button className="btn-sm btn-danger" onClick={() => remove(i)}>{t('Quitar')}</button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {a.presets.length > 0 &&
                (atLimit ? (
                  moreAlerts && (
                    <div className="ar-upsell">
                      <span>{t('Con {plan} puedes guardar hasta {n} alertas.', { plan: tierLabel(moreAlerts), n: data.plan.allLimits[moreAlerts].maxAlertPresets })}</span>
                      <a href={`#/g/${data.guild.id}/plan`}>{t('Ver planes')}</a>
                    </div>
                  )
                ) : (
                  <button className="ar-add" onClick={() => add(blank())}>
                    + {t('Añadir alerta')} <span className="muted small">· {t('quedan {n}', { n: max - a.presets.length })}</span>
                  </button>
                ))}

              <div className="ar-option">
                <div>
                  <strong>{t('Botones en el panel de Callers')}</strong>
                  <span className="muted small">{t('Las 5 primeras salen como botones: un clic y la alerta sale.')}</span>
                </div>
                <Switch checked={a.presetButtons} onChange={(v) => set('presetButtons', v)} label={t('Botones en el panel de Callers')} />
              </div>
            </div>

            {/* Vista previa estilo Discord */}
            <div className="tk-preview cp-preview ar-preview" aria-label={t('Vista previa en Discord')}>
              <div className="muted small">{t('Vista previa')} · {t('Panel de Callers')}</div>
              <div className="tk-buttons" style={{ marginTop: 6 }}>
                <span className="tk-btn tk-btn-success">⚔️ {t('Crear ping')}</span>
                <span className="tk-btn tk-btn-danger">🚨 {t('Alerta')}</span>
              </div>
              {panelButtons.length > 0 && (
                <div className="tk-buttons" style={{ marginTop: 6 }}>
                  {panelButtons.map((p, i) => (
                    <button key={i} type="button" className={`tk-btn tk-btn-secondary ar-pbtn${(open ?? 0) === i ? ' sel' : ''}`} onClick={() => setOpen(i)}>
                      {p.emoji} {p.label || p.message || t('Sin nombre')}
                    </button>
                  ))}
                </div>
              )}
              <div className="ar-divider" />
              <div className="muted small">
                {shown
                  ? t('Al lanzar «{name}» sale en {channel}:', { name: shown.label || shown.message || t('Sin nombre'), channel: shownDest })
                  : t('Así sale una alerta en {channel}:', { channel: shownDest })}
              </div>
              <div className="ar-msg">
                <span className="ar-avatar" aria-hidden>M</span>
                <div style={{ minWidth: 0 }}>
                  <div>
                    <strong className="ar-bot">MassUp</strong> <span className="ar-badge">BOT</span>
                  </div>
                  <div className="ar-msg-text">
                    {shown?.emoji || '🚨'} {shownMention && <span className="cp-mention">{shownMention}</span>} {shown?.message || t('gente de TG, ¡vamos!')}
                  </div>
                </div>
              </div>
              <div className="muted small" style={{ marginTop: 10 }}>
                {t('El botón 🚨 abre un menú con todas las guardadas')}
                {a.allowCustom ? ` ${t('y la opción de escribir otro mensaje.')}` : '.'}
              </div>
            </div>
          </div>

          {/* Tiempos de espera */}
          <div className="card stack">
            <h2 style={{ margin: 0 }}>{t('Tiempos de espera')}</h2>
            <p className="ar-summary">
              {a.cooldownSeconds === 0
                ? t('Cada Caller puede lanzar alertas sin esperar')
                : t('Cada Caller espera {a} entre alertas', { a: waitLabel(a.cooldownSeconds) })}
              {' · '}
              {a.serverCooldownSeconds === 0 ? t('sin espera en el servidor') : t('{b} entre alertas del servidor', { b: waitLabel(a.serverCooldownSeconds) })}
              {' · '}
              {a.maxPerHour === 0 ? t('sin máximo por hora') : t('máximo {n} por hora', { n: a.maxPerHour })}
            </p>
            <WaitRow
              title={t('Entre alertas de cada Caller')}
              hint={t('Cuánto espera la misma persona para lanzar otra.')}
              chips={WAIT_CHIPS}
              chipLabel={waitLabel}
              value={a.cooldownSeconds}
              max={3600}
              unit={t('seg')}
              onChange={(v) => set('cooldownSeconds', v)}
            />
            <WaitRow
              title={t('Entre alertas del servidor')}
              hint={t('Cuánto pasa entre una alerta y la siguiente, sea de quien sea.')}
              chips={WAIT_CHIPS}
              chipLabel={waitLabel}
              value={a.serverCooldownSeconds}
              max={3600}
              unit={t('seg')}
              onChange={(v) => set('serverCooldownSeconds', v)}
            />
            <WaitRow
              title={t('Máximo por hora')}
              hint={t('En todo el servidor. 0 = sin límite.')}
              chips={HOUR_CHIPS}
              chipLabel={(n) => (n === 0 ? t('Sin límite') : String(n))}
              value={a.maxPerHour}
              max={60}
              unit={t('alertas')}
              onChange={(v) => set('maxPerHour', v)}
            />
          </div>

          <div className="grid-2">
            <div className="card stack">
              <h2 style={{ margin: 0 }}>{t('Mensajes propios')}</h2>
              <div className="ar-option">
                <div>
                  <strong>{t('Permitir otro mensaje')}</strong>
                  <span className="muted small">{t('Permitir escribir otro mensaje además de las alertas guardadas')}</span>
                </div>
                <Switch checked={a.allowCustom} onChange={(v) => set('allowCustom', v)} label={t('Permitir otro mensaje')} />
              </div>
              {a.allowCustom && (
                <>
                  <div className="field">
                    {t('A quién mencionan por defecto')}
                    <MentionPicker value={a.mention} onChange={(m) => set('mention', m)} />
                  </div>
                  {a.mention === 'role' && <RoleSelect value={a.roleId ?? null} onChange={(v) => set('roleId', v)} roles={roles} emptyLabel={t('Elige un rol')} />}
                  <div className="ar-option">
                    <div>
                      <strong>{t('El Caller elige a quién')}</strong>
                      <span className="muted small">{t('Dejar que el Caller elija a quién mencionar al lanzarla')}</span>
                    </div>
                    <Switch checked={a.allowOverride} onChange={(v) => set('allowOverride', v)} label={t('El Caller elige a quién')} />
                  </div>
                </>
              )}
            </div>
            <div className="card stack">
              <h2 style={{ margin: 0 }}>{t('Quién puede lanzarlas')}</h2>
              <RoleSelect value={a.launcherRoleId ?? null} onChange={(v) => set('launcherRoleId', v)} roles={roles} emptyLabel={t('Los mismos que tiran pings')} />
              <span className="muted small">{t('Los admins siempre pueden.')}</span>
              <div className="ar-note">{t('@everyone y @here solo los puede usar quien tenga el permiso «Mencionar @everyone» en Discord, y el bot también lo necesita en el canal.')}</div>
            </div>
          </div>
        </>
      )}

      {dirty && (
        <div className="savebar" role="status">
          <span>{t('Tienes cambios sin guardar')}</span>
          <span className="spacer" />
          <button className="btn-ghost btn-sm" onClick={() => setA(editable(data.settings.alerts))}>{t('Descartar')}</button>
          <button className="btn-primary btn-sm" onClick={() => void save(() => api.saveSettings(data.guild.id, { alerts: a }))}>{t('Guardar cambios')}</button>
        </div>
      )}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`ar-switch${checked ? ' on' : ''}`} onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

/** Canales de texto y anuncios; avisa de los que el bot no puede escribir. */
function ChannelSelect({ value, onChange, channels, emptyLabel, disabled }: {
  value: string | null;
  onChange: (v: string | null) => void;
  channels: GuildData['discord']['channels'];
  emptyLabel: string;
  disabled?: boolean;
}) {
  const missing = value && !channels.some((c) => c.id === value);
  return (
    <select value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{emptyLabel}</option>
      {missing && <option value={value}>{t('#canal-borrado')}</option>}
      {channels.map((c) => (
        <option key={c.id} value={c.id}>
          #{c.name}
          {c.botCanSend ? '' : ` (${t('el bot no puede escribir')})`}
        </option>
      ))}
    </select>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="ar-stat">
      <strong>{value}</strong>
      <span className="muted small">{label}</span>
    </div>
  );
}

function MentionPicker({ value, onChange }: { value: Mention; onChange: (m: Mention) => void }) {
  const opts: Array<[Mention, string]> = [
    ['everyone', '@everyone'],
    ['here', '@here'],
    ['role', t('Un rol')],
    ['none', t('Nadie')],
  ];
  return (
    <div className="segmented ar-seg" role="radiogroup">
      {opts.map(([m, l]) => (
        <button key={m} type="button" role="radio" aria-checked={value === m} className={value === m ? 'active' : ''} onClick={() => onChange(m)}>
          {l}
        </button>
      ))}
    </div>
  );
}

function WaitRow(props: {
  title: string;
  hint: string;
  chips: number[];
  chipLabel: (n: number) => string;
  value: number;
  max: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  const { title, hint, chips, chipLabel, value, max, unit, onChange } = props;
  return (
    <div className="ar-wait">
      <div className="ar-wait-text">
        <strong>{title}</strong>
        <span className="muted small">{hint}</span>
      </div>
      <div className="ar-wait-ctrl">
        <div className="ar-chips">
          {chips.map((s) => (
            <button key={s} type="button" className={`ar-chip${value === s ? ' active' : ''}`} onClick={() => onChange(s)}>
              {chipLabel(s)}
            </button>
          ))}
        </div>
        <label className="ar-num">
          <input type="number" min={0} max={max} value={value} aria-label={title} onChange={(e) => onChange(clampNum(e.target.value, max))} />
          <span className="muted small">{unit}</span>
        </label>
      </div>
    </div>
  );
}
