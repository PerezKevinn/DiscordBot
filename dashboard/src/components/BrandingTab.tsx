/**
 * Pestaña "Marca" (Premium): nombre, siglas, lema, color y logo propios, con una vista previa en
 * vivo de cómo se ven en el banner y los mensajes. Sin Premium se ve desactivada, pero la vista
 * previa enseña cómo quedaría.
 */
import { useMemo, useState } from 'react';
import { api } from '../api';
import type { GuildData } from '../types';
import type { Save } from './GuildPanel';

// Mismo límite que el servidor (src/utils/logo.ts); se comprueba aquí para avisar antes de subir.
const MAX_LOGO_BYTES = 4 * 1024 * 1024;

/** Formulario de marca. En plan gratis se muestra desactivado. */
export function BrandingTab({ data, save }: { data: GuildData; save: Save }) {
  const premium = data.plan.limits.customBranding;
  const [b, setB] = useState(data.branding);
  const dirty =
    b.guildName !== data.branding.guildName ||
    b.guildTag !== data.branding.guildTag ||
    b.motto !== data.branding.motto ||
    b.color !== data.branding.color;
  // Cambia al recibir datos nuevos (p. ej. tras subir un logo) para que el navegador no use la copia vieja.
  const logoVersion = useMemo(() => Date.now(), [data]);
  const logo = data.branding.customLogo ? `/api/guilds/${data.guild.id}/logo?v=${logoVersion}` : data.guild.icon;

  const onLogo = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > MAX_LOGO_BYTES) {
      window.alert('El logo debe ser PNG, JPG o WEBP de máximo 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => void save(() => api.uploadLogo(data.guild.id, String(reader.result)), 'Logo actualizado');
    reader.readAsDataURL(file);
  };

  return (
    <div className="stack">
      {!premium && (
        <div className="notice row" style={{ margin: 0 }}>
          <span>
            💎 La marca propia es <strong>Premium</strong>. Ahora tus pings usan el nombre y el icono de tu servidor de Discord. Prueba los campos: la vista previa
            te enseña cómo quedaría.
          </span>
          <span className="spacer" />
          <a className="btn btn-sm btn-primary" href={`#/g/${data.guild.id}/plan`}>Ver Premium</a>
        </div>
      )}

      <div className="br-layout">
        <div className="stack">
          <div className="card stack">
            <h2 style={{ margin: 0 }}>✒️ Nombre y estilo</h2>
            <div className="grid-2">
              <label className="field">
                Nombre del gremio
                <input value={b.guildName} maxLength={40} onChange={(e) => setB({ ...b, guildName: e.target.value })} />
              </label>
              <label className="field">
                Siglas
                <input value={b.guildTag} maxLength={8} placeholder="[KOS]" onChange={(e) => setB({ ...b, guildTag: e.target.value })} />
              </label>
            </div>
            <label className="field">
              Lema
              <input value={b.motto} maxLength={80} placeholder="Sale en el banner de cada ping" onChange={(e) => setB({ ...b, motto: e.target.value })} />
            </label>
            <label className="field">
              Color de los mensajes
              <span className="br-color">
                <input type="color" value={b.color} onChange={(e) => setB({ ...b, color: e.target.value.toUpperCase() })} />
                <code>{b.color}</code>
              </span>
            </label>
          </div>

          <div className="card stack">
            <h2 style={{ margin: 0 }}>🖼️ Logo del banner</h2>
            <div className="br-logo-row">
              {logo ? <img className="br-logo" src={logo} alt="" /> : <span className="br-logo br-logo-empty">?</span>}
              <p className="muted small" style={{ margin: 0 }}>
                {data.branding.customLogo
                  ? 'Tienes un logo propio. Se recorta en cuadrado y sale en el banner de cada ping.'
                  : 'Ahora se usa el icono de tu servidor de Discord. Sube uno cuadrado para el banner.'}
              </p>
            </div>
            <div className="row">
              <label className={`btn btn-sm${premium ? '' : ' disabled'}`} aria-disabled={!premium}>
                📤 Subir logo
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={!premium} onChange={(e) => onLogo(e.target.files?.[0])} />
              </label>
              {data.branding.customLogo && (
                <button className="btn-sm btn-ghost pg-cancel" onClick={() => void save(() => api.deleteLogo(data.guild.id), 'Logo quitado')}>
                  Quitar logo
                </button>
              )}
              <span className="muted small">PNG, JPG o WEBP de hasta 4 MB.</span>
            </div>
          </div>
        </div>

        <div className="card stack br-preview-card">
          <h2 style={{ margin: 0 }}>👀 Vista previa</h2>
          <div className="br-discord">
            <div className="br-banner" style={{ ['--brand' as string]: b.color }}>
              {logo ? <img src={logo} alt="" /> : <span className="br-banner-logo-empty">⚔️</span>}
              <div style={{ minWidth: 0 }}>
                <div className="br-banner-name">
                  {b.guildName || data.guild.name} {b.guildTag && <span>{b.guildTag}</span>}
                </div>
                <div className="br-banner-motto">{b.motto || 'ARMEN PARTY • ANÓTENSE EN SU ROL'}</div>
              </div>
            </div>
            <div className="br-embed" style={{ borderLeftColor: b.color }}>
              <div className="br-embed-author">
                {b.guildName || data.guild.name} {b.guildTag} • Ping
              </div>
              <strong>⚔️ ZvZ con la alianza · 20:00</strong>
              <span>🛡️ Tanque 2/2 · 💚 Healer 3/3 · 🏹 DPS 4/6</span>
              {!premium && <span className="br-footer">Creado con MassUp</span>}
            </div>
          </div>
          <p className="muted small" style={{ margin: 0 }}>Así se ven el banner de los pings y el color de los mensajes del bot.</p>
        </div>
      </div>

      {dirty && premium && (
        <div className="savebar" role="status">
          <span>✏️ Tienes cambios sin guardar</span>
          <span className="spacer" />
          <button className="btn-ghost btn-sm" onClick={() => setB(data.branding)}>Descartar</button>
          <button className="btn-primary btn-sm" onClick={() => void save(() => api.saveBranding(data.guild.id, b), 'Marca guardada')}>Guardar marca</button>
        </div>
      )}
    </div>
  );
}
