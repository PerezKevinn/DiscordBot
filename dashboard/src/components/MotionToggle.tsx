/** Ajuste de usuario "Reducir animaciones": lo recuerda en localStorage y public/motion.js lo aplica al cargar. */
import { useState } from 'react';
import { t } from '../i18n';

const KEY = 'massup-motion';
const isReduced = () => document.documentElement.getAttribute('data-motion') === 'reduce';

/** Botón de la barra superior que activa o quita las animaciones del panel. */
export function MotionToggle({ className = '' }: { className?: string }) {
  const [reduced, setReduced] = useState(isReduced);

  const toggle = () => {
    const next = !reduced;
    if (next) document.documentElement.setAttribute('data-motion', 'reduce');
    else document.documentElement.removeAttribute('data-motion');
    try {
      if (next) localStorage.setItem(KEY, 'reduce');
      else localStorage.removeItem(KEY);
    } catch {
      // Sin almacenamiento: el ajuste solo dura esta visita.
    }
    setReduced(next);
  };

  const label = reduced ? t('Activar animaciones') : t('Reducir animaciones');
  return (
    <button type="button" className={`motion-toggle ${className}`.trim()} onClick={toggle} aria-pressed={reduced} aria-label={label} title={label}>
      <svg className="i-on" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
      </svg>
      <svg className="i-off" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="8" />
        <path d="M9 12h6" />
      </svg>
    </button>
  );
}
