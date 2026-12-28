/**
 * Planes: Aprendiz (gratis), Adepto, Maestro y Anciano. Límites de cada uno, plan efectivo de un
 * servidor y precios de los paquetes. Para mover una función de un plan a otro basta con cambiar
 * PLAN_LIMITS. "Premium" se usa como nombre genérico de los planes de pago.
 */
import { ContentTypeConfig, GuildConfig, PaidTier, PlanTier } from '../types/ping';

/** Límites y funciones de un plan. */
export interface PlanLimits {
  /** Pings abiertos o en ruta a la vez por servidor. */
  maxActivePings: number;
  /**
   * Plantillas de contenido por servidor. Albion tiene unos 16 tipos de contenido de grupo (las 16
   * plantillas por defecto): Maestro los cubre todos y Anciano suma variantes. 25 es el máximo de un menú de Discord.
   */
  maxContentTypes: number;
  /** Nombre, siglas, lema, color y logo propios en el banner y los embeds. */
  customBranding: boolean;
  /** Quitar el pie "Creado con <bot>" de los pings. */
  hideBotFooter: boolean;
  /** Puestos que muestra el ranking de puntos. */
  pointsRankingSize: number;
  /** Temporadas del ranking con su historial, ajustes manuales e historial completo. */
  pointsPro: boolean;
  /** Paneles de tickets por servidor. */
  maxTicketPanels: number;
  /** Tipos de ticket por servidor. */
  maxTicketTypes: number;
  /** Gremios anteriores en la ficha de Albion. */
  albionGuildHistory: boolean;
  /** Transcripción de los tickets en HTML con formato (en gratis, texto plano). */
  htmlTranscripts: boolean;
  /** Reparto de loot: importar el log del loot logger, historial completo y exportación a CSV. */
  lootPro: boolean;
  /** Reglas de rol por gremio o alianza de Albion para los jugadores vinculados. */
  albionRoleRules: number;
  /** Horas entre dos revisiones automáticas de los roles de Albion. */
  albionSyncHours: number;
  /** Gremios de Albion que sigue el feed del killboard. */
  killfeedGuilds: number;
  /**
   * Killboard: canal aparte de muertes, IP mínima, filtros por vinculados,
   * destacados con mención, resúmenes de batalla y resumen semanal.
   */
  killfeedPro: boolean;
  /** Regear: historial completo, exportar a CSV y avisos por mensaje privado al jugador. */
  regearPro: boolean;
  /** Banco: historial completo, CSV, regear pagado en plata y recargo del loot a la tesorería. */
  bankPro: boolean;
  /** Panel de Callers: color, imagen y emojis propios (los textos y botones se editan en gratis). */
  callerPanelPro: boolean;
  /** Plantillas de alerta rápida por servidor. */
  maxAlertPresets: number;
  /** Canal propio por tipo de alerta, que manda sobre el canal general de alertas (este es gratis). */
  alertTypeChannels: boolean;
  /** Días de historial de loot, regear y banco cuando el plan no tiene la función Pro del módulo (null: todo). */
  historyDays: number | null;
}

/** Límites de cada plan. Lo básico es gratis; los planes de pago dan comodidad, escala e imagen. */
export const PLAN_LIMITS: Record<PlanTier, PlanLimits> = {
  // 🪵 Aprendiz: todo lo básico, sin pagar.
  free: {
    maxActivePings: 2,
    maxContentTypes: 3,
    customBranding: false,
    hideBotFooter: false,
    pointsRankingSize: 10,
    pointsPro: false,
    maxTicketPanels: 1,
    maxTicketTypes: 2,
    albionGuildHistory: false,
    htmlTranscripts: false,
    lootPro: false,
    albionRoleRules: 1,
    albionSyncHours: 24,
    killfeedGuilds: 1,
    killfeedPro: false,
    regearPro: false,
    bankPro: false,
    callerPanelPro: false,
    maxAlertPresets: 2,
    alertTypeChannels: false,
    historyDays: 7,
  },
  // ⚔️ Adepto: marca propia sin el pie del bot y algo más de espacio.
  adept: {
    maxActivePings: 5,
    maxContentTypes: 8,
    customBranding: true,
    hideBotFooter: true,
    pointsRankingSize: 15,
    pointsPro: false,
    maxTicketPanels: 2,
    maxTicketTypes: 5,
    albionGuildHistory: true,
    htmlTranscripts: true,
    lootPro: true,
    albionRoleRules: 2,
    albionSyncHours: 6,
    killfeedGuilds: 1,
    killfeedPro: false,
    regearPro: false,
    bankPro: false,
    callerPanelPro: true,
    maxAlertPresets: 5,
    alertTypeChannels: true,
    historyDays: 90,
  },
  // 🛡️ Maestro: el Premium de antes, con todas las herramientas.
  master: {
    maxActivePings: 15,
    maxContentTypes: 16,
    customBranding: true,
    hideBotFooter: true,
    pointsRankingSize: 25,
    pointsPro: true,
    maxTicketPanels: 5,
    maxTicketTypes: 10,
    albionGuildHistory: true,
    htmlTranscripts: true,
    lootPro: true,
    albionRoleRules: 5,
    albionSyncHours: 1,
    killfeedGuilds: 3,
    killfeedPro: true,
    regearPro: true,
    bankPro: true,
    callerPanelPro: true,
    maxAlertPresets: 15,
    alertTypeChannels: true,
    historyDays: null,
  },
  // 👑 Anciano: los límites más altos, para gremios grandes y alianzas.
  elder: {
    maxActivePings: 25,
    maxContentTypes: 25,
    customBranding: true,
    hideBotFooter: true,
    pointsRankingSize: 25,
    pointsPro: true,
    maxTicketPanels: 10,
    maxTicketTypes: 15,
    albionGuildHistory: true,
    htmlTranscripts: true,
    lootPro: true,
    albionRoleRules: 10,
    albionSyncHours: 1,
    killfeedGuilds: 6,
    killfeedPro: true,
    regearPro: true,
    bankPro: true,
    callerPanelPro: true,
    maxAlertPresets: 25,
    alertTypeChannels: true,
    historyDays: null,
  },
};

/** Planes de pago de menos a más. */
export const PAID_TIERS: PaidTier[] = ['adept', 'master', 'elder'];

/** Nombre y emoji de cada plan. */
export const TIER_INFO: Record<PlanTier, { name: string; emoji: string }> = {
  free: { name: 'Aprendiz', emoji: '🪵' },
  adept: { name: 'Adepto', emoji: '⚔️' },
  master: { name: 'Maestro', emoji: '🛡️' },
  elder: { name: 'Anciano', emoji: '👑' },
};

/** "🛡️ Maestro". */
export const tierLabel = (tier: PlanTier) => `${TIER_INFO[tier].emoji} ${TIER_INFO[tier].name}`;

/** Orden de los planes: free 0, adept 1, master 2, elder 3. */
export const tierRank = (tier: PlanTier) => (tier === 'free' ? 0 : PAID_TIERS.indexOf(tier) + 1);

/** Valida un plan de pago que llega de fuera (comandos, panel, códigos guardados). */
export const isPaidTier = (v: unknown): v is PaidTier => v === 'adept' || v === 'master' || v === 'elder';

/** Nombre público del bot. Se lee en cada llamada y no al cargar el módulo, por si el .env aún no se ha cargado. */
export function botBrandName(): string {
  return process.env.BOT_BRAND_NAME || 'MassUp';
}

/** Indica si el servidor tiene una suscripción de Discord vigente. */
export function hasActiveSubscription(config: GuildConfig, now = Date.now()): boolean {
  const s = config.subscription;
  return Boolean(s?.active && (!s.endsAt || s.endsAt > now));
}

/** Indica si el servidor tiene Premium por tiempo vigente (manual, código o pago). */
export function hasTimedPremium(config: GuildConfig, now = Date.now()): boolean {
  return config.plan === 'premium' && (!config.premiumUntil || config.premiumUntil > now);
}

/** Plan de pago del Premium por tiempo (Maestro si no se guardó, como el Premium de antes). */
export function timedTier(config: GuildConfig): PaidTier {
  return isPaidTier(config.premiumTier) ? config.premiumTier : 'master';
}

/** La suscripción de Discord da Maestro. */
const SUBSCRIPTION_TIER: PaidTier = 'master';

/** Plan efectivo del servidor: el más alto entre la suscripción y el Premium por tiempo. */
export function getEffectiveTier(config: GuildConfig, now = Date.now()): PlanTier {
  let tier: PlanTier = 'free';
  if (hasTimedPremium(config, now)) tier = timedTier(config);
  if (hasActiveSubscription(config, now) && tierRank(SUBSCRIPTION_TIER) > tierRank(tier)) tier = SUBSCRIPTION_TIER;
  return tier;
}

/** Indica si el servidor tiene algún plan de pago. */
export const isPaid = (config: GuildConfig, now = Date.now()) => getEffectiveTier(config, now) !== 'free';

/**
 * Cuándo deja de ser Premium, teniendo en cuenta todas las fuentes: el fin más lejano.
 * @returns null si no vence (de por vida o suscripción que se renueva); undefined si ya es gratis.
 */
export function premiumEndsAt(config: GuildConfig, now = Date.now()): number | null | undefined {
  const ends: Array<number | null> = [];
  if (hasActiveSubscription(config, now)) ends.push(config.subscription!.endsAt ?? null);
  if (hasTimedPremium(config, now)) ends.push(config.premiumUntil ?? null);
  if (ends.length === 0) return undefined;
  if (ends.includes(null)) return null;
  return Math.max(...(ends as number[]));
}

/** Enlace a la tienda de Discord para suscribirse a Premium, o null si no hay SKU configurado. */
export function premiumStoreUrl(): string | null {
  const sku = premiumSkuId();
  const app = process.env.CLIENT_ID;
  return sku && app ? `https://discord.com/application-directory/${app}/store/${sku}` : null;
}

/** Paquete de un plan de pago (Mercado Pago en COP o Polar en USD). */
export interface PremiumPackage {
  id: '1m' | '3m' | '12m';
  tier: PaidTier;
  label: string;
  days: number;
  /** Precio en pesos colombianos, sin decimales (Mercado Pago). */
  priceCop: number;
  /** Precio en dólares, con hasta dos decimales (Polar). */
  priceUsd: number;
}

/** Precios por defecto: 3 meses con ~15 % de descuento y 12 meses con ~25-30 %. */
const DEFAULT_PRICES: Record<PaidTier, Record<PremiumPackage['id'], { cop: number; usd: number }>> = {
  adept: { '1m': { cop: 9000, usd: 2.99 }, '3m': { cop: 23000, usd: 7.49 }, '12m': { cop: 79000, usd: 24.99 } },
  master: { '1m': { cop: 18000, usd: 5.99 }, '3m': { cop: 46000, usd: 14.99 }, '12m': { cop: 159000, usd: 49.99 } },
  elder: { '1m': { cop: 32000, usd: 9.99 }, '3m': { cop: 82000, usd: 24.99 }, '12m': { cop: 279000, usd: 84.99 } },
};

/** Prefijo de las variables de precio de cada plan en el .env (Maestro conserva el de antes). */
const PRICE_ENV_PREFIX: Record<PaidTier, string> = { adept: 'ADEPT_PRICE', master: 'PREMIUM_PRICE', elder: 'ELDER_PRICE' };

/**
 * Paquetes a la venta de un plan. Los precios se pueden cambiar en el .env (por ejemplo, para
 * Maestro: PREMIUM_PRICE_1M, _3M y _12M en pesos y PREMIUM_PRICE_USD_1M, _3M y _12M en dólares;
 * para Adepto y Anciano, lo mismo con ADEPT_PRICE y ELDER_PRICE).
 *  - En pesos: un valor no entero o menor de 1000 se ignora.
 *  - En dólares: un valor menor de 1 o con más de dos decimales se ignora.
 * Si un valor no es válido se usa el precio por defecto.
 */
export function premiumPackages(tier: PaidTier = 'master'): PremiumPackage[] {
  const cop = (env: string | undefined, fallback: number) => {
    const n = Number(env);
    return Number.isInteger(n) && n >= 1000 ? n : fallback;
  };
  const usd = (env: string | undefined, fallback: number) => {
    const n = Number(env);
    return env && /^\d+(\.\d{1,2})?$/.test(env.trim()) && n >= 1 ? n : fallback;
  };
  const e = process.env;
  const prefix = PRICE_ENV_PREFIX[tier];
  const defs = DEFAULT_PRICES[tier];
  const pkg = (id: PremiumPackage['id'], label: string, days: number, key: string): PremiumPackage => ({
    id,
    tier,
    label,
    days,
    priceCop: cop(e[`${prefix}_${key}`], defs[id].cop),
    priceUsd: usd(e[`${prefix}_USD_${key}`], defs[id].usd),
  });
  return [pkg('1m', '1 mes', 30, '1M'), pkg('3m', '3 meses', 90, '3M'), pkg('12m', '12 meses', 365, '12M')];
}

/**
 * Valor de un día de cada plan, en dólares del paquete de 1 mes. Sirve para convertir los días que
 * quedan al cambiar de plan: 10 días de Maestro valen 25 de Adepto.
 */
export function dayValue(tier: PaidTier): number {
  return premiumPackages(tier)[0].priceUsd / 30;
}

/** Convierte días (o ms) de un plan a otro según su valor. */
export function convertDuration(amount: number, from: PaidTier, to: PaidTier): number {
  return from === to ? amount : (amount * dayValue(from)) / dayValue(to);
}

/** SKU de la suscripción Premium de servidor (Developer Portal > Monetización), o null si no hay o no es válido. */
export function premiumSkuId(): string | null {
  const sku = process.env.PREMIUM_SKU_ID;
  return sku && /^\d{15,25}$/.test(sku) ? sku : null;
}

/**
 * Días de historial que ve el servidor en loot, regear o banco: todo (null) si su plan tiene la
 * función Pro del módulo; si no, los historyDays de su plan.
 */
export function historyDaysFor(config: GuildConfig, pro: 'lootPro' | 'regearPro' | 'bankPro'): number | null {
  const limits = getLimits(config);
  return limits[pro] ? null : limits.historyDays;
}

/** Límites del plan efectivo del servidor. */
export function getLimits(config: GuildConfig): PlanLimits {
  return PLAN_LIMITS[getEffectiveTier(config)];
}

/**
 * Contenidos que se pueden usar con el plan actual: los primeros de la lista. Si baja el plan, los
 * sobrantes se guardan bloqueados (ni se publican ni se editan) hasta subir de plan o borrar otros.
 */
export function usableContents(config: GuildConfig): ContentTypeConfig[] {
  return config.contentTypes.slice(0, getLimits(config).maxContentTypes);
}

/** Si un contenido existe pero queda fuera del límite del plan. */
export function isContentLocked(config: GuildConfig, id: string): boolean {
  return config.contentTypes.some((c) => c.id === id) && !usableContents(config).some((c) => c.id === id);
}

export const CONTENT_LOCKED = 'Este contenido está bloqueado por el límite de tu plan. Mejora el plan o borra otro para usarlo.';

/** Mensaje que se muestra al intentar usar una función Premium en plan gratis. */
/** Primer plan que tiene una función (los booleanos de PlanLimits). */
export function featureTier(key: { [K in keyof PlanLimits]: PlanLimits[K] extends boolean ? K : never }[keyof PlanLimits]): PaidTier {
  return PAID_TIERS.find((t) => PLAN_LIMITS[t][key]) ?? 'master';
}

/** "desde ⚔️ Adepto": para los mensajes de funciones de pago. */
export const fromTier = (key: Parameters<typeof featureTier>[0]) => `desde ${tierLabel(featureTier(key))}`;

export const PREMIUM_UPSELL = '💎 Esta función es de un plan de pago. Usa `/plan` para ver los planes.';

const FREE_MOTTO = 'ARMEN PARTY • ANÓTENSE EN SU ROL';
const FREE_MOTTO_PT = 'MONTEM A PARTY • ENTREM NA SUA FUNÇÃO';
const FREE_EMBED_HEX = 0xd4af37;

/**
 * Copia de la config para dibujar pings: en plan gratis se ignoran las siglas, el lema, el color y
 * el logo personalizados. El nombre del servidor se muestra en ambos planes. No modifica la config.
 */
export function brandForRender(config: GuildConfig): GuildConfig {
  if (getLimits(config).customBranding) return config;
  return {
    ...config,
    guildTag: '',
    motto: config.language === 'pt' ? FREE_MOTTO_PT : FREE_MOTTO,
    customLogo: false, // En gratis se usa el icono del servidor.
    colors: { ...config.colors, embedHex: FREE_EMBED_HEX },
  };
}
