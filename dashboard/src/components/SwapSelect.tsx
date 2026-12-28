/** Desplegable de un elemento bloqueado por el plan: elige cuál de los activos le cede el sitio. */
import { t } from '../i18n';

export function SwapSelect({ options, onPick, disabled }: { options: { id: string; label: string }[]; onPick: (id: string) => void; disabled?: boolean }) {
  return (
    <select className="swap-select" value="" disabled={disabled} aria-label={t('Usar en lugar de…')} onChange={(e) => e.target.value && onPick(e.target.value)}>
      <option value="">{t('Usar en lugar de…')}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>{o.label}</option>
      ))}
    </select>
  );
}
