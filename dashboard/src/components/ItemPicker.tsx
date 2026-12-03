/** Buscador de ítems del catálogo para un hueco de la build. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { BUILD_SLOTS, iconUrl, type CatalogItem, type ItemSlot } from '../types';

// El catálogo (unos 450 ítems) se descarga una vez y se busca en el navegador.
let catalogPromise: Promise<CatalogItem[]> | null = null;

/** Catálogo de ítems, o null mientras carga. Si la descarga falla, el siguiente uso lo reintenta. */
export function useCatalog() {
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  useEffect(() => {
    catalogPromise ??= api.items();
    catalogPromise.then(setItems, () => {
      catalogPromise = null;
    });
  }, []);
  return items;
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Familias para filtrar, deducidas del id del ítem. El orden importa: gana la primera que encaja
// (p. ej. CROSSBOW antes que BOW, ICEGAUNTLETS antes que KNUCKLES/GAUNTLETS).
type Family = { key: string; label: string; re: RegExp };
const WEAPON_FAMILIES: Family[] = [
  { key: 'tool', label: '⛏️ Herramientas', re: /_TOOL_/ },
  { key: 'shape', label: '🐺 Cambiaformas', re: /SHAPESHIFTER/ },
  { key: 'frost', label: '❄️ Escarcha', re: /FROSTSTAFF|GLACIALSTAFF|ICEGAUNTLETS|ICECRYSTAL/ },
  { key: 'fire', label: '🔥 Fuego', re: /FIRESTAFF|INFERNOSTAFF|FIRE_RINGPAIR/ },
  { key: 'arcane', label: '🔮 Arcano', re: /ARCANESTAFF|ENIGMATICSTAFF|ARCANE_RINGPAIR/ },
  { key: 'holy', label: '✨ Sagrado', re: /HOLYSTAFF|DIVINESTAFF/ },
  { key: 'nature', label: '🌿 Naturaleza', re: /NATURESTAFF|WILDSTAFF/ },
  { key: 'cursed', label: '💀 Maldito', re: /CURSEDSTAFF|DEMONICSTAFF|SKULLORB|ENIGMATICORB/ },
  { key: 'qstaff', label: '🥢 Bastón de combate', re: /QUARTERSTAFF|IRONCLADEDSTAFF|DOUBLEBLADEDSTAFF|COMBATSTAFF|ROCKSTAFF|TWINSCYTHE/ },
  { key: 'xbow', label: '🎯 Ballestas', re: /CROSSBOW/ },
  { key: 'bow', label: '🏹 Arcos', re: /BOW/ },
  { key: 'gloves', label: '🥊 Guanteletes', re: /KNUCKLES|GAUNTLETS/ },
  { key: 'spear', label: '🔱 Lanzas', re: /SPEAR|GLAIVE|TRIDENT|HARPOON|LANCE/ },
  { key: 'dagger', label: '🗡️ Dagas', re: /DAGGER|CLAWPAIR|RAPIER|DUALSICKLE|KATAR/ },
  { key: 'hammer', label: '🔨 Martillos', re: /HAMMER|RAM_/ },
  { key: 'mace', label: '🏏 Mazas', re: /MACE|FLAIL/ },
  { key: 'axe', label: '🪓 Hachas', re: /AXE|HALBERD|SCYTHE/ },
  { key: 'sword', label: '⚔️ Espadas', re: /SWORD|CLAYMORE|CLEAVER|SCIMITAR/ },
];
const ARMOR_FAMILIES: Family[] = [
  { key: 'cloth', label: '🧵 Tela', re: /_CLOTH/ },
  { key: 'leather', label: '🦊 Cuero', re: /_LEATHER/ },
  { key: 'plate', label: '🛡️ Placas', re: /_PLATE/ },
  { key: 'gatherer', label: '🧺 Recolección', re: /_GATHERER/ },
];
const FAMILIES: Partial<Record<ItemSlot, Family[]>> = { weapon: WEAPON_FAMILIES, head: ARMOR_FAMILIES, armor: ARMOR_FAMILIES, shoes: ARMOR_FAMILIES };

const familyOf = (slot: ItemSlot, id: string) => FAMILIES[slot]?.find((f) => f.re.test(id))?.key ?? 'other';

/** Diálogo para elegir un ítem de un hueco; onPick(null) vacía el hueco. Se cierra con Escape. */
export function ItemPicker({ slot, selected, onPick, onClose }: {
  slot: ItemSlot;
  selected?: string;
  onPick: (id: string | null) => void;
  onClose: () => void;
}) {
  const catalog = useCatalog();
  const [q, setQ] = useState('');
  const [family, setFamily] = useState<string>('all');
  const input = useRef<HTMLInputElement>(null);
  const label = BUILD_SLOTS.find((s) => s.slot === slot)?.label ?? slot;
  const current = catalog?.find((i) => i.id === selected);

  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pool = useMemo(() => (catalog ?? []).filter((i) => i.slot === slot), [catalog, slot]);
  // Solo las familias que tienen algún ítem en este hueco, con su cantidad.
  const families = useMemo(() => {
    const defs = FAMILIES[slot];
    if (!defs) return [];
    const count = new Map<string, number>();
    for (const i of pool) count.set(familyOf(slot, i.id), (count.get(familyOf(slot, i.id)) ?? 0) + 1);
    return defs.filter((f) => count.get(f.key)).map((f) => ({ ...f, count: count.get(f.key)! }));
  }, [pool, slot]);

  const results = useMemo(() => {
    const n = norm(q.trim());
    return pool.filter(
      (i) => (family === 'all' || familyOf(slot, i.id) === family) && (!n || norm(i.name).includes(n) || norm(i.en).includes(n))
    );
  }, [pool, slot, q, family]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal ip-modal" role="dialog" aria-label={`Elegir ${label}`}>
        <div className="modal-head">
          <div className="ip-top">
            <div className="ip-current">
              {current ? (
                <img src={iconUrl(current, 64)} alt="" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
              ) : (
                <span className="ip-current-empty">＋</span>
              )}
              <div style={{ minWidth: 0 }}>
                <div className="muted small">{label}</div>
                <strong>{current ? current.name : 'Sin elegir'}</strong>
              </div>
            </div>
            <span className="spacer" />
            {selected && (
              <button className="btn-sm btn-ghost pg-cancel" onClick={() => onPick(null)}>Quitar</button>
            )}
            <button className="btn-sm btn-ghost" onClick={onClose} aria-label="Cerrar">✕</button>
          </div>
          <div className="ip-search">
            <span aria-hidden="true">🔎</span>
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && results.length === 1 && onPick(results[0].id)}
              placeholder="Busca en español o inglés: maza, incubus, bastón sagrado…"
            />
            {q && (
              <button className="btn-sm btn-ghost" onClick={() => setQ('')} aria-label="Borrar búsqueda">✕</button>
            )}
          </div>
          {families.length > 0 && (
            <div className="ip-chips" role="tablist" aria-label="Filtrar por tipo">
              <button role="tab" aria-selected={family === 'all'} className={`ip-chip${family === 'all' ? ' on' : ''}`} onClick={() => setFamily('all')}>
                Todas <span>{pool.length}</span>
              </button>
              {families.map((f) => (
                <button key={f.key} role="tab" aria-selected={family === f.key} className={`ip-chip${family === f.key ? ' on' : ''}`} onClick={() => setFamily(f.key)}>
                  {f.label} <span>{f.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="modal-body">
          {!catalog ? (
            <p className="muted">Cargando ítems…</p>
          ) : results.length === 0 ? (
            <div className="pt-empty">
              <div className="pg-empty-icon">🔍</div>
              <strong>Nada por aquí</strong>
              <span className="muted small">
                {q ? `No hay resultados para «${q}»` : 'No hay ítems de este tipo'}
                {family !== 'all' && ' en este filtro'}.
              </span>
              {family !== 'all' && (
                <button className="btn-sm" onClick={() => setFamily('all')}>Buscar en todas</button>
              )}
            </div>
          ) : (
            <>
              <div className="muted small ip-count">
                {results.length} {results.length === 1 ? 'ítem' : 'ítems'}
                {results.length === 1 && q && ' · pulsa Enter para elegirlo'}
              </div>
              <div className="item-grid">
                {results.map((i) => (
                  <button
                    key={i.id}
                    className={`item-btn${i.id === selected ? ' selected' : ''}`}
                    onClick={() => onPick(i.id)}
                    title={i.en}
                  >
                    <img src={iconUrl(i, 64)} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
                    <span className="item-btn-text">
                      <span className="item-btn-name">{i.name}</span>
                      <span className="muted item-btn-en">{i.en}{i.tier ? ` · T${i.tier}` : ''}</span>
                    </span>
                    {i.id === selected && <span className="item-btn-check" aria-label="Elegido">✓</span>}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
