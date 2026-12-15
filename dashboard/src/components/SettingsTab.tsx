/** Pestaña "Ajustes": rol de Caller, roles de aviso, canal de publicación, categoría de voz y alertas rápidas. */
import { useState } from 'react';
import { api } from '../api';
import type { AlertSettings, GuildData } from '../types';
import type { Save } from './GuildPanel';
import { t } from '../i18n';

type Settings = GuildData['settings'];

function RoleSelect({ value, onChange, roles, emptyLabel }: {
  value: string | null;
  onChange: (v: string | null) => void;
  roles: GuildData['discord']['roles'];
  emptyLabel: string;
}) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{emptyLabel}</option>
      {roles.map((r) => (
        <option key={r.id} value={r.id}>
          @{r.name}
          {r.mentionable ? '' : ` (${t('no mencionable')})`}
        </option>
      ))}
    </select>
  );
}

/** Formulario de ajustes del servidor; guarda todo de una vez. */
export function SettingsTab({ data, save }: { data: GuildData; save: Save }) {
  const [s, setS] = useState<Settings>(data.settings);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((prev) => ({ ...prev, [k]: v }));
  const dirty = JSON.stringify(s) !== JSON.stringify(data.settings);
  const { roles, channels, categories } = data.discord;

  const submit = async () => {
    // Para quitar un rol de aviso hay que enviarlo como null: el servidor ignora las claves ausentes.
    const pingRoles: Record<string, string | null> = { ...s.pingRoles };
    for (const id of Object.keys(data.settings.pingRoles)) if (!(id in s.pingRoles)) pingRoles[id] = null;
    await save(() => api.saveSettings(data.guild.id, { ...s, pingRoles: pingRoles as Record<string, string> }));
  };

  const roleName = (id: string | null) => roles.find((r) => r.id === id)?.name;
  const custom = Object.keys(s.pingRoles).length;

  return (
    <div className="stack">
      {!s.callerRoleId && custom > 0 && (
        <p className="notice" style={{ margin: 0 }}>⚠️ {t('Cualquier miembro puede tirar pings que avisan a tus roles. Elige un rol de Caller para limitarlo.')}</p>
      )}

      <div className="st-grid">
        <div className="card stack">
          <h2 style={{ margin: 0 }}>👑 Callers</h2>
          <label className="field">
            {t('Rol de Caller')}
            <RoleSelect value={s.callerRoleId} onChange={(v) => set('callerRoleId', v)} roles={roles} emptyLabel={t('Cualquier miembro')} />
            <span className="muted small">{t('Quién puede tirar pings y usar el Mando. Los admins siempre pueden.')}</span>
          </label>
        </div>
        <div className="card stack">
          <h2 style={{ margin: 0 }}>📍 {t('Dónde se publica')}</h2>
          <label className="field">
            {t('Canal de pings por defecto')}
            <select value={s.pingTargetChannelId ?? ''} onChange={(e) => set('pingTargetChannelId', e.target.value || null)}>
              <option value="">{t('Donde se use /ping')}</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                  {c.botCanSend ? '' : ` (${t('el bot no puede escribir')})`}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('Categoría de las voces temporales')}
            <select value={s.voiceCategoryId ?? ''} onChange={(e) => set('voiceCategoryId', e.target.value || null)}>
              <option value="">{t('Sin categoría')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2 style={{ margin: 0 }}>🔔 {t('A quién avisa cada contenido')}</h2>
          <span className="muted small" style={{ marginLeft: 'auto' }}>{t('{n} de {total} con rol propio', { n: custom, total: data.contents.length })}</span>
        </div>
        <label className="field st-default">
          {t('Aviso por defecto')}
          <RoleSelect value={s.defaultPingRoleId} onChange={(v) => set('defaultPingRoleId', v)} roles={roles} emptyLabel={t('Ninguno')} />
          <span className="muted small">{t('Para los contenidos sin un rol propio.')}</span>
        </label>
        <div className="st-map">
          {data.contents.map((c) => {
            const own = s.pingRoles[c.id] ?? null;
            const effective = own ?? s.defaultPingRoleId;
            return (
              <div key={c.id} className={`st-map-row${own ? ' own' : ''}`}>
                <span className="st-map-content">
                  <span className="emoji">{c.emoji}</span>
                  <span className="pt-ellipsis">{c.name}</span>
                </span>
                <RoleSelect
                  value={own}
                  onChange={(v) => {
                    const next = { ...s.pingRoles };
                    if (v) next[c.id] = v;
                    else delete next[c.id];
                    set('pingRoles', next);
                  }}
                  roles={roles}
                  emptyLabel={s.defaultPingRoleId ? t('Por defecto (@{role})', { role: roleName(s.defaultPingRoleId) ?? t('rol') }) : t('Sin aviso')}
                />
                {!effective && <span className="muted small st-none">{t('no avisa a nadie')}</span>}
              </div>
            );
          })}
        </div>
      </div>

      <AlertsCard value={s.alerts} onChange={(a) => set('alerts', a)} roles={roles} />

      {dirty && (
        <div className="savebar" role="status">
          <span>✏️ {t('Tienes cambios sin guardar')}</span>
          <span className="spacer" />
          <button className="btn-ghost btn-sm" onClick={() => setS(data.settings)}>{t('Descartar')}</button>
          <button className="btn-primary btn-sm" onClick={() => void submit()}>{t('Guardar cambios')}</button>
        </div>
      )}
    </div>
  );
}

/** Alertas rápidas: /alerta y el botón 🚨 del panel de Callers (/panel-ping). */
function AlertsCard({ value: a, onChange, roles }: { value: AlertSettings; onChange: (a: AlertSettings) => void; roles: GuildData['discord']['roles'] }) {
  const set = <K extends keyof AlertSettings>(k: K, v: AlertSettings[K]) => onChange({ ...a, [k]: v });
  const num = (v: string, max: number) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
  const role = roles.find((r) => r.id === a.roleId);
  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>🚨 {t('Alertas rápidas')}</h2>
        <label className="row small" style={{ gap: 8, marginLeft: 'auto' }}>
          <input type="checkbox" style={{ width: 18, height: 18 }} checked={a.enabled} onChange={(e) => set('enabled', e.target.checked)} />
          {t('Activado')}
        </label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        <span dangerouslySetInnerHTML={{ __html: t('Avisos al momento sin armar un ping («gente de TG», «7.3 gankers»): con <code>/alerta</code> o con el botón 🚨 del panel de Callers (<code>/panel-ping</code>). Si el panel ya estaba puesto, pulsa 🔄 en él para que aparezca el botón.') }} />
      </p>
      {a.enabled && (
        <>
          <div className="grid-2">
            <label className="field">
              {t('A quién mencionar')}
              <select value={a.mention} onChange={(e) => set('mention', e.target.value as AlertSettings['mention'])}>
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
                {role && !role.mentionable && <span className="muted small">{t('No es mencionable: solo lo podrán usar quienes tengan «Mencionar @everyone».')}</span>}
              </label>
            )}
            <label className="field">
              {t('Quién puede lanzarlas')}
              <RoleSelect value={a.launcherRoleId} onChange={(v) => set('launcherRoleId', v)} roles={roles} emptyLabel={t('Los mismos que tiran pings')} />
              <span className="muted small">{t('Los admins siempre pueden.')}</span>
            </label>
            <label className="field">
              {t('Espera entre alertas (segundos)')}
              <input type="number" min={0} max={3600} value={a.cooldownSeconds} onChange={(e) => set('cooldownSeconds', num(e.target.value, 3600))} />
              <span className="muted small">{t('Por cada Caller. 0 = sin espera.')}</span>
            </label>
            <label className="field">
              {t('Máximo de alertas por hora')}
              <input type="number" min={0} max={60} value={a.maxPerHour} onChange={(e) => set('maxPerHour', num(e.target.value, 60))} />
              <span className="muted small">{t('En todo el servidor. 0 = sin límite.')}</span>
            </label>
          </div>
          <label className="row small" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <input type="checkbox" style={{ width: 18, height: 18, flex: 'none' }} checked={a.allowOverride} onChange={(e) => set('allowOverride', e.target.checked)} />
            <span>{t('Dejar que el Caller elija a quién mencionar al lanzarla')}</span>
          </label>
          <span className="muted small">{t('@everyone y @here solo los puede usar quien tenga el permiso «Mencionar @everyone» en Discord, y el bot también lo necesita en el canal.')}</span>
        </>
      )}
    </div>
  );
}
