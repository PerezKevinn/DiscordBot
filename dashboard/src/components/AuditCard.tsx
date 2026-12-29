/** Registro de cambios del panel: quién cambió qué. Se pide al desplegarlo. */
import { useState } from 'react';
import { api } from '../api';
import type { AuditEntry } from '../types';
import { locale, t } from '../i18n';

// Texto de cada acción (método y ruta de la API).
const ACTIONS: Record<string, string> = {
  'PATCH /settings': 'Cambió los ajustes',
  'PUT /tickets': 'Cambió los tickets',
  'POST /tickets/panels/:panelId/publish': 'Publicó un panel de tickets',
  'PATCH /caller-panel': 'Cambió el panel de Callers',
  'POST /caller-panel/publish': 'Publicó el panel de Callers',
  'DELETE /caller-panel/posted/:messageId': 'Quitó un panel de Callers',
  'POST /contents': 'Creó un contenido',
  'PUT /contents/:contentId': 'Editó un contenido',
  'DELETE /contents/:contentId': 'Borró un contenido',
  'POST /contents/:contentId/activate': 'Cambió qué contenidos están activos',
  'POST /contents/import': 'Importó una compo',
  'POST /contents/reset': 'Restableció los contenidos',
  'PATCH /branding': 'Cambió la marca',
  'PUT /logo': 'Cambió el logo',
  'DELETE /logo': 'Quitó el logo',
  'POST /pings/:pingId/close': 'Cerró un ping',
  'PATCH /points/settings': 'Cambió los ajustes de puntos',
  'PUT /points/pings/:pingId': 'Repartió puntos de una salida',
  'POST /points/adjust': 'Ajustó puntos',
  'DELETE /points/awards/:awardId': 'Deshizo un reparto de puntos',
  'POST /points/season': 'Empezó una temporada',
  'PATCH /loot/settings': 'Cambió los ajustes de loot',
  'PUT /loot/splits/:splitId/paid': 'Marcó un pago de loot',
  'DELETE /loot/splits/:splitId': 'Borró un reparto de loot',
  'PUT /albion/settings': 'Cambió el vínculo de Albion',
  'POST /albion/links/:userId/approve': 'Aprobó un vínculo',
  'POST /albion/links/:userId/reject': 'Rechazó un vínculo',
  'DELETE /albion/links/:userId': 'Quitó un vínculo',
  'POST /albion/sync': 'Revisó los roles de Albion',
  'PUT /killfeed': 'Cambió el killboard',
  'PATCH /regear/settings': 'Cambió los ajustes de regear',
  'POST /regear/:regearId/status': 'Resolvió un regear',
  'PATCH /bank/settings': 'Cambió los ajustes del banco',
  'POST /bank/moves': 'Movió plata en el banco',
  'POST /bank/withdrawals/:withdrawalId': 'Resolvió un retiro',
  'POST /redeem': 'Canjeó un código',
  'POST /trial': 'Activó la prueba',
  'POST /plan': 'Cambió el plan',
};

export function AuditCard({ guildId }: { guildId: string }) {
  const [data, setData] = useState<{ entries: AuditEntry[]; keepDays: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = async () => {
    setFailed(false);
    try {
      setData(await api.audit(guildId));
    } catch {
      setFailed(true);
    }
  };

  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Registro de cambios')}</h2>
        {!data && <button className="btn-sm btn-ghost" style={{ marginLeft: 'auto' }} onClick={() => void load()}>{t('Ver cambios')}</button>}
      </div>
      {failed && <p className="notice small" style={{ margin: 0 }}>{t('No se pudo cargar el registro.')}</p>}
      {data && <p className="muted small" style={{ margin: 0 }}>{t('Quién cambió qué desde el panel en los últimos {n} días. Lo ven todos los que pueden abrirlo.', { n: data.keepDays })}</p>}
      {data && data.entries.length === 0 && <p className="muted" style={{ margin: 0 }}>{t('Todavía no hay cambios apuntados.')}</p>}
      {data && data.entries.length > 0 && (
        <ul className="stack" style={{ margin: 0, padding: 0, listStyle: 'none', maxHeight: 360, overflowY: 'auto', gap: 8 }}>
          {data.entries.map((e, i) => (
            <li key={`${e.at}-${i}`} style={{ overflowWrap: 'anywhere' }}>
              <strong>{e.userName}</strong> · {t(ACTIONS[e.action] ?? e.action)}
              {e.detail ? ` (${e.detail})` : ''}{' '}
              <span className="muted small">{new Date(e.at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
