/**
 * Navegación del panel de un servidor: barra lateral agrupada por secciones en escritorio y menú
 * desplegable en móvil. Para añadir un módulo nuevo basta con añadir una entrada a NAV y su
 * componente en GuildPanel.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { tierLabel, type GuildData } from '../types';
import { GuildIcon } from './GuildPicker';
import { Icon } from './Icon';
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

/** Secciones del panel, en orden. */
export const NAV: NavGroup[] = [
  {
    label: 'Empieza aquí',
    items: [{ id: 'inicio', label: 'Primeros pasos', icon: <Icon name="guide" />, badge: (d) => guidePending(d) || null }],
  },
  {
    label: 'Actividad',
    items: [
      { id: 'pings', label: 'Pings activos', icon: <Icon name="pings" />, badge: (d) => d.pings.length || null },
      { id: 'puntos', label: 'Puntos', icon: <Icon name="points" /> },
      { id: 'loot', label: 'Reparto de loot', icon: <Icon name="loot" /> },
      { id: 'regear', label: 'Regear', icon: <Icon name="regear" /> },
      { id: 'banco', label: 'Banco', icon: <Icon name="bank" /> },
    ],
  },
  {
    label: 'Gremio',
    items: [
      { id: 'tickets', label: 'Tickets', icon: <Icon name="tickets" />, badge: (d) => d.tickets.open.length || null },
      { id: 'albion', label: 'Vincular personaje', icon: <Icon name="albion" /> },
      { id: 'killboard', label: 'Killboard', icon: <Icon name="killboard" /> },
    ],
  },
  {
    label: 'Configuración',
    items: [
      { id: 'contenidos', label: 'Contenidos y builds', icon: <Icon name="contents" /> },
      { id: 'mesa', label: 'Panel de Callers', icon: <Icon name="callerPanel" /> },
      { id: 'alertas', label: 'Alertas', icon: <Icon name="alerts" /> },
      { id: 'ajustes', label: 'Ajustes', icon: <Icon name="settings" /> },
      { id: 'marca', label: 'Marca', icon: <Icon name="brand" /> },
    ],
  },
  {
    label: 'Cuenta',
    items: [{ id: 'plan', label: 'Plan', icon: <Icon name="plan" /> }],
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
        <span className={`side-chevron${open ? ' open' : ''}`}><Icon name="chevron" /></span>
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
