/**
 * Iconos de la web, todos de Albion Online. Van en una tira, web/img/gear.webp, que genera `npm run web:art`
 * en este mismo orden. Hay de dos clases:
 *   - Con «/»: iconos de la interfaz del juego (mapa, diario, gremio…). Se dibujan como medallones redondos.
 *   - Sin «/»: objetos, con su id en el servicio público de imágenes.
 * Cada uno tiene que decir lo mismo que el texto que acompaña: mejor el icono que usa el juego para eso.
 */
export const GEAR = {
  // «Y también se encarga de esto»
  bank: 'icons/icon_module_silver', link: 'human-avatars/HUMAN_MALE_AVATAR_01', ranking: 'ui/RANKINGS', rival: 'icons/icon_module_preview',
  alert: 'props/p_exclamation_mark', network: 'journal/JOURNAL_ICON_GUILD', compo: 'ui/INFO_ICON_PARTYFINDER', stats: 'journal/JOURNAL_ICON_SUMMARY',
  // Contenidos por zona
  group: 'journal/JOURNAL_ICON_PVE', blueChests: 'objects/REWARDS_CHEST', gathering: 'journal/JOURNAL_ICON_GATHERING',
  goldChests: 'objects/RD_CHEST_BOSS', tracking: 'mobs/TRACKING_UNKNOWN_TARGET',
  factions: 'ui/INFO_ICON_FACTIONINFO', hellgate: 'item-types/TYPE_HELLGATE_ENTRANCE',
  gank: 'icons/icon_module_kill', roads: 'sa/SA_COLLECTION_ROADS_01_UNLOCKED', avalon: 'mobs/AVALONKNIGHT1', zvz: 'journal/JOURNAL_ICON_PVP',
  // Planes: la misma espada en el tier de cada uno
  sword3: 'T3_MAIN_SWORD', sword4: 'T4_MAIN_SWORD', sword6: 'T6_MAIN_SWORD', sword8: 'T8_MAIN_SWORD',
  // Regear de la demo: la build y, al final, la armadura y las botas que no cuadran (en demo.js, it-0 a it-7)
  weapon: 'T8_2H_DUALAXE_KEEPER', head: 'T8_HEAD_LEATHER_MORGANA', armor: 'T8_ARMOR_LEATHER_HELL', shoes: 'T8_SHOES_LEATHER_SET2',
  cape: 'T8_CAPEITEM_FW_THETFORD', mount: 'T8_MOUNT_ARMORED_HORSE', wrongArmor: 'T8_ARMOR_PLATE_SET3', wrongShoes: 'T8_SHOES_PLATE_SET1',
} as const;
export type Gear = keyof typeof GEAR;
const ORDER = Object.keys(GEAR) as Gear[];

/** Icono de adorno: el texto de al lado ya dice lo que es. */
export const icon = (name: Gear) => `<i class="gi gi-${ORDER.indexOf(name)}${GEAR[name].includes('/') ? ' medal' : ''}" aria-hidden="true"></i>`;

/** Arma de cada plaza del ping de la portada, por rol y en su orden: Stopper, Healer, Grial y DPS. Van en web/img/party/. */
export const PARTY = [['T8_2H_MACE', 'T8_MAIN_MACE'], ['T8_MAIN_HOLYSTAFF_AVALON'], ['T8_2H_QUARTERSTAFF_AVALON'], ['T8_2H_DUALAXE_KEEPER', 'T8_2H_CLAWPAIR', 'T8_2H_LONGBOW_UNDEAD']];
