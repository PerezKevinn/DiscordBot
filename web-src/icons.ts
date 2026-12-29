/**
 * Iconos de la web: objetos de Albion Online, con su id en el servicio oficial de imágenes. Van en una
 * tira, web/img/gear.webp, que genera `npm run web:art` en este mismo orden. El tier está elegido por el
 * color de su casilla en el juego: T4 azul, T5 rojo, T7 amarillo y T8 blanco, como la zona a la que acompañan.
 */
export const GEAR = {
  // «Y también se encarga de esto»
  bank: 'T8_BAG', link: 'T8_HEAD_PLATE_SET3', ranking: 'TREASURE_CEREMONIAL_RARITY3', rival: 'T8_MAIN_DAGGER',
  alert: 'T8_OFF_HORN_KEEPER', network: 'T8_CAPEITEM_FW_LYMHURST', compo: 'T4_SKILLBOOK_STANDARD', stats: 'T8_JOURNAL_WARRIOR_FULL',
  // Contenidos por zona
  group: 'T4_RANDOM_DUNGEON_TOKEN_1', blueChests: 'T4_BAG', gathering: 'T4_2H_TOOL_PICK',
  goldChests: 'T7_BAG', tracking: 'T7_2H_TOOL_TRACKING',
  factions: 'T5_CAPEITEM_FW_MARTLOCK', hellgate: 'T5_CAPEITEM_DEMON',
  gank: 'T8_2H_DUALSICKLE_UNDEAD', roads: 'T8_SHARD_AVALONIAN', avalon: 'T8_HEAD_PLATE_AVALON', zvz: 'T8_OFF_SHIELD',
  // Planes: la misma espada en el tier de cada uno
  sword3: 'T3_MAIN_SWORD', sword4: 'T4_MAIN_SWORD', sword6: 'T6_MAIN_SWORD', sword8: 'T8_MAIN_SWORD',
  // Regear de la demo: la build y, al final, la armadura y las botas que no cuadran (en demo.js, it-0 a it-7)
  weapon: 'T8_2H_DUALAXE_KEEPER', head: 'T8_HEAD_LEATHER_MORGANA', armor: 'T8_ARMOR_LEATHER_HELL', shoes: 'T8_SHOES_LEATHER_SET2',
  cape: 'T8_CAPEITEM_FW_THETFORD', mount: 'T8_MOUNT_ARMORED_HORSE', wrongArmor: 'T8_ARMOR_PLATE_SET3', wrongShoes: 'T8_SHOES_PLATE_SET1',
} as const;
export type Gear = keyof typeof GEAR;
const ORDER = Object.keys(GEAR) as Gear[];

/** Icono de adorno: el texto de al lado ya dice lo que es. */
export const icon = (name: Gear) => `<i class="gi gi-${ORDER.indexOf(name)}" aria-hidden="true"></i>`;

/** Arma de cada plaza del ping de la portada, por rol y en su orden: Stopper, Healer, Grial y DPS. Van en web/img/party/. */
export const PARTY = [['T8_2H_MACE', 'T8_MAIN_MACE'], ['T8_MAIN_HOLYSTAFF_AVALON'], ['T8_2H_QUARTERSTAFF_AVALON'], ['T8_2H_DUALAXE_KEEPER', 'T8_2H_CLAWPAIR', 'T8_2H_LONGBOW_UNDEAD']];
