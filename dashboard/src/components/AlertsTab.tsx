/**
 * Pestaña "Alertas": alertas guardadas (un clic desde el panel de Callers), tiempos de espera,
 * mensajes propios y quién puede lanzarlas. Se guarda con PATCH /settings { alerts }.
 */
import { useState } from 'react';
import { api } from '../api';
import type { AlertPreset, AlertSettings, GuildData } from '../types';
import type { Save } from './GuildPanel';
import { RoleSelect } from './SettingsTab';
import { t } from '../i18n';

type Mention = AlertSettings['mention'];

const EXAMPLES: AlertPreset[] = [
  { id: null, emoji: '🗡️', label: 'Gente de TG', message: 'gente de TG, ¡vamos!', mention: 'everyone', roleId: null },
  { id: null, emoji: '⚔️', label: 'Pelea', message: 'pelea, todos a voz', mention: 'everyone', roleId: null },
  { id: null, emoji: '🛡️', label: 'Defensa', message: 'nos atacan, ¡a defender!', mention: 'everyone', roleId: null },
];

/** Atajos de tiempo para los campos de espera (segundos). */
const WAIT_CHIPS = [0, 10, 30, 60, 300];
const waitLabel = (s: number) => (s === 0 ? t('Sin espera') : s < 60 ? `${s} s` : `${s / 60} min`);

export function AlertsTab({ data, save }: { data: GuildData; save: Save }) {
  const [a, setA] = useState<AlertSettings>(data.settings.alerts);
  const set = <K extends keyof AlertSettings>(k: K, v: AlertSettings[K]) => setA((prev) => ({ ...prev, [k]: v }));
  const dirty = JSON.stringify(a) !== JSON.stringify(data.settings.alerts);
  const roles = data.discord.roles;
  const max = data.plan.limits.maxAlertPresets;
  const premium = data.plan.tier === 'premium';
  const atLimit = a.presets.length >= max;

  const setPreset = (i: number, patch: Partial<AlertPreset>) => set('presets', a.presets.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...a.presets];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    set('presets', next);
  };
  const roleName = (id: string | null) => roles.find((r) => r.id === id)?.name;
  const mentionText = (m: Mention, roleId: string | null) =>
    m === 'everyone' ? '@everyone' : m === 'here' ? '@here' : m === 'role' ? `@${roleName(roleId) ?? t('rol')}` : t('sin mención');

  return (
    <div className="stack">
      <div className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2 style={{ margin: 0 }}>🚨 {t('Alertas rápidas')}</h2>
          <label className="row small" style={{ gap: 8, marginLeft: 'auto' }}>
            <input type="checkbox" style={{ width: 18, height: 18 }} checked={a.enabled} onChange={(e) => set('enabled', e.target.checked)} />
            {t('Activado')}
          </label>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          <span dangerouslySetInnerHTML={{ __html: t('Avisos al momento sin armar un ping. Guarda aquí las que más usáis y salen <strong>con un clic</strong> desde el panel de Callers (<code>/panel-ping</code>), desde su botón 🚨 o con <code>/alerta plantilla</code>.') }} />
        </p>
      </div>

      {a.enabled && (
        <>
          <div className="card stack">
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h2 style={{ margin: 0 }}>⚡ {t('Alertas guardadas')}</h2>
              <span className="muted small" style={{ marginLeft: 'auto' }}>
                {t('{n} de {max}', { n: a.presets.length, max })}
                {!premium && ` · ${t('💎 Premium: hasta 15')}`}
              </span>
            </div>
            {a.presets.length === 0 && (
              <div className="al-empty">
                <span className="muted small">{t('Todavía no hay alertas guardadas.')}</span>
                <button className="btn-sm" onClick={() => set('presets', EXAMPLES.slice(0, max))}>{t('Añadir ejemplos')}</button>
              </div>
            )}
            {a.presets.map((p, i) => (
              <div key={i} className={`al-preset${i >= max ? ' over' : ''}`}>
                <div className="al-preset-top">
                  <input className="al-emoji" value={p.emoji ?? ''} placeholder="🚨" maxLength={16} aria-label={t('Emoji')} onChange={(e) => setPreset(i, { emoji: e.target.value.trim() || null })} />
                  <input value={p.label} placeholder={t('Nombre del botón')} maxLength={40} aria-label={t('Nombre del botón')} onChange={(e) => setPreset(i, { label: e.target.value })} />
                  <div className="al-preset-actions">
                    <button className="btn-icon btn-ghost" disabled={i === 0} title={t('Subir')} onClick={() => move(i, -1)}>↑</button>
                    <button className="btn-icon btn-ghost" disabled={i === a.presets.length - 1} title={t('Bajar')} onClick={() => move(i, 1)}>↓</button>
                    <button className="btn-icon btn-danger" title={t('Quitar')} onClick={() => set('presets', a.presets.filter((_, j) => j !== i))}>✕</button>
                  </div>
                </div>
                <input value={p.message} placeholder={t('Mensaje: gente de TG, ¡vamos!')} maxLength={1500} aria-label={t('Mensaje')} onChange={(e) => setPreset(i, { message: e.target.value })} />
                <div className="al-preset-mention">
                  <select value={p.mention} aria-label={t('A quién mencionar')} onChange={(e) => setPreset(i, { mention: e.target.value as Mention })}>
                    <option value="everyone">@everyone</option>
                    <option value="here">{t('@here (solo los conectados)')}</option>
                    <option value="role">{t('Un rol')}</option>
                    <option value="none">{t('Nadie (solo el mensaje)')}</option>
                  </select>
                  {p.mention === 'role' && <RoleSelect value={p.roleId} onChange={(v) => setPreset(i, { roleId: v })} roles={roles} emptyLabel={t('Elige un rol')} />}
                </div>
                <span className="muted small al-preview">
                  {p.emoji || '🚨'} <span className="cp-mention">{mentionText(p.mention, p.roleId)}</span> {p.message || '…'}
                  {i >= max && <strong> · {t('No se usa con tu plan')}</strong>}
                </span>
              </div>
            ))}
            <div className="row" style={{ gap: 8 }}>
              <button
                className="btn-sm"
                disabled={atLimit}
                onClick={() => set('presets', [...a.presets, { id: null, emoji: null, label: '', message: '', mention: 'everyone', roleId: null }])}
              >
                + {t('Añadir alerta')}
              </button>
              {atLimit && !premium && <span className="muted small">{t('Con 💎 Premium puedes guardar hasta 15.')}</span>}
            </div>
            <label className="row small" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
              <input type="checkbox" style={{ width: 18, height: 18, flex: 'none' }} checked={a.presetButtons} onChange={(e) => set('presetButtons', e.target.checked)} />
              <span>{t('Mostrar las 5 primeras como botones en el panel de Callers (un clic y sale)')}</span>
            </label>
            {a.presetButtons && a.presets.length > 0 && (
              <div className="tk-preview">
                <div className="muted small" style={{ marginBottom: 6 }}>{t('Así se ven en el panel')}</div>
                <div className="tk-buttons" style={{ marginTop: 0 }}>
                  {a.presets.slice(0, Math.min(5, max)).map((p, i) => (
                    <span key={i} className="tk-btn tk-btn-secondary">{p.emoji} {p.label || p.message || t('Sin nombre')}</span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="card stack">
            <h2 style={{ margin: 0 }}>⏱️ {t('Tiempos de espera')}</h2>
            <div className="grid-3">
              <WaitField
                label={t('Entre alertas de cada Caller')}
                hint={t('Cuánto espera la misma persona para lanzar otra.')}
                value={a.cooldownSeconds}
                onChange={(v) => set('cooldownSeconds', v)}
              />
              <WaitField
                label={t('Entre alertas del servidor')}
                hint={t('Cuánto pasa entre una alerta y la siguiente, sea de quien sea.')}
                value={a.serverCooldownSeconds}
                onChange={(v) => set('serverCooldownSeconds', v)}
              />
              <label className="field">
                {t('Máximo por hora')}
                <input type="number" min={0} max={60} value={a.maxPerHour} onChange={(e) => set('maxPerHour', clampNum(e.target.value, 60))} />
                <span className="muted small">{t('En todo el servidor. 0 = sin límite.')}</span>
              </label>
            </div>
          </div>

          <div className="grid-2">
            <div className="card stack">
              <h2 style={{ margin: 0 }}>✏️ {t('Mensajes propios')}</h2>
              <label className="row small" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                <input type="checkbox" style={{ width: 18, height: 18, flex: 'none' }} checked={a.allowCustom} onChange={(e) => set('allowCustom', e.target.checked)} />
                <span>{t('Permitir escribir otro mensaje además de las alertas guardadas')}</span>
              </label>
              {a.allowCustom && (
                <>
                  <label className="field">
                    {t('A quién mencionan por defecto')}
                    <select value={a.mention} onChange={(e) => set('mention', e.target.value as Mention)}>
                      <option value="everyone">@everyone</option>
                      <option value="here">{t('@here (solo los conectados)')}</option>
                      <option value="role">{t('Un rol')}</option>
                      <option value="none">{t('Nadie (solo el mensaje)')}</option>
                    </select>
                  </label>
                  {a.mention === 'role' && (
                    <label className="field">
                      {t('Rol a mencionar')}
                      <RoleSelect value={a.roleId} onChange={(v) => set('roleId', v)} roles={roles} emptyLabel={t('Elige un rol')} />
                    </label>
                  )}
                  <label className="row small" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                    <input type="checkbox" style={{ width: 18, height: 18, flex: 'none' }} checked={a.allowOverride} onChange={(e) => set('allowOverride', e.target.checked)} />
                    <span>{t('Dejar que el Caller elija a quién mencionar al lanzarla')}</span>
                  </label>
                </>
              )}
            </div>
            <div className="card stack">
              <h2 style={{ margin: 0 }}>👥 {t('Quién puede lanzarlas')}</h2>
              <RoleSelect value={a.launcherRoleId} onChange={(v) => set('launcherRoleId', v)} roles={roles} emptyLabel={t('Los mismos que tiran pings')} />
              <span className="muted small">{t('Los admins siempre pueden.')}</span>
              <span className="muted small">{t('@everyone y @here solo los puede usar quien tenga el permiso «Mencionar @everyone» en Discord, y el bot también lo necesita en el canal.')}</span>
            </div>
          </div>
        </>
      )}

      {dirty && (
        <div className="savebar" role="status">
          <span>✏️ {t('Tienes cambios sin guardar')}</span>
          <span className="spacer" />
          <button className="btn-ghost btn-sm" onClick={() => setA(data.settings.alerts)}>{t('Descartar')}</button>
          <button className="btn-primary btn-sm" onClick={() => void save(() => api.saveSettings(data.guild.id, { alerts: a }))}>{t('Guardar cambios')}</button>
        </div>
      )}
    </div>
  );
}

const clampNum = (v: string, max: number) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));

/** Campo de espera en segundos con atajos (sin espera, 10 s, 30 s, 1 min, 5 min). */
function WaitField({ label, hint, value, onChange }: { label: string; hint: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="field">
      {label}
      <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
        <input type="number" min={0} max={3600} value={value} onChange={(e) => onChange(clampNum(e.target.value, 3600))} style={{ minWidth: 0 }} />
        <span className="muted small" style={{ flex: 'none' }}>{t('seg')}</span>
      </div>
      <div className="al-chips">
        {WAIT_CHIPS.map((s) => (
          <button key={s} type="button" className={`al-chip${value === s ? ' active' : ''}`} onClick={() => onChange(s)}>
            {waitLabel(s)}
          </button>
        ))}
      </div>
      <span className="muted small">{hint}</span>
    </label>
  );
}
