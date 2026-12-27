/** Selector de servidores: los que ya tienen el bot y los que se pueden invitar. */
import { useState } from 'react';
import type { Me } from '../types';
import { t } from '../i18n';
import { Icon } from './Icon';

/** Icono del servidor o, si no tiene, sus iniciales. */
export function GuildIcon({ name, icon, size = 44 }: { name: string; icon: string | null; size?: number }) {
  if (icon) return <img src={icon} alt="" style={{ width: size, height: size }} />;
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 3)
    .toUpperCase();
  return (
    <span className="guild-avatar" style={{ width: size, height: size }}>
      {initials}
    </span>
  );
}

/** Lista de servidores que el usuario puede gestionar, separados según si el bot está dentro. */
export function GuildPicker({ guilds }: { guilds: Me['guilds'] }) {
  const [q, setQ] = useState('');
  const n = q.trim().toLowerCase();
  const shown = n ? guilds.filter((g) => g.name.toLowerCase().includes(n)) : guilds;
  const withBot = shown.filter((g) => g.botPresent);
  const withoutBot = shown.filter((g) => !g.botPresent);

  return (
    <div className="stack">
      <div className="gp-head">
        <div>
          <h1 style={{ margin: 0 }}>{t('Tus servidores')}</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>{t('Elige uno para configurarlo. Solo salen los servidores donde tienes el permiso')} <strong>{t('Gestionar servidor')}</strong>.</p>
        </div>
        {guilds.length > 6 && (
          <div className="ip-search gp-search">
            <Icon name="search" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Buscar servidor…')} aria-label={t('Buscar servidor')} />
          </div>
        )}
      </div>

      {guilds.length === 0 && (
        <div className="card pt-empty">
          <div className="pg-empty-icon"><Icon name="castle" size={28} /></div>
          <strong>{t('No administras ningún servidor')}</strong>
          <span className="muted small">{t('Necesitas el permiso Gestionar servidor en un servidor de Discord para añadir MassUp.')}</span>
        </div>
      )}
      {guilds.length > 0 && shown.length === 0 && <p className="muted">{t('Ningún servidor coincide con «{q}».', { q })}</p>}

      {withBot.length > 0 && (
        <section className="stack" style={{ gap: 10 }}>
          <h2 className="pg-group-title">
            {t('Con MassUp')} <span className="pg-count">{withBot.length}</span>
          </h2>
          <div className="guild-grid">
            {withBot.map((g) => (
              <a key={g.id} className="guild-card gp-card" href={`#/g/${g.id}`}>
                <GuildIcon name={g.name} icon={g.icon} size={48} />
                <span className="gp-text">
                  <strong>{g.name}</strong>
                  <span className="gp-status"><span className="gp-dot" /> {t('Bot activo')}</span>
                </span>
                <span className="gp-go" aria-hidden="true">→</span>
              </a>
            ))}
          </div>
        </section>
      )}

      {withoutBot.length > 0 && (
        <section className="stack" style={{ gap: 10 }}>
          <h2 className="pg-group-title">
            {t('Añadir MassUp')} <span className="pg-count">{withoutBot.length}</span>
          </h2>
          <div className="guild-grid">
            {withoutBot.map((g) => (
              <a key={g.id} className="guild-card gp-card off" href={g.inviteUrl} target="_blank" rel="noopener">
                <GuildIcon name={g.name} icon={g.icon} size={48} />
                <span className="gp-text">
                  <strong>{g.name}</strong>
                  <span className="muted small">{t('Sin el bot todavía')}</span>
                </span>
                <span className="btn btn-sm btn-primary gp-invite">{t('Invitar')}</span>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
