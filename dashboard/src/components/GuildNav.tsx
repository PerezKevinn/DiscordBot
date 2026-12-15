/**
 * Navegación del panel de un servidor: barra lateral agrupada por secciones en escritorio y menú
 * desplegable en móvil. Para añadir un módulo nuevo basta con añadir una entrada a NAV y su
 * componente en GuildPanel.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { tierLabel, type GuildData } from '../types';
import { GuildIcon } from './GuildPicker';
import { GUIDE_EVENT, guidePending } from './GuideTab';
import { t } from '../i18n';

/** Entrada del menú. badge devuelve un contador opcional a partir de los datos del servidor. */
export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  badge?: (data: GuildData) => number | null;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

// Iconos de trazo de 24×24; heredan el color del texto.
const svg = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const ICONS = {
  pings: svg(<><path d="M14.5 17.5 3 6V3h3l11.5 11.5" /><path d="m13 19 6-6" /><path d="m16 16 4 4" /><path d="m19 21 2-2" /></>),
  points: svg(<><path d="M8 21h8" /><path d="M12 17v4" /><path d="M7 4h10v5a5 5 0 0 1-10 0V4z" /><path d="M17 5h3v2a3 3 0 0 1-3 3" /><path d="M7 5H4v2a3 3 0 0 0 3 3" /></>),
  loot: svg(<><path d="M6 8h12l1.5 12h-15L6 8z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /><path d="M12 12v4" /><path d="M10 14h4" /></>),
  tickets: svg(<><path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4V8z" /><path d="M9 6v12" strokeDasharray="2 2" /></>),
  albion: svg(<><path d="M9 17H7A5 5 0 0 1 7 7h2" /><path d="M15 7h2a5 5 0 0 1 0 10h-2" /><path d="M8 12h8" /></>),
  killboard: svg(<><path d="M12 2 4 6v6c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V6l-8-4z" /><path d="m9 9 6 6" /><path d="m15 9-6 6" /></>),
  bank: svg(<><path d="M3 10h18" /><path d="M12 3 3 8v2h18V8l-9-5z" /><path d="M5 10v8" /><path d="M10 10v8" /><path d="M14 10v8" /><path d="M19 10v8" /><path d="M3 21h18" /></>),
  regear: svg(<><path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z" /><path d="M12 9v6" /><path d="M9 12h6" /></>),
  callerPanel: svg(<><rect x="3" y="4" width="18" height="14" rx="2" /><path d="M7 9h10M7 13h6" /><path d="M9 21h6" /></>),
  alerts: svg(<><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>),
  contents: svg(<><path d="M12 3 3 8l9 5 9-5-9-5z" /><path d="m3 13 9 5 9-5" /></>),
  settings: svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>),
  brand: svg(<><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3z" /><path d="m9 12 2 2 4-4" /></>),
  plan: svg(<><path d="M6 3h12l4 6-10 12L2 9l4-6z" /><path d="M2 9h20" /><path d="m12 21-4-12 4-6 4 6-4 12" /></>),
  guide: svg(<><path d="M4 22V4a1 1 0 0 1 1-1h11l-2 4 2 4H5" /></>),
  chevron: svg(<path d="m6 9 6 6 6-6" />),
};

/** Secciones del panel, en orden. */
export const NAV: NavGroup[] = [
  {
    label: 'Empieza aquí',
    items: [{ id: 'inicio', label: 'Primeros pasos', icon: ICONS.guide, badge: (d) => guidePending(d) || null }],
  },
  {
    label: 'Actividad',
    items: [
      { id: 'pings', label: 'Pings activos', icon: ICONS.pings, badge: (d) => d.pings.length || null },
      { id: 'puntos', label: 'Puntos', icon: ICONS.points },
      { id: 'loot', label: 'Reparto de loot', icon: ICONS.loot },
      { id: 'regear', label: 'Regear', icon: ICONS.regear },
      { id: 'banco', label: 'Banco', icon: ICONS.bank },
    ],
  },
  {
    label: 'Gremio',
    items: [
      { id: 'tickets', label: 'Tickets', icon: ICONS.tickets, badge: (d) => d.tickets.open.length || null },
      { id: 'albion', label: 'Vincular personaje', icon: ICONS.albion },
      { id: 'killboard', label: 'Killboard', icon: ICONS.killboard },
    ],
  },
  {
    label: 'Configuración',
    items: [
      { id: 'contenidos', label: 'Contenidos y builds', icon: ICONS.contents },
      { id: 'mesa', label: 'Panel de Callers', icon: ICONS.callerPanel },
      { id: 'alertas', label: 'Alertas', icon: ICONS.alerts },
      { id: 'ajustes', label: 'Ajustes', icon: ICONS.settings },
      { id: 'marca', label: 'Marca', icon: ICONS.brand },
    ],
  },
  {
    label: 'Cuenta',
    items: [{ id: 'plan', label: 'Plan', icon: ICONS.plan }],
  },
];

/** Ids de todas las secciones. */
export const NAV_IDS = NAV.flatMap((g) => g.items.map((i) => i.id));

/** Barra lateral (escritorio) o menú desplegable (móvil) con las secciones del servidor. */
export function GuildNav({ data, current }: { data: GuildData; current: string }) {
  const [open, setOpen] = useState(false);
  // Las misiones marcadas a mano no cambian los datos: se vuelve a dibujar para el contador.
  const [, bump] = useState(0);
  useEffect(() => {
    const on = () => bump((n) => n + 1);
    window.addEventListener(GUIDE_EVENT, on);
    return () => window.removeEventListener(GUIDE_EVENT, on);
  }, []);
  // Al cambiar de sección en móvil, el menú se cierra solo.
  useEffect(() => setOpen(false), [current]);

  const active = NAV.flatMap((g) => g.items).find((i) => i.id === current);
  const paid = data.plan.tier !== 'free';

  return (
    <aside className="side">
      <div className="side-guild">
        <GuildIcon name={data.guild.name} icon={data.guild.icon} size={40} />
        <div className="side-guild-text">
          <strong title={data.guild.name}>{data.guild.name}</strong>
          <span className={`badge${paid ? ' premium' : ''}`}>{tierLabel(data.plan.tier)}</span>
        </div>
      </div>
      <a className="side-switch" href="#/">{t('Cambiar de servidor')}</a>

      <button className="side-toggle" aria-expanded={open} aria-controls="side-nav" onClick={() => setOpen((v) => !v)}>
        {active?.icon}
        <span>{t(active?.label ?? 'Secciones')}</span>
        <span className="spacer" />
        <span className={`side-chevron${open ? ' open' : ''}`}>{ICONS.chevron}</span>
      </button>

      <nav id="side-nav" className={`side-nav${open ? ' open' : ''}`} aria-label={t('Secciones del servidor')}>
        {NAV.map((g) => (
          <div key={g.label} className="side-group">
            <span className="side-label">{t(g.label)}</span>
            {g.items.map((item) => {
              const badge = item.badge?.(data) ?? null;
              return (
                <a
                  key={item.id}
                  href={`#/g/${data.guild.id}/${item.id}`}
                  className={`side-item${item.id === current ? ' active' : ''}`}
                  aria-current={item.id === current ? 'page' : undefined}
                >
                  {item.icon}
                  <span>{t(item.label)}</span>
                  {badge !== null && <span className="side-count">{badge}</span>}
                </a>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}
