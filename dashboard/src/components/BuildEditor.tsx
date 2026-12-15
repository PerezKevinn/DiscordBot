/** Editor de una build: los huecos de equipo de un rol o de un swap, con su encantamiento. */
import { useState } from 'react';
import { BUILD_SLOTS, iconUrl, maxEnchant, type BuildEnchant, type ItemSlot, type RoleBuild } from '../types';
import { ItemPicker, useCatalog } from './ItemPicker';
import { itemName, t } from '../i18n';

/**
 * Fila de 9 huecos (arma, mano secundaria, cabeza…) como en el inventario del juego. Debajo de cada
 * hueco con ítem se elige el encantamiento (.0 a .4; .3 en comida y pociones, nada en la montura).
 * Con `base` es un swap: solo se guardan los huecos que cambian y los demás muestran, en tenue, lo
 * que se hereda de la build principal.
 */
export function BuildEditor({ build, enchant = {}, onChange, base, baseEnchant = {} }: {
  build: RoleBuild;
  enchant?: BuildEnchant;
  onChange: (b: RoleBuild, e: BuildEnchant) => void;
  base?: RoleBuild;
  baseEnchant?: BuildEnchant;
}) {
  const catalog = useCatalog();
  const [picking, setPicking] = useState<ItemSlot | null>(null);
  const byId = (id?: string) => (id && catalog ? catalog.find((i) => i.id === id) : undefined);
  const isSwap = Boolean(base);
  // En un swap cuenta el arma del swap; si no la cambia, la de la build principal.
  const weapon = build.weapon ?? base?.weapon;
  const twoHanded = Boolean(weapon?.startsWith('2H_'));

  const pick = (slot: ItemSlot, id: string | null) => {
    const next = { ...build };
    const nextEnchant = { ...enchant };
    if (id) next[slot] = id;
    else {
      delete next[slot];
      delete nextEnchant[slot];
    }
    // Un arma a dos manos no lleva mano secundaria.
    if (slot === 'weapon' && id?.startsWith('2H_')) {
      delete next.offhand;
      delete nextEnchant.offhand;
    }
    onChange(next, nextEnchant);
    setPicking(null);
  };

  const setEnchant = (slot: ItemSlot, n: number) => {
    const next = { ...enchant };
    if (n > 0) next[slot] = n;
    else delete next[slot];
    onChange(build, next);
  };

  return (
    <>
      <div className="build">
        {BUILD_SLOTS.map(({ slot, label: rawLabel, short }) => {
          const label = t(rawLabel);
          const own = byId(build[slot]);
          const inherited = !own && isSwap ? byId(base?.[slot]) : undefined;
          const item = own ?? inherited;
          const level = own ? (enchant[slot] ?? 0) : inherited ? (baseEnchant[slot] ?? 0) : 0;
          const disabled = slot === 'offhand' && twoHanded;
          const name = item ? `${itemName(item)}${level > 0 ? ` .${level}` : ''}` : '';
          const caption = disabled ? t('Dos manos') : own ? name : inherited ? t('Igual') : isSwap ? t('Sin cambio') : '—';
          const max = maxEnchant(slot);
          return (
            <div key={slot}>
              <button
                type="button"
                className={`slot${disabled ? ' disabled' : ''}${inherited ? ' inherited' : ''}${isSwap && own ? ' swapped' : ''}`}
                disabled={disabled}
                onClick={() => setPicking(slot)}
                title={
                  disabled
                    ? t('Arma a dos manos')
                    : own
                      ? `${label}: ${name}${isSwap ? ` (${t('cambia en este swap')})` : ''}`
                      : inherited
                        ? t('{slot}: igual que la build principal ({item}). Clic para cambiarlo en este swap.', { slot: label, item: name })
                        : t('Elegir {slot}', { slot: label.toLowerCase() })
                }
              >
                {item ? <img src={iconUrl(item, 96, level)} alt={itemName(item)} /> : <span className="slot-label">{short ? t(short) : label}</span>}
                {item && !disabled && level > 0 && <span className={`slot-enchant-badge e${level}`}>.{level}</span>}
              </button>
              <div className="slot-caption">{caption}</div>
              {own && !disabled && max > 0 && (
                <select
                  className="slot-enchant"
                  value={level}
                  onChange={(e) => setEnchant(slot, Number(e.target.value))}
                  aria-label={t('Encantamiento de {slot}', { slot: label.toLowerCase() })}
                  title={t('Encantamiento: .0 sin encantar, .{max} el máximo', { max })}
                >
                  {Array.from({ length: max + 1 }, (_, n) => (
                    <option key={n} value={n}>.{n}</option>
                  ))}
                </select>
              )}
            </div>
          );
        })}
      </div>
      {picking && (
        <ItemPicker slot={picking} selected={build[picking]} onPick={(id) => pick(picking, id)} onClose={() => setPicking(null)} />
      )}
    </>
  );
}
