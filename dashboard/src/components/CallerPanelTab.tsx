/**
 * Pestaña "Panel de Callers": aspecto del panel fijo que se pone con /panel-ping (textos, botones,
 * qué se muestra y, con Premium, color, imagen y emojis), vista previa y paneles publicados.
 */
import { useState } from 'react';
import { api } from '../api';
import { featureTier, type CallerPanel, type GuildData } from '../types';
import type { Save } from './GuildPanel';
import { t } from '../i18n';

type Form = Omit<CallerPanel, 'posted'>;

const DEFAULTS: Pick<Form, 'title' | 'description' | 'createLabel' | 'alertLabel'> = {
  title: '⚔️ ¿Qué sale hoy?',
  description: [
    'Arma un ping con roster por roles, aviso al rol del contenido, voz temporal e hilo de builds.',
    '',
    '**1.** Pulsa **Crear ping**',
    '**2.** Elige contenido, hora de salida (UTC) y canal',
    '**3.** Pulsa **Publicar** y la gente se anota en su rol',
  ].join('\n'),
  createLabel: 'Crear ping',
  alertLabel: 'Alerta',
};

const formOf = ({ posted: _posted, ...rest }: CallerPanel): Form => rest;

/** Negritas de Discord (**texto**) para la vista previa; el resto va como texto plano. */
function DiscordText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) => (p.startsWith('**') && p.endsWith('**') && p.length > 4 ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>))}
    </>
  );
}

export function CallerPanelTab({ data, save }: { data: GuildData; save: Save }) {
  const [f, setF] = useState<Form>(formOf(data.callerPanel));
  const [channelId, setChannelId] = useState(data.settings.pingTargetChannelId ?? '');
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((prev) => ({ ...prev, [k]: v }));
  const pro = data.plan.limits.callerPanelPro;
  const dirty = JSON.stringify(f) !== JSON.stringify(formOf(data.callerPanel));
  const alertsOn = data.settings.alerts.enabled;
  const presetButtons = alertsOn && data.settings.alerts.presetButtons ? data.settings.alerts.presets.slice(0, Math.min(5, data.plan.limits.maxAlertPresets)) : [];
  const posted = data.callerPanel.posted;
  const channelName = (id: string) => data.discord.channels.find((c) => c.id === id)?.name;

  // Lo que se verá en Discord: sin Premium no se aplican color, imagen ni emojis propios.
  const color = (pro && f.color) || data.branding.color;
  const imageUrl = pro ? f.imageUrl : null;
  const createEmoji = (pro && f.createEmoji) || '⚔️';
  const alertEmoji = (pro && f.alertEmoji) || '🚨';
  const contents = data.contents.filter((c) => !c.locked);
  const half = Math.ceil(contents.length / 2);
  const cols = [contents.slice(0, half), contents.slice(half)].filter((c) => c.length);
  const roleName = (id?: string) => data.discord.roles.find((r) => r.id === id)?.name;

  const submit = () => save(() => api.saveCallerPanel(data.guild.id, f), posted.length ? t('Guardado. Paneles publicados actualizados.') : undefined);

  return (
    <div className="stack">
      <p className="muted" style={{ margin: 0 }}>
        <span dangerouslySetInnerHTML={{ __html: t('Es el panel fijo que los Callers usan para crear pings y lanzar alertas. Se pone en un canal desde aquí o con <code>/panel-ping</code>, y al guardar se actualizan solos los que ya están puestos.') }} />
      </p>

      <div className="cp-grid">
        <div className="stack">
          <div className="card stack">
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h2 style={{ margin: 0 }}>{t('Textos y botones')}</h2>
              <button className="btn-sm btn-ghost" style={{ marginLeft: 'auto' }} onClick={() => setF({ ...f, ...DEFAULTS })}>
                {t('Restaurar textos')}
              </button>
            </div>
            <label className="field">
              {t('Título')}
              <input value={f.title} maxLength={256} onChange={(e) => set('title', e.target.value)} />
            </label>
            <label className="field">
              {t('Descripción')}
              <textarea rows={7} value={f.description} maxLength={2000} onChange={(e) => set('description', e.target.value)} />
              <span className="muted small">{t('Admite el formato de Discord: **negrita**, listas, emojis y menciones.')}</span>
            </label>
            <div className="grid-2">
              <label className="field">
                {t('Botón para crear pings')}
                <input value={f.createLabel} maxLength={40} onChange={(e) => set('createLabel', e.target.value)} />
              </label>
              <label className="field">
                {t('Botón de alerta')}
                <input value={f.alertLabel} maxLength={40} disabled={!f.showAlertButton} onChange={(e) => set('alertLabel', e.target.value)} />
              </label>
            </div>
            <Check checked={f.showContents} onChange={(v) => set('showContents', v)} label={t('Mostrar la lista de contenidos con su rol de aviso')} />
            <Check checked={f.showAlertButton} onChange={(v) => set('showAlertButton', v)} label={t('Mostrar el botón de alerta 🚨')} />
            {f.showAlertButton && !alertsOn && (
              <p className="notice small" style={{ margin: 0 }}>
                {t('Las alertas están desactivadas: el botón no saldrá hasta que las actives.')}{' '}
                <a href={`#/g/${data.guild.id}/alertas`}>{t('Ir a Alertas')}</a>
              </p>
            )}
            <Check checked={f.showPanelLink} onChange={(v) => set('showPanelLink', v)} label={t('Mostrar el botón «Configurar» que lleva a este panel web')} />
          </div>

          <div className={`card stack kf-pro${pro ? '' : ' locked'}`}>
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h2 style={{ margin: 0 }}>{t('Extras {plan}', { plan: featureTier('callerPanelPro') })}</h2>
              {!pro && <span className="muted small">{t('Se activan desde {plan}', { plan: featureTier('callerPanelPro') })}</span>}
            </div>
            <div className="grid-2">
              <label className="field">
                {t('Color del panel')}
                <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                  <input type="color" disabled={!pro} value={f.color ?? data.branding.color} onChange={(e) => set('color', e.target.value.toUpperCase())} style={{ width: 56, flex: 'none' }} />
                  <button className="btn-sm btn-ghost" disabled={!pro || !f.color} onClick={() => set('color', null)}>
                    {t('Usar el de la marca')}
                  </button>
                </div>
              </label>
              <label className="field">
                {t('Imagen grande (enlace https)')}
                <input type="url" disabled={!pro} placeholder="https://…" value={f.imageUrl ?? ''} maxLength={500} onChange={(e) => set('imageUrl', e.target.value.trim() || null)} />
              </label>
              <label className="field">
                {t('Emoji del botón de pings')}
                <input disabled={!pro} placeholder="⚔️" value={f.createEmoji ?? ''} maxLength={16} onChange={(e) => set('createEmoji', e.target.value.trim() || null)} />
              </label>
              <label className="field">
                {t('Emoji del botón de alerta')}
                <input disabled={!pro} placeholder="🚨" value={f.alertEmoji ?? ''} maxLength={16} onChange={(e) => set('alertEmoji', e.target.value.trim() || null)} />
              </label>
            </div>
            <span className="muted small">{t('Con un plan de pago el panel tampoco lleva el nombre del bot en el pie.')}</span>
          </div>
        </div>

        <div className="tk-preview cp-preview" aria-label={t('Vista previa en Discord')}>
          <div className="muted small" style={{ marginBottom: 6 }}>{t('Vista previa')}</div>
          <div className="tk-embed" style={{ borderLeftColor: color }}>
            <span className="small" style={{ color: '#f2f3f5', fontWeight: 600 }}>
              {`${data.branding.guildName} ${data.branding.guildTag}`.trim()} • {t('Mesa de Callers')}
            </span>
            <strong>{f.title || DEFAULTS.title}</strong>
            <div className="small tk-embed-text">
              <DiscordText text={f.description || DEFAULTS.description} />
            </div>
            {f.showContents && cols.length > 0 && (
              <div className="cp-cols">
                {cols.map((col, i) => (
                  <div key={i} className="small">
                    <strong>{i === 0 ? t('Contenidos') : ' '}</strong>
                    {col.map((c) => {
                      const target = data.settings.pingRoles[c.id];
                      const role = target === 'everyone' || target === 'here' ? target : roleName(target);
                      return (
                        <div key={c.id}>
                          {c.emoji} {c.name}
                          {role && <span className="cp-mention"> · @{role}</span>}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
            {imageUrl && <img className="cp-image" src={imageUrl} alt="" referrerPolicy="no-referrer" />}
            {!pro && <span className="muted small">MassUp</span>}
          </div>
          <div className="tk-buttons">
            <span className="tk-btn tk-btn-success">{createEmoji} {f.createLabel || DEFAULTS.createLabel}</span>
            {f.showAlertButton && alertsOn && <span className="tk-btn tk-btn-danger">{alertEmoji} {f.alertLabel || DEFAULTS.alertLabel}</span>}
            <span className="tk-btn tk-btn-secondary">🔄</span>
            {f.showPanelLink && <span className="tk-btn tk-btn-secondary">🖥️ {t('Configurar')}</span>}
          </div>
          {presetButtons.length > 0 && (
            <div className="tk-buttons" style={{ marginTop: 6 }}>
              {presetButtons.map((p, i) => (
                <span key={i} className="tk-btn tk-btn-secondary">{p.emoji} {p.label}</span>
              ))}
            </div>
          )}
          <span className="muted small" style={{ display: 'block', marginTop: 8 }}>
            <a href={`#/g/${data.guild.id}/alertas`}>{t('Configurar las alertas y sus botones')}</a>
          </span>
        </div>
      </div>

      <div className="card stack">
        <h2 style={{ margin: 0 }}>{t('Dónde está puesto')}</h2>
        {posted.length ? (
          <div className="stack" style={{ gap: 6 }}>
            {posted.map((p) => (
              <div key={p.messageId} className="row cp-posted">
                <span className="pt-ellipsis">#{channelName(p.channelId) ?? t('canal desconocido')}</span>
                <span className="spacer" />
                <a className="btn btn-sm btn-ghost" href={p.url} target="_blank" rel="noreferrer">{t('Ver mensaje')}</a>
                <button
                  className="btn-sm btn-ghost pg-cancel"
                  onClick={() => {
                    if (confirm(t('¿Borrar este panel de Discord?'))) void save(() => api.removeCallerPanel(data.guild.id, p.messageId), t('Panel quitado'));
                  }}
                >
                  {t('Quitar')}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted small" style={{ margin: 0 }}>{t('Todavía no hay paneles puestos que el bot recuerde. Los puestos antes de esta versión se actualizan con su botón 🔄.')}</p>
        )}
        <div className="row" style={{ gap: 8 }}>
          <select value={channelId} onChange={(e) => setChannelId(e.target.value)} style={{ flex: '1 1 200px', minWidth: 0 }}>
            <option value="">{t('Elige un canal')}</option>
            {data.discord.channels.map((c) => (
              <option key={c.id} value={c.id} disabled={!c.botCanSend}>
                #{c.name}
                {c.botCanSend ? '' : ` (${t('el bot no puede escribir')})`}
              </option>
            ))}
          </select>
          <button
            className="btn-sm btn-primary"
            disabled={!channelId || dirty}
            title={dirty ? t('Guarda los cambios antes de publicar') : undefined}
            onClick={() => void save(() => api.publishCallerPanel(data.guild.id, channelId), t('Panel publicado'))}
          >
            {t('Publicar en Discord')}
          </button>
        </div>
        {dirty && <span className="muted small">{t('Guarda los cambios antes de publicar.')}</span>}
      </div>

      {dirty && (
        <div className="savebar" role="status">
          <span>{t('Tienes cambios sin guardar')}</span>
          <span className="spacer" />
          <button className="btn-ghost btn-sm" onClick={() => setF(formOf(data.callerPanel))}>{t('Descartar')}</button>
          <button className="btn-primary btn-sm" onClick={() => void submit()}>{t('Guardar cambios')}</button>
        </div>
      )}
    </div>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="row small" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
      <input type="checkbox" style={{ width: 18, height: 18, flex: 'none' }} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}
