/**
 * Plantillas de contenido que recibe cada servidor nuevo.
 *
 * Roles, armas y zonas van como los dice la comunidad hispana de Albion Online, no con el nombre
 * oficial del cliente: Tank, Healer, Support, DPS, Stopper, Scout; Íncubo (Maza íncubo), Perma
 * (Prisma de hielos perpetuos), Blight (Bastón de infortunio), Guantes (Brazales de batalla), Golem
 * (Bastón terrúnico), Segadora (Guadaña infernal); zona negra (Tierras Lejanas), HO (Escondite), OC
 * (sobrecarga). La referencia son las compos reales de gremios, no una traducción.
 *
 * «Equivalente T7 / T8» lo lee el regear para saber el tier exigido (requiredEquivalent).
 */
import { ContentTypeConfig } from '../types/ping';

/** Plantillas por defecto. No se modifican: para usarlas hay que copiarlas con cloneDefaultContentTypes. */
export const DEFAULT_CONTENT_TYPES: ContentTypeConfig[] = [
  {
    id: 'gankeo',
    name: 'Gankeo en zona negra',
    emoji: '🐺',
    subtitle: 'ZONA NEGRA • CAZA DE JUGADORES Y TRANSPORTES',
    accentColor: '#E63946',
    defaultGearTier: 'Equivalente T7 / T8',
    defaultMount: 'Huargo o Garrapresta + Venenos',
    defaultZone: 'Portal de la ciudad / HO',
    roles: [
      { id: 'catch', label: 'Stopper (Patas de oso / Doble filo / Garras)', emoji: '⛓️', maxSlots: 3, description: 'Desmontar y meter CC' },
      { id: 'purge', label: 'Purga (Casco demonio / Hábito mago)', emoji: '🔮', maxSlots: 2, description: 'Purgar los defensivos del target' },
      { id: 'dps_burst', label: 'DPS (Sangradora / Dagas / Susurrante)', emoji: '🗡️', maxSlots: 5, description: 'Borrar al desmontado' },
      { id: 'healer_gank', label: 'Healer (Sagrado / Naturaleza)', emoji: '🌿', maxSlots: 2, description: 'Curar si sale pelea' },
      { id: 'scout', label: 'Scout / Looter', emoji: '👁️', maxSlots: 2, description: 'Cantar entradas y recoger el loot' },
    ],
  },
  {
    id: 'gank_ava',
    name: 'Gankeo en Caminos de Avalon',
    emoji: '🌀',
    subtitle: 'CAZA EN LOS CAMINOS DE AVALON',
    accentColor: '#9D4EDD',
    defaultGearTier: 'Equivalente T7 / T8',
    defaultMount: 'Garrapresta o Huargo + Venenos',
    defaultZone: 'Brecilien / Portal de Caminos',
    roles: [
      { id: 'catch_ava', label: 'Stopper (Maza / Maza pesada / Patas de oso)', emoji: '⛓️', maxSlots: 2, description: 'Frenar y desmontar' },
      { id: 'healer_ava_gank', label: 'Healer (Sagrado / Santificador / Blight)', emoji: '✨', maxSlots: 1, description: 'Mantener viva la party' },
      { id: 'purge_ava', label: 'Support (Grial / Shadowcaller)', emoji: '🔮', maxSlots: 1, description: 'Purgar y bajar resistencias' },
      { id: 'dps_ava_gank', label: 'DPS (Patas de oso / Garras / Susurrante)', emoji: '🗡️', maxSlots: 3, description: 'Borrar al target' },
    ],
  },
  {
    id: 'grupal',
    name: 'Mazmorra grupal',
    emoji: '🗝️',
    subtitle: 'FAMA EN MAZMORRAS GRUPALES Y ESTÁTICAS',
    accentColor: '#2A9D8F',
    defaultGearTier: 'Equivalente T7 + swap PvP',
    defaultMount: 'Garrapresta o Caballo T6+',
    defaultZone: 'Brecilien / Ciudad real / Portal',
    roles: [
      { id: 'tank_pve', label: 'Tank (Íncubo / Maza)', emoji: '🛡️', maxSlots: 1, description: 'Armar los pulls' },
      { id: 'healer_pve', label: 'Healer (Sagrado / Naturaleza)', emoji: '💚', maxSlots: 1, description: 'Mantener viva la party' },
      { id: 'support_pve', label: 'Support (Shadowcaller / Druida)', emoji: '⚡', maxSlots: 1, description: 'Bajar resistencias y apoyar' },
      { id: 'dps_aoe', label: 'DPS AoE (Perma / Flamígero / Ballesta)', emoji: '💥', maxSlots: 5, description: 'Limpiar los pulls' },
    ],
  },
  {
    id: 'cofres',
    name: 'Cofres y mapas de mazmorra',
    emoji: '🏆',
    subtitle: 'COFRES AZULES Y DORADOS • FARMEAR Y DEFENDER',
    accentColor: '#F4A261',
    defaultGearTier: 'Equivalente T8 + OC',
    defaultMount: 'Garrapresta + Guiso T8',
    defaultZone: 'Brecilien / Zona negra',
    roles: [
      { id: 'tank_gold', label: 'Main Tank (Íncubo / Maza pesada)', emoji: '🛡️', maxSlots: 1, description: 'Armar los pulls y hacer engage si llegan' },
      { id: 'healer_gold', label: 'Healer (Sagrado / Santificador / Blight)', emoji: '💚', maxSlots: 2, description: 'Curar los pulls y la pelea' },
      { id: 'support_gold', label: 'Support (Shadowcaller / Tallada)', emoji: '🔮', maxSlots: 1, description: 'Bajar resistencias al boss y a los enemigos' },
      { id: 'dps_gold', label: 'DPS (Fuego / Hielo / Alabarda / Ballesta)', emoji: '🔥', maxSlots: 3, description: 'Limpiar el cofre rápido' },
    ],
  },
  {
    id: 'ava_dungeon',
    name: 'Mazmorra avaloniana',
    emoji: '🏛️',
    subtitle: 'FAMA, COFRES DORADOS Y BENEFICIO AVALONIANO',
    accentColor: '#00B4D8',
    defaultGearTier: 'T8.1 / T8.2 PvE',
    defaultMount: 'Montura rápida + Comida y pociones',
    defaultZone: 'Portal de zona negra / HO',
    roles: [
      { id: 'main_tank', label: 'Main Tank (Íncubo / Martillo)', emoji: '🛡️', maxSlots: 1, description: 'Armar los pulls y tanquear a los bosses' },
      { id: 'off_tank', label: 'Off-Tank (Martillo largo / Guardabosques)', emoji: '⚔️', maxSlots: 1, description: 'Cortar casteos y stunear' },
      { id: 'main_healer', label: 'Main Healer (Sagrado / Divino)', emoji: '✨', maxSlots: 1, description: 'Curar al Main Tank' },
      { id: 'party_healer', label: 'Party Healer (Blight / Druida / Caído)', emoji: '🍃', maxSlots: 2, description: 'Curar a la party' },
      { id: 'support_ava', label: 'Support (Arcano / Shadowcaller)', emoji: '🔮', maxSlots: 3, description: 'Bajar resistencias y dar escudos' },
      { id: 'dps_ava', label: 'DPS (Ballesta / Hielo / Fuego)', emoji: '🔥', maxSlots: 12, description: 'Limpiar pulls y bosses' },
    ],
  },
  {
    id: 'faccion',
    name: 'Guerra de facciones',
    emoji: '🚩',
    subtitle: 'BANDERAS, PUESTOS Y PELEAS DE FACCIÓN',
    accentColor: '#E9C46A',
    defaultGearTier: 'Equivalente T6 / T7 (equipo barato)',
    defaultMount: 'Caballo blindado / Montura de facción',
    defaultZone: 'Ciudad real',
    roles: [
      { id: 'fac_tank', label: 'Tank (Maza / Martillo)', emoji: '🛡️', maxSlots: 3, description: 'Frontline y engage' },
      { id: 'fac_healer', label: 'Healer (Sagrado / Naturaleza)', emoji: '💚', maxSlots: 3, description: 'Levantar al grupo' },
      { id: 'fac_support', label: 'Support (Arcano / Juramentados)', emoji: '🔮', maxSlots: 2, description: 'Defensivos y cleanse' },
      { id: 'fac_dps', label: 'DPS', emoji: '🗡️', maxSlots: 0, description: 'Cualquier arma de daño' },
    ],
  },
  {
    id: 'zvz',
    name: 'ZvZ / CTA',
    emoji: '⚔️',
    subtitle: 'LLAMADA A LAS ARMAS • PELEAS DE ZERG',
    accentColor: '#D4AF37',
    defaultGearTier: 'Equivalente T8 (build ZvZ) + OC',
    defaultMount: 'Caballo blindado / Garrapresta',
    defaultZone: 'HO / Ciudad real',
    roles: [
      { id: 'zvz_tank', label: 'Tank (Maza / Martillo / Golem)', emoji: '🛡️', maxSlots: 3, description: 'Frontline y engage' },
      { id: 'zvz_healer', label: 'Healer (Caído / Blight / Redención)', emoji: '💚', maxSlots: 4, description: 'Levantar a la zerg' },
      { id: 'zvz_support', label: 'Support (Locus / Enigmático / Juramentados)', emoji: '🔮', maxSlots: 3, description: 'Cleanse, escudos y defensivos' },
      { id: 'zvz_melee', label: 'DPS Mele (Romperreinos / Guantes / Segadora)', emoji: '🗡️', maxSlots: 5, description: 'Entrar al clap con el Caller' },
      { id: 'zvz_ranged', label: 'DPS Ranged (Perma / Canción de Alba)', emoji: '🔥', maxSlots: 5, description: 'Pegarle a la backline enemiga' },
    ],
  },
  {
    id: 'hellgate',
    name: 'Hellgate 5v5',
    emoji: '🔥',
    subtitle: 'HELLGATES',
    accentColor: '#FF5400',
    defaultGearTier: 'Equipo acordado (consultar al Caller)',
    defaultMount: 'Montura rápida',
    defaultZone: 'Zona negra',
    roles: [
      { id: 'hg_tank', label: 'Tank', emoji: '🛡️', maxSlots: 1, description: 'Engage y peel' },
      { id: 'hg_healer', label: 'Healer', emoji: '💚', maxSlots: 1, description: 'Mantener viva la party' },
      { id: 'hg_support', label: 'Support', emoji: '🔮', maxSlots: 1, description: 'Purgas y utilidad' },
      { id: 'hg_dps', label: 'DPS', emoji: '🗡️', maxSlots: 2, description: 'Daño' },
    ],
  },
  {
    id: 'rastreo',
    name: 'Rastreo',
    emoji: '🐾',
    subtitle: 'CAZA DE CRIATURAS POR RASTRO',
    accentColor: '#8AC926',
    defaultGearTier: 'Equivalente T7',
    defaultMount: 'Garrapresta',
    defaultZone: 'Zona negra',
    roles: [
      { id: 'tr_tracker', label: 'Rastreador (Kit de rastreo)', emoji: '🔍', maxSlots: 1, description: 'Sigue las huellas' },
      { id: 'tr_tank', label: 'Tank', emoji: '🛡️', maxSlots: 1, description: 'Tanquear a la criatura' },
      { id: 'tr_healer', label: 'Healer', emoji: '💚', maxSlots: 1, description: 'Curar' },
      { id: 'tr_dps', label: 'DPS', emoji: '🗡️', maxSlots: 3, description: 'Daño' },
    ],
  },
  {
    id: 'escolta',
    name: 'Recolección con escolta',
    emoji: '⛏️',
    subtitle: 'RECOLECCIÓN EN ZONA NEGRA',
    accentColor: '#6A994E',
    defaultGearTier: 'Equipo de recolección + escoltas T7',
    defaultMount: 'Buey de transporte / Mamut domado + Garrapresta',
    defaultZone: 'HO / Zona negra',
    roles: [
      { id: 'esc_gatherer', label: 'Recolector', emoji: '⛏️', maxSlots: 0, description: 'Recolectar recursos' },
      { id: 'esc_guard', label: 'Escolta', emoji: '🛡️', maxSlots: 0, description: 'Proteger a los recolectores' },
      { id: 'esc_scout', label: 'Scout', emoji: '👁️', maxSlots: 2, description: 'Cantar entradas' },
    ],
  },
  {
    id: 'small',
    name: 'Small scale / roaming',
    emoji: '🏹',
    subtitle: 'GRUPOS PEQUEÑOS • ROAMING EN ZONA NEGRA',
    accentColor: '#F72585',
    defaultGearTier: 'Equivalente T8',
    defaultMount: 'Garrapresta o Huargo',
    defaultZone: 'HO / Zona negra',
    roles: [
      { id: 'ss_tank', label: 'Tank (Maza / Martillo)', emoji: '🛡️', maxSlots: 2, description: 'Engage y aguantar la pelea' },
      { id: 'ss_healer', label: 'Healer (Sagrado / Blight)', emoji: '💚', maxSlots: 2, description: 'Mantener vivo al grupo' },
      { id: 'ss_support', label: 'Support (Shadowcaller / Arcano)', emoji: '🔮', maxSlots: 2, description: 'Purgas, escudos y resistencias' },
      { id: 'ss_dps', label: 'DPS (Sangradora / Ballesta / Hielo)', emoji: '🗡️', maxSlots: 6, description: 'Borrar targets' },
    ],
  },
  {
    id: 'cristal',
    name: 'Liga de Cristal',
    emoji: '💎',
    subtitle: 'ARENA DE CRISTAL • PARTIDAS POR EQUIPOS',
    accentColor: '#4CC9F0',
    defaultGearTier: 'Equipo acordado (consultar al Caller)',
    defaultMount: 'No hace falta',
    defaultZone: 'Ciudad real',
    roles: [
      { id: 'cr_tank', label: 'Tank', emoji: '🛡️', maxSlots: 1, description: 'Engage y peel' },
      { id: 'cr_healer', label: 'Healer', emoji: '💚', maxSlots: 1, description: 'Mantener vivo al equipo' },
      { id: 'cr_support', label: 'Support', emoji: '🔮', maxSlots: 1, description: 'Purgas y utilidad' },
      { id: 'cr_dps', label: 'DPS', emoji: '🗡️', maxSlots: 2, description: 'Daño' },
    ],
  },
  {
    id: 'profundidades',
    name: 'Profundidades',
    emoji: '🕳️',
    subtitle: 'PROFUNDIDADES • PvPvE EN GRUPO',
    accentColor: '#7B2CBF',
    defaultGearTier: 'Equivalente T7 / T8',
    defaultMount: 'Montura rápida',
    defaultZone: 'Zona negra',
    roles: [
      { id: 'dp_tank', label: 'Tank', emoji: '🛡️', maxSlots: 1, description: 'Tanquear mobs y jugadores' },
      { id: 'dp_healer', label: 'Healer', emoji: '💚', maxSlots: 1, description: 'Curar al grupo' },
      { id: 'dp_dps', label: 'DPS', emoji: '🗡️', maxSlots: 0, description: 'Daño' },
    ],
  },
  {
    id: 'jefes',
    name: 'World boss',
    emoji: '🐉',
    subtitle: 'WORLD BOSS • LOOT Y FAMA',
    accentColor: '#BC4749',
    defaultGearTier: 'T8 PvE',
    defaultMount: 'Montura rápida + Comida y pociones',
    defaultZone: 'Zona negra',
    roles: [
      { id: 'wb_tank', label: 'Main Tank (Íncubo / Martillo)', emoji: '🛡️', maxSlots: 1, description: 'Tanquear al boss' },
      { id: 'wb_healer', label: 'Healer (Sagrado / Divino)', emoji: '💚', maxSlots: 2, description: 'Curar al Main Tank y al grupo' },
      { id: 'wb_support', label: 'Support (Shadowcaller / Arcano)', emoji: '🔮', maxSlots: 2, description: 'Bajar resistencias y dar escudos' },
      { id: 'wb_dps', label: 'DPS (Ballesta / Hielo / Fuego)', emoji: '🔥', maxSlots: 0, description: 'Daño al boss' },
    ],
  },
  {
    id: 'nucleos',
    name: 'Núcleos y esferas de poder',
    emoji: '🔆',
    subtitle: 'LLEVAR NÚCLEOS Y ESFERAS • ESCOLTA Y DEFENSA',
    accentColor: '#FFC300',
    defaultGearTier: 'Equivalente T7 / T8',
    defaultMount: 'Garrapresta o Huargo',
    defaultZone: 'Zona negra / Caminos de Avalon',
    roles: [
      { id: 'pc_carrier', label: 'Portador', emoji: '🔆', maxSlots: 1, description: 'Llevar el núcleo o la esfera' },
      { id: 'pc_tank', label: 'Tank (Maza / Martillo)', emoji: '🛡️', maxSlots: 2, description: 'Frenar a los que persiguen' },
      { id: 'pc_healer', label: 'Healer', emoji: '💚', maxSlots: 2, description: 'Mantener vivo al portador' },
      { id: 'pc_dps', label: 'DPS', emoji: '🗡️', maxSlots: 0, description: 'Defender al portador' },
    ],
  },
  {
    id: 'transporte',
    name: 'Transporte de carga',
    emoji: '🐂',
    subtitle: 'TRANSPORTE DE RECURSOS CON ESCOLTA',
    accentColor: '#A68A64',
    defaultGearTier: 'Escoltas T7',
    defaultMount: 'Buey de transporte / Mamut domado + Garrapresta',
    defaultZone: 'HO / Ciudad real',
    roles: [
      { id: 'tp_hauler', label: 'Transportista', emoji: '🐂', maxSlots: 0, description: 'Llevar la carga' },
      { id: 'tp_guard', label: 'Escolta', emoji: '🛡️', maxSlots: 0, description: 'Proteger la carga' },
      { id: 'tp_scout', label: 'Scout', emoji: '👁️', maxSlots: 2, description: 'Ir por delante y cantar' },
    ],
  },
];

/** Copia profunda de las plantillas por defecto, para que un servidor no modifique las de otro. */
export function cloneDefaultContentTypes(): ContentTypeConfig[] {
  return JSON.parse(JSON.stringify(DEFAULT_CONTENT_TYPES));
}

/** Prioridad de las plantillas cuando el plan no deja tenerlas todas: primero las que más usa un gremio. */
export const STARTER_PRIORITY = [
  'zvz', 'gankeo', 'grupal', // Aprendiz
  'ava_dungeon', 'hellgate', 'gank_ava', 'small', 'cofres', // Adepto
  'faccion', 'cristal', 'profundidades', 'jefes', 'rastreo', 'nucleos', 'escolta', 'transporte', // Maestro: todos
];

/**
 * Plantillas con las que arranca un servidor (o vuelve al restablecer): las max más usadas según
 * STARTER_PRIORITY, en el orden de la lista por defecto. Las demás se pueden crear a mano.
 */
export function starterContentTypes(max: number): ContentTypeConfig[] {
  const all = cloneDefaultContentTypes();
  if (all.length <= max) return all;
  const rank = (id: string) => {
    const i = STARTER_PRIORITY.indexOf(id);
    return i < 0 ? STARTER_PRIORITY.length : i;
  };
  const keep = new Set([...all].sort((a, b) => rank(a.id) - rank(b.id)).slice(0, Math.max(1, max)).map((c) => c.id));
  return all.filter((c) => keep.has(c.id));
}
