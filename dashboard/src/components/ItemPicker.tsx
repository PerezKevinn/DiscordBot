/** Buscador de ítems del catálogo para un hueco de la build. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { BUILD_SLOTS, iconUrl, type CatalogItem, type ItemSlot } from '../types';
import { getLang, itemName, t } from '../i18n';
import { Icon } from './Icon';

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
// (p. ej. CROSSBOW antes que BOW, ICEGAUNTLETS antes que KNUCKLES/GAUNTLETS). Las armas se agrupan
// por su escuela del juego (Forja del guerrero, Cabaña del cazador, Torre del mago), para que el
// filtro sea de dos pasos cortos en lugar de una lista de 18 categorías.
type Family = { key: string; label: string; re: RegExp; group?: string };
type Group = { key: string; label: string };
const WEAPON_GROUPS: Group[] = [
  { key: 'warrior', label: 'Guerrero' },
  { key: 'hunter', label: 'Cazador' },
  { key: 'mage', label: 'Mago' },
  { key: 'tool', label: 'Herramientas' },
];
const WEAPON_FAMILIES: Family[] = [
  { key: 'tool', label: 'Herramientas', re: /_TOOL_/, group: 'tool' },
  { key: 'shape', label: 'Cambiaformas', re: /SHAPESHIFTER/, group: 'hunter' },
  { key: 'frost', label: 'Escarcha', re: /FROSTSTAFF|GLACIALSTAFF|ICEGAUNTLETS|ICECRYSTAL/, group: 'mage' },
  { key: 'fire', label: 'Fuego', re: /FIRESTAFF|INFERNOSTAFF|FIRE_RINGPAIR/, group: 'mage' },
  { key: 'arcane', label: 'Arcano', re: /ARCANESTAFF|ENIGMATICSTAFF|ARCANE_RINGPAIR/, group: 'mage' },
  { key: 'holy', label: 'Sagrado', re: /HOLYSTAFF|DIVINESTAFF/, group: 'mage' },
  { key: 'nature', label: 'Naturaleza', re: /NATURESTAFF|WILDSTAFF/, group: 'hunter' },
  { key: 'cursed', label: 'Maldito', re: /CURSEDSTAFF|DEMONICSTAFF|SKULLORB|ENIGMATICORB/, group: 'mage' },
  { key: 'qstaff', label: 'Bastón de combate', re: /QUARTERSTAFF|IRONCLADEDSTAFF|DOUBLEBLADEDSTAFF|COMBATSTAFF|ROCKSTAFF|TWINSCYTHE/, group: 'hunter' },
  { key: 'xbow', label: 'Ballestas', re: /CROSSBOW/, group: 'warrior' },
  { key: 'bow', label: 'Arcos', re: /BOW/, group: 'hunter' },
  { key: 'gloves', label: 'Guanteletes', re: /KNUCKLES|GAUNTLETS/, group: 'warrior' },
  { key: 'spear', label: 'Lanzas', re: /SPEAR|GLAIVE|TRIDENT|HARPOON|LANCE/, group: 'hunter' },
  { key: 'dagger', label: 'Dagas', re: /DAGGER|CLAWPAIR|RAPIER|DUALSICKLE|KATAR/, group: 'hunter' },
  { key: 'hammer', label: 'Martillos', re: /HAMMER|RAM_/, group: 'warrior' },
  { key: 'mace', label: 'Mazas', re: /MACE|FLAIL/, group: 'warrior' },
  { key: 'axe', label: 'Hachas', re: /AXE|HALBERD|SCYTHE/, group: 'warrior' },
  { key: 'sword', label: 'Espadas', re: /SWORD|CLAYMORE|CLEAVER|SCIMITAR/, group: 'warrior' },
];
const ARMOR_FAMILIES: Family[] = [
  { key: 'cloth', label: 'Tela', re: /_CLOTH/ },
  { key: 'leather', label: 'Cuero', re: /_LEATHER/ },
  { key: 'plate', label: 'Placas', re: /_PLATE/ },
  { key: 'gatherer', label: 'Recolección', re: /_GATHERER/ },
];
const FAMILIES: Partial<Record<ItemSlot, Family[]>> = { weapon: WEAPON_FAMILIES, head: ARMOR_FAMILIES, armor: ARMOR_FAMILIES, shoes: ARMOR_FAMILIES };
const GROUPS: Partial<Record<ItemSlot, Group[]>> = { weapon: WEAPON_GROUPS };

const familyDef = (slot: ItemSlot, id: string) => FAMILIES[slot]?.find((f) => f.re.test(id));
const familyOf = (slot: ItemSlot, id: string) => familyDef(slot, id)?.key ?? 'other';
const groupOf = (slot: ItemSlot, id: string) => familyDef(slot, id)?.group ?? 'other';

/** Diálogo para elegir un ítem de un hueco; onPick(null) vacía el hueco. Se cierra con Escape. */
export function ItemPicker({ slot, selected, onPick, onClose }: {
  slot: ItemSlot;
  selected?: string;
  onPick: (id: string | null) => void;
  onClose: () => void;
}) {
  const catalog = useCatalog();
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<string>('all');
  const [family, setFamily] = useState<string>('all');
  const input = useRef<HTMLInputElement>(null);
  const label = t(BUILD_SLOTS.find((s) => s.slot === slot)?.label ?? slot);
  const current = catalog?.find((i) => i.id === selected);

  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pool = useMemo(() => (catalog ?? []).filter((i) => i.slot === slot), [catalog, slot]);
  // Primera fila: las escuelas de armas o, en los huecos sin escuelas, las familias. Segunda fila
  // (solo armas): las familias de la escuela elegida. Solo se muestran las que tienen ítems.
  const groups = GROUPS[slot];
  const counts = useMemo(() => {
    const fam = new Map<string, number>();
    const grp = new Map<string, number>();
    for (const i of pool) {
      fam.set(familyOf(slot, i.id), (fam.get(familyOf(slot, i.id)) ?? 0) + 1);
      grp.set(groupOf(slot, i.id), (grp.get(groupOf(slot, i.id)) ?? 0) + 1);
    }
    return { fam, grp };
  }, [pool, slot]);
  const topChips = useMemo(
    () => (groups ?? FAMILIES[slot] ?? []).filter((c) => (groups ? counts.grp : counts.fam).get(c.key)).map((c) => ({ key: c.key, label: c.label, count: (groups ? counts.grp : counts.fam).get(c.key)! })),
    [groups, slot, counts]
  );
  const subChips = useMemo(() => {
    if (!groups || group === 'all') return [];
    const fams = (FAMILIES[slot] ?? []).filter((f) => f.group === group && counts.fam.get(f.key));
    return fams.length > 1 ? fams.map((f) => ({ key: f.key, label: f.label, count: counts.fam.get(f.key)! })) : [];
  }, [groups, group, slot, counts]);
  const top = groups ? group : family;
  const pickTop = (key: string) => {
    if (groups) setGroup(key);
    setFamily(groups ? 'all' : key);
  };
  const filtered = top !== 'all' || family !== 'all';
  const clearFilter = () => {
    setGroup('all');
    setFamily('all');
  };

  const results = useMemo(() => {
    const n = norm(q.trim());
    return pool.filter(
      (i) =>
        (!groups || group === 'all' || groupOf(slot, i.id) === group) &&
        (family === 'all' || familyOf(slot, i.id) === family) &&
        (!n || norm(i.name).includes(n) || norm(i.en).includes(n))
    );
  }, [pool, slot, q, groups, group, family]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal ip-modal" role="dialog" aria-label={t('Elegir {slot}', { slot: label })}>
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
                <strong>{current ? itemName(current) : t('Sin elegir')}</strong>
              </div>
            </div>
            <span className="spacer" />
            {selected && (
              <button className="btn-sm btn-ghost pg-cancel" onClick={() => onPick(null)}>{t('Quitar')}</button>
            )}
            <button className="btn-sm btn-ghost" onClick={onClose} aria-label={t('Cerrar')}><Icon name="close" size={14} /></button>
          </div>
          <div className="ip-search">
            <Icon name="search" />
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && results.length === 1 && onPick(results[0].id)}
              placeholder={t('Busca en español o inglés: maza, íncubo, bastón sagrado…')}
            />
            {q && (
              <button className="btn-sm btn-ghost" onClick={() => setQ('')} aria-label={t('Borrar búsqueda')}><Icon name="close" size={14} /></button>
            )}
          </div>
          {topChips.length > 0 && (
            <div className="ip-chips" role="tablist" aria-label={t('Filtrar por tipo')}>
              <button role="tab" aria-selected={top === 'all'} className={`ip-chip${top === 'all' ? ' on' : ''}`} onClick={() => pickTop('all')}>
                {t('Todas')} <span>{pool.length}</span>
              </button>
              {topChips.map((c) => (
                <button key={c.key} role="tab" aria-selected={top === c.key} className={`ip-chip${top === c.key ? ' on' : ''}`} onClick={() => pickTop(c.key)}>
                  {t(c.label)} <span>{c.count}</span>
                </button>
              ))}
            </div>
          )}
          {subChips.length > 0 && (
            <div className="ip-chips ip-subchips" role="tablist" aria-label={t('Filtrar por arma')}>
              <button role="tab" aria-selected={family === 'all'} className={`ip-chip${family === 'all' ? ' on' : ''}`} onClick={() => setFamily('all')}>
                {t('Todas')}
              </button>
              {subChips.map((f) => (
                <button key={f.key} role="tab" aria-selected={family === f.key} className={`ip-chip${family === f.key ? ' on' : ''}`} onClick={() => setFamily(f.key)}>
                  {t(f.label)} <span>{f.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="modal-body">
          {!catalog ? (
            <p className="muted">{t('Cargando ítems…')}</p>
          ) : results.length === 0 ? (
            <div className="pt-empty">
              <div className="pg-empty-icon"><Icon name="search" size={28} /></div>
              <strong>{t('Nada por aquí')}</strong>
              <span className="muted small">
                {q
                  ? filtered ? t('No hay resultados para «{q}» en este filtro.', { q }) : t('No hay resultados para «{q}».', { q })
                  : filtered ? t('No hay ítems de este tipo en este filtro.') : t('No hay ítems de este tipo.')}
              </span>
              {filtered && (
                <button className="btn-sm" onClick={clearFilter}>{t('Buscar en todas')}</button>
              )}
            </div>
          ) : (
            <>
              <div className="muted small ip-count">
                {results.length === 1 ? t('1 ítem') : t('{n} ítems', { n: results.length })}
                {results.length === 1 && q && t(' · pulsa Enter para elegirlo')}
              </div>
              <div className="item-grid">
                {results.map((i) => (
                  <button
                    key={i.id}
                    className={`item-btn${i.id === selected ? ' selected' : ''}`}
                    onClick={() => onPick(i.id)}
                    title={getLang() === 'es' ? i.en : i.name}
                  >
                    <img src={iconUrl(i, 64)} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
                    <span className="item-btn-text">
                      <span className="item-btn-name">{itemName(i)}</span>
                      <span className="muted item-btn-en">{getLang() === 'es' ? i.en : i.name}{i.tier ? ` · T${i.tier}` : ''}</span>
                    </span>
                    {i.id === selected && <span className="item-btn-check" aria-label={t('Elegido')}><Icon name="check" size={12} /></span>}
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
