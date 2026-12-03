/** Pestaña "Ajustes": rol de Caller, roles de aviso, canal de publicación y categoría de voz. */
import { useState } from 'react';
import { api } from '../api';
import type { GuildData } from '../types';
import type { Save } from './GuildPanel';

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
          {r.mentionable ? '' : ' (no mencionable)'}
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

  const channelName = (id: string | null) => channels.find((c) => c.id === id)?.name;
  const roleName = (id: string | null) => roles.find((r) => r.id === id)?.name;
  const custom = Object.keys(s.pingRoles).length;

  return (
    <div className="stack">
      <div className="kpis">
        <div className="kpi">
          <div className="kpi-value kpi-value-sm">{s.callerRoleId ? `@${roleName(s.callerRoleId) ?? 'rol'}` : 'Todos'}</div>
          <div className="kpi-label">Pueden tirar pings</div>
          <div className="muted small">{s.callerRoleId ? 'solo ese rol y los admins' : 'cualquier miembro'}</div>
        </div>
        <div className="kpi">
          <div className="kpi-value kpi-value-sm">{s.pingTargetChannelId ? `#${channelName(s.pingTargetChannelId) ?? 'canal'}` : 'Libre'}</div>
          <div className="kpi-label">Canal de pings</div>
          <div className="muted small">{s.pingTargetChannelId ? 'por defecto' : 'donde se use /ping'}</div>
        </div>
        <div className="kpi">
          <div className="kpi-value">{custom}/{data.contents.length}</div>
          <div className="kpi-label">Avisos propios</div>
          <div className="muted small">contenidos con su rol</div>
        </div>
      </div>

      {!s.callerRoleId && custom > 0 && (
        <p className="notice" style={{ margin: 0 }}>⚠️ Cualquier miembro puede tirar pings que avisan a tus roles. Elige un rol de Caller para limitarlo.</p>
      )}

      <div className="st-grid">
        <div className="card stack">
          <h2 style={{ margin: 0 }}>👑 Callers</h2>
          <label className="field">
            Rol de Caller
            <RoleSelect value={s.callerRoleId} onChange={(v) => set('callerRoleId', v)} roles={roles} emptyLabel="Cualquier miembro" />
            <span className="muted small">Quién puede tirar pings y usar el Mando. Los admins siempre pueden.</span>
          </label>
        </div>
        <div className="card stack">
          <h2 style={{ margin: 0 }}>📍 Dónde se publica</h2>
          <label className="field">
            Canal de pings por defecto
            <select value={s.pingTargetChannelId ?? ''} onChange={(e) => set('pingTargetChannelId', e.target.value || null)}>
              <option value="">Donde se use /ping</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                  {c.botCanSend ? '' : ' (el bot no puede escribir)'}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Categoría de las voces temporales
            <select value={s.voiceCategoryId ?? ''} onChange={(e) => set('voiceCategoryId', e.target.value || null)}>
              <option value="">Sin categoría</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2 style={{ margin: 0 }}>🔔 A quién avisa cada contenido</h2>
        </div>
        <label className="field st-default">
          Aviso por defecto
          <RoleSelect value={s.defaultPingRoleId} onChange={(v) => set('defaultPingRoleId', v)} roles={roles} emptyLabel="Ninguno" />
          <span className="muted small">Para los contenidos sin un rol propio.</span>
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
                <span className="al-arrow">→</span>
                <RoleSelect
                  value={own}
                  onChange={(v) => {
                    const next = { ...s.pingRoles };
                    if (v) next[c.id] = v;
                    else delete next[c.id];
                    set('pingRoles', next);
                  }}
                  roles={roles}
                  emptyLabel={s.defaultPingRoleId ? `Por defecto (@${roleName(s.defaultPingRoleId) ?? 'rol'})` : 'Sin aviso'}
                />
                {!effective && <span className="muted small st-none">no avisa a nadie</span>}
              </div>
            );
          })}
        </div>
      </div>

      {dirty && (
        <div className="savebar" role="status">
          <span>✏️ Tienes cambios sin guardar</span>
          <span className="spacer" />
          <button className="btn-ghost btn-sm" onClick={() => setS(data.settings)}>Descartar</button>
          <button className="btn-primary btn-sm" onClick={() => void submit()}>Guardar cambios</button>
        </div>
      )}
    </div>
  );
}
