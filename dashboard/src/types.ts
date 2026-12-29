/**
 * Tipos de las respuestas de la API del panel y utilidades de formato compartidas.
 * Reflejan lo que serializa src/panel/server.ts, no los tipos internos del bot: si cambia una
 * respuesta allí, hay que actualizarla aquí a mano.
 */
import { locale, t } from './i18n';

/** Hueco de equipo de una build. */
export type ItemSlot = 'weapon' | 'offhand' | 'head' | 'armor' | 'shoes' | 'cape' | 'mount' | 'food' | 'potion';

/** Ítem del catálogo (GET /api/items). */
export interface CatalogItem {
  id: string;
  slot: ItemSlot;
  name: string;
  en: string;
  icon: string;
  tier?: number;
}

/** Build de un rol: id de ítem por hueco. */
export type RoleBuild = Partial<Record<ItemSlot, string>>;

/** Encantamiento por hueco (.1 a .4); un hueco sin valor es .0. */
export type BuildEnchant = Partial<Record<ItemSlot, number>>;

/** Encantamiento máximo de un hueco; igual que maxEnchant en src/data/items.ts. */
export function maxEnchant(slot: ItemSlot): number {
  if (slot === 'mount') return 0;
  return slot === 'food' || slot === 'potion' ? 3 : 4;
}

/** Cambio de equipo para un momento concreto (p. ej. "Boss"): solo los huecos que cambian. */
export interface BuildSwap {
  label: string;
  build: RoleBuild;
  /** Encantamiento de los huecos que cambian. */
  enchant?: BuildEnchant;
}

/** Máximo de swaps por rol; tiene que coincidir con el del bot (src/types/ping.ts). */
export const MAX_SWAPS_PER_ROLE = 3;

/** Rol tal como lo edita el panel: el bot guarda nombre y armas juntos en una sola etiqueta. */
export interface Role {
  /** Sin valor en los roles nuevos; el servidor les asigna uno al guardar. */
  id?: string;
  name: string;
  /** Armas sugeridas, en texto libre. */
  weapons: string;
  emoji: string;
  maxSlots: number;
  description: string;
  build: RoleBuild;
  /** Encantamiento de los huecos de la build. Sin valor en las builds de antes. */
  enchant?: BuildEnchant;
  swaps: BuildSwap[];
}

/** Plantilla de contenido. */
export interface Content {
  id: string;
  /** Fuera del límite del plan: se conserva y se puede borrar, pero no usar ni editar. */
  locked?: boolean;
  name: string;
  emoji: string;
  subtitle: string;
  accentColor: string;
  defaultGearTier: string;
  defaultMount: string;
  defaultZone: string;
  roles: Role[];
  /** Tamaño fijo de la party; sin valor, la suma de los cupos de los roles. */
  partySize?: number | null;
  createVoice?: boolean;
  /** Límite de la voz temporal: 'party' = tamaño de la party, un número = ese límite, sin valor = sin límite. */
  voiceLimit?: 'party' | number | null;
  createThread?: boolean;
  /** Canal donde se publican sus pings; sin valor, el canal de pings por defecto (o donde se use /ping). */
  channelId?: string | null;
  /** A quién mencionan sus pings: id de rol, 'everyone' o 'here'; sin valor, el aviso por defecto del servidor. */
  pingRoleId?: string | null;
}

/** Compo compartida con código (GET /api/shared-compos/:code): el contenido viene sin ids. */
export interface SharedCompo {
  code: string;
  fromGuild: string;
  imports: number;
  content: Omit<Content, 'id' | 'roles'> & { roles: Array<Omit<Role, 'id'>> };
}

/** Aspecto del panel de Callers. color, imageUrl y los emojis solo se aplican con Premium. */
export interface CallerPanel {
  title: string;
  description: string;
  showContents: boolean;
  createLabel: string;
  alertLabel: string;
  showAlertButton: boolean;
  showPanelLink: boolean;
  color: string | null;
  imageUrl: string | null;
  createEmoji: string | null;
  alertEmoji: string | null;
  posted: Array<{ messageId: string; channelId: string; url: string }>;
}

/** Ajustes de las alertas rápidas. */
export interface AlertSettings {
  enabled: boolean;
  mention: 'everyone' | 'here' | 'role' | 'none';
  roleId: string | null;
  allowOverride: boolean;
  launcherRoleId: string | null;
  cooldownSeconds: number;
  maxPerHour: number;
  serverCooldownSeconds: number;
  presets: AlertPreset[];
  presetButtons: boolean;
  allowCustom: boolean;
  /** Canal general de las alertas; null = donde se lanzan. */
  channelId: string | null;
  /** Canales configurados donde el bot no puede publicar (solo lectura: no se envía al guardar). */
  channelIssues?: AlertChannelIssue[];
}

/** Problema de un canal de alertas: presetId null es el canal general. */
export interface AlertChannelIssue {
  presetId: string | null;
  channelId: string;
  problem: 'missing' | 'type' | 'view' | 'send' | 'embed' | 'mention';
}

/** Alerta guardada: un clic y sale. */
export interface AlertPreset {
  id: string | null;
  label: string;
  emoji: string | null;
  message: string;
  mention: AlertSettings['mention'];
  roleId: string | null;
  /** Canal propio de este tipo de alerta (plan de pago); null = el canal general. */
  channelId?: string | null;
}

/** Usuario con sesión y los servidores que puede gestionar (GET /api/me). */
export interface Me {
  user: { id: string; name: string; avatar: string | null; isOwner: boolean };
  guilds: Array<{ id: string; name: string; icon: string | null; botPresent: boolean; inviteUrl: string }>;
  /** Invitación al servidor de soporte. */
  supportUrl: string;
}

/** Planes de menos a más: Aprendiz (gratis), Adepto, Maestro y Anciano. Coinciden con src/utils/plans.ts. */
export type PlanTier = 'free' | 'adept' | 'master' | 'elder';
export type PaidTier = Exclude<PlanTier, 'free'>;
export const PAID_TIERS: PaidTier[] = ['adept', 'master', 'elder'];
export const TIER_INFO: Record<PlanTier, { name: string }> = {
  free: { name: 'Aprendiz' },
  adept: { name: 'Adepto' },
  master: { name: 'Maestro' },
  elder: { name: 'Anciano' },
};
export const tierLabel = (tier: PlanTier) => t(TIER_INFO[tier].name);
export const tierRank = (tier: PlanTier) => (tier === 'free' ? 0 : PAID_TIERS.indexOf(tier) + 1);

/** Primer plan con cada función de pago. Tiene que coincidir con PLAN_LIMITS de src/utils/plans.ts. */
export const FEATURE_TIER = {
  customBranding: 'adept',
  hideBotFooter: 'adept',
  htmlTranscripts: 'adept',
  albionGuildHistory: 'adept',
  lootPro: 'adept',
  callerPanelPro: 'adept',
  alertTypeChannels: 'adept',
  pointsPro: 'master',
  killfeedPro: 'master',
  regearPro: 'master',
  bankPro: 'master',
} as const satisfies Record<string, PaidTier>;

/** Nombre del primer plan con una función: «Maestro». */
export const featureTier = (f: keyof typeof FEATURE_TIER) => tierLabel(FEATURE_TIER[f]);

/** Plan siguiente al actual en el que se cumple una condición sobre sus límites (para «Con Adepto, hasta 6»). */
export function upgradeWith(plan: GuildData['plan'], ok: (l: GuildData['plan']['limits']) => boolean): PaidTier | null {
  return PAID_TIERS.find((t) => tierRank(t) > tierRank(plan.tier) && ok(plan.allLimits[t])) ?? null;
}

/** Paquetes de un plan de pago y, si el servidor tiene otro plan por tiempo, en cuántos días se convierten los que le quedan. */
export interface TierOffer {
  tier: PaidTier;
  packages: PremiumPackage[];
  change: { from: PaidTier; remainingDays: number; convertedDays: number } | null;
}

/** Todo lo que el panel necesita de un servidor (GET /api/guilds/:id y casi todas las escrituras). */
export interface GuildData {
  guild: { id: string; name: string; icon: string | null };
  plan: {
    tier: PlanTier;
    /** Plan del tiempo comprado o canjeado (sin contar la suscripción de Discord, que es Maestro). */
    timedTier: PaidTier | null;
    /** Límites de cada plan, para decir qué plan amplía uno. */
    allLimits: Record<PlanTier, GuildData['plan']['limits']>;
    limits: {
      maxActivePings: number;
      maxContentTypes: number;
      customBranding: boolean;
      hideBotFooter: boolean;
      maxTicketPanels: number;
      maxTicketTypes: number;
      albionGuildHistory: boolean;
      htmlTranscripts: boolean;
      lootPro: boolean;
      albionRoleRules: number;
      albionSyncHours: number;
      killfeedGuilds: number;
      killfeedPro: boolean;
      regearPro: boolean;
      bankPro: boolean;
      callerPanelPro: boolean;
      maxAlertPresets: number;
      alertTypeChannels: boolean;
    };
    premiumUntil: number | null;
    /** Fin del Premium. null si no vence o si es gratis; se distingue con tier. */
    endsAt: number | null;
    timed: { source: 'manual' | 'code' | 'payment' | 'trial'; until: number | null } | null;
    subscription: { endsAt: number | null } | null;
    storeUrl: string | null;
    /** Prueba de Premium por unirse al servidor de soporte; available es false si el servidor ya la usó o tuvo Premium. */
    trial: { available: boolean; days: number; supportUrl: string };
    /** Pasarelas activas (Mercado Pago en COP, Polar en USD) y paquetes; null si no se vende Premium. */
    payments: { test: boolean; methods: PaymentMethod[]; tiers: TierOffer[] } | null;
    history: Array<{ at: number; type: MembershipEventType; days?: number | null; until?: number | null; code?: string; tier?: PaidTier }>;
  };
  settings: {
    callerRoleId: string | null;
    defaultPingRoleId: string | null;
    pingTargetChannelId: string | null;
    voiceCategoryId: string | null;
    /** Aviso de cada contenido: id de rol, 'everyone' o 'here'. */
    pingRoles: Record<string, string>;
    /** Alertas rápidas (/alerta y botón 🚨 de /panel-ping). */
    alerts: AlertSettings;
  };
  branding: { guildName: string; guildTag: string; motto: string; color: string; customLogo: boolean };
  contents: Content[];
  /** Panel fijo de Callers (/panel-ping): aspecto y mensajes publicados. */
  callerPanel: CallerPanel;
  discord: {
    roles: Array<{ id: string; name: string; color: string; mentionable: boolean }>;
    /** pingMissing: permisos que le faltan al bot para publicar pings en el canal (vacío si puede). */
    channels: Array<{ id: string; name: string; botCanSend: boolean; pingMissing: string[] }>;
    categories: Array<{ id: string; name: string }>;
  };
  pings: Array<{
    id: string;
    title: string;
    contentName: string;
    status: 'OPEN' | 'IN_PROGRESS';
    callerName: string;
    startTimeUnix: number;
    channelId: string;
    url: string;
    joined: number;
    max: number;
    contentEmoji: string;
    zone: string;
    gearTier: string;
    mount: string;
    callerAvatar: string | null;
    threadUrl: string | null;
    hasVoice: boolean;
    /** Roles con su cupo (0 = sin límite) y los jugadores anotados. */
    roles: Array<{ id: string; emoji: string; label: string; max: number; players: string[] }>;
    bench: string[];
    absent: number;
  }>;
  tickets: TicketsData;
}

/** Pregunta del formulario de un ticket. */
export interface TicketQuestion {
  id: string;
  label: string;
  placeholder: string;
  style: 'short' | 'paragraph';
  required: boolean;
}

/** Tipo de ticket (un botón del panel). */
export interface TicketType {
  id: string;
  name: string;
  emoji: string;
  description: string;
  buttonStyle: 'primary' | 'secondary' | 'success' | 'danger';
  mode: 'channel' | 'thread';
  categoryId: string | null;
  threadChannelId: string | null;
  staffRoleIds: string[];
  pingStaff: boolean;
  welcome: string;
  questions: TicketQuestion[];
  recruitment: boolean;
  acceptRoleIds: string[];
  removeRoleIds: string[];
  setNickname: boolean;
}

/** Panel de tickets; url es el mensaje publicado, si lo hay. */
export interface TicketPanel {
  id: string;
  channelId: string;
  title: string;
  description: string;
  typeIds: string[];
  url?: string | null;
}

/** Configuración y estado de los tickets de un servidor. */
export interface TicketsData {
  logChannelId: string | null;
  albionServer: 'americas' | 'europe' | 'asia' | 'ask';
  dmUser: boolean;
  types: TicketType[];
  panels: TicketPanel[];
  open: Array<{
    id: string;
    number: string;
    typeName: string;
    userName: string;
    createdAt: number;
    claimed: boolean;
    character: string | null;
    url: string;
  }>;
  /** Permisos que le faltan al bot para los tickets configurados. */
  issues: string[];
}

/** Paquete de Premium a la venta. */
export interface PremiumPackage {
  id: '1m' | '3m' | '12m';
  label: string;
  days: number;
  priceCop: number;
  priceUsd: number;
}

/** Pasarela de pago activa. */
export interface PaymentMethod {
  id: 'mercadopago' | 'polar';
  currency: 'COP' | 'USD';
  test: boolean;
}

/** Orden de pago, tal como la ve la administración. */
export interface PaymentOrder {
  invoice: string;
  guildId: string;
  guildName?: string;
  userId: string;
  packageId: string;
  /** Sin valor: Maestro (órdenes de antes de los planes). */
  tier?: PaidTier;
  days: number;
  amount: number;
  currency: 'COP' | 'USD';
  status: 'created' | 'pending' | 'paid' | 'rejected' | 'reversed';
  test: boolean;
  createdAt: number;
  updatedAt: number;
  paymentRef?: string;
  provider?: 'mercadopago' | 'paypal' | 'polar' | 'epayco';
  paidAt?: number;
}

/** Formatea un importe en pesos colombianos: "$15.000 COP". */
export const cop = (n: number) => `$${n.toLocaleString('es-CO')} COP`;

/** Formatea un importe en dólares: "US$4.99". */
export const usd = (n: number) => `US$${n.toFixed(2)}`;

/** Formatea un importe en su moneda. */
export const money = (n: number, currency: 'COP' | 'USD') => (currency === 'USD' ? usd(n) : cop(n));

/** Tipos de evento del historial de Premium; los textos están en EVENT_LABELS. */
export type MembershipEventType =
  | 'payment'
  | 'payment_reversed'
  | 'grant'
  | 'extend'
  | 'revoke'
  | 'code_redeemed'
  | 'subscription_started'
  | 'subscription_updated'
  | 'subscription_ended'
  | 'expired'
  | 'trial';

/** Entrada del historial de Premium. */
export interface MembershipEvent {
  at: number;
  guildId: string;
  guildName?: string;
  type: MembershipEventType;
  actorId?: string;
  days?: number | null;
  until?: number | null;
  code?: string;
  note?: string;
  tier?: PaidTier;
}

/** Fila de un servidor en la administración. */
export interface AdminGuild {
  id: string;
  name: string;
  icon: string | null;
  members: number | null;
  botPresent: boolean;
  joinedAt: number;
  tier: PlanTier;
  timedTier: PaidTier | null;
  /** null si no vence o si es gratis; se distingue con tier. */
  endsAt: number | null;
  lifetime: boolean;
  timed: { source: 'manual' | 'code' | 'payment' | 'trial'; until: number | null } | null;
  subscription: { active: boolean; endsAt: number | null; userId: string } | null;
}

/** Código canjeable, con su estado calculado por el servidor. */
export interface RedeemCode {
  code: string;
  days: number | null;
  /** Sin valor: Maestro (códigos de antes de los planes). */
  tier?: PaidTier;
  maxUses: number;
  uses: Array<{ guildId: string; guildName?: string; userId: string; at: number }>;
  createdAt: number;
  createdBy: string;
  expiresAt?: number;
  note?: string;
  disabled?: boolean;
  status: 'active' | 'used' | 'expired' | 'disabled';
}

/** Respuesta de GET /api/admin/overview. */
export interface AdminOverview {
  stats: { guilds: number; premium: number; byTier: Record<PaidTier, number>; subscriptions: number; timed: number; expiringSoon: number };
  skuConfigured: boolean;
  guilds: AdminGuild[];
  codes: RedeemCode[];
  history: MembershipEvent[];
  payments: { enabled: boolean; methods: PaymentMethod[]; orders: PaymentOrder[]; revenue30d: Record<'COP' | 'USD', number> };
}

/** Texto de cada tipo de evento del historial. */
export const EVENT_LABELS: Record<MembershipEventType, string> = {
  grant: 'Plan concedido',
  extend: 'Días añadidos',
  revoke: 'Plan retirado',
  code_redeemed: 'Código canjeado',
  trial: 'Prueba gratuita',
  subscription_started: 'Suscripción iniciada',
  subscription_updated: 'Suscripción actualizada',
  subscription_ended: 'Suscripción terminada',
  expired: 'Plan vencido',
  payment: 'Pago aprobado',
  payment_reversed: 'Pago reversado',
};

/** Fecha en formato local, opcionalmente con hora. Sin valor devuelve "—". */
export function fmtDate(ms: number | null | undefined, withTime = false) {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(locale(), withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' });
}

/** Huecos de la build en el orden en que se muestran, como en el juego. */
/** short: nombre para la casilla de la build, que es estrecha (el completo va en el título). */
export const BUILD_SLOTS: Array<{ slot: ItemSlot; label: string; short?: string }> = [
  { slot: 'weapon', label: 'Arma' },
  { slot: 'offhand', label: 'Mano secundaria', short: 'Secundaria' },
  { slot: 'head', label: 'Cabeza' },
  { slot: 'armor', label: 'Armadura' },
  { slot: 'shoes', label: 'Botas' },
  { slot: 'cape', label: 'Capa' },
  { slot: 'food', label: 'Comida' },
  { slot: 'potion', label: 'Poción' },
  { slot: 'mount', label: 'Montura' },
];

/** URL del icono oficial de un ítem (servicio de render de Albion Online). */
/** Icono oficial del ítem, con el encantamiento si lo tiene (T8_MAIN_MACE@2). */
export function iconUrl(item: CatalogItem, size = 64, enchant = 0) {
  const icon = enchant > 0 ? `${item.icon}@${enchant}` : item.icon;
  return `https://render.albiononline.com/v1/item/${encodeURIComponent(icon)}.png?size=${size}`;
}

// ---------- Puntos ----------

/** Temporada del ranking: 'current' o el id de una terminada ("s3"). */
export type SeasonId = string;

/** Puntos de un jugador dentro de un registro. */
export interface PointsEntry {
  userId: string;
  name: string;
  points: number;
}

/** Respuesta de GET /api/guilds/:id/points y de las escrituras de puntos. */
export interface PointsData {
  settings: { enabled: boolean; defaultAward: number; maxPerActivity: number };
  /** El servidor tiene las funciones de puntos Premium. */
  pro: boolean;
  rankingSize: number;
  /** Temporadas: la actual primero (id 'current', end null) y luego las terminadas, de la más reciente a la más antigua. */
  seasons: Array<{ id: SeasonId; name: string; start: number | null; end: number | null }>;
  /** Temporada que se está viendo, con sus totales. */
  season: { id: SeasonId; name: string; start: number | null; end: number | null; players: number; totalPoints: number };
  ranking: Array<{ userId: string; name: string; points: number; activities: number; rank: number }>;
  awards: Array<{
    id: string;
    kind: 'activity' | 'adjust';
    title: string;
    contentName: string | null;
    by: string;
    byName: string | null;
    at: number;
    updatedAt: number | null;
    note: string | null;
    total: number;
    entries: PointsEntry[];
  }>;
  /** Salidas cerradas que siguen guardadas; awarded es null si aún no se repartieron puntos. */
  pending: Array<{
    pingId: string;
    title: string;
    contentName: string;
    callerName: string;
    closedAt: number;
    participants: number;
    awarded: number | null;
  }>;
}

/** Datos para el editor de reparto de una salida. */
export interface PointsEditor {
  pingId: string;
  title: string;
  /** Máximo por jugador (maxPerActivity del servidor). */
  max: number;
  entries: PointsEntry[];
}

/** Ajustes del reparto de loot; coinciden con LootSettings del bot. */
export interface LootSettings {
  enabled: boolean;
  guildTaxPct: number;
  sellerPct: number;
  roundTo: number;
  managerRoleId: string | null;
}

/** Respuesta de GET /api/guilds/:id/loot y de las escrituras de loot. */
export interface LootData {
  settings: LootSettings;
  /** El servidor tiene las funciones de loot Premium. */
  pro: boolean;
  /** Días de historial que se muestran; null es todo (Premium). */
  historyDays: number | null;
  splits: Array<{
    id: string;
    title: string;
    contentName: string | null;
    at: number;
    callerName: string | null;
    byName: string | null;
    sellerName: string | null;
    repairsName: string | null;
    guildTaxPct: number;
    sellerPct: number;
    breakdown: {
      total: number;
      repairs: number;
      guildTax: number;
      sellerFee: number;
      net: number;
      players: number;
      perPlayer: number;
      remainder: number;
      guildTotal: number;
    };
    /** Todos los que cobran; extra es quien no fue a la salida (vendedor o reparaciones). */
    members: Array<{ userId: string; name: string; paid: boolean; amount: number; owed: number; overpaid: number; extra: boolean }>;
    looters: Array<{ name: string; count: number }>;
    messageUrl: string | null;
  }>;
  /** Salidas terminadas que siguen guardadas y aún no tienen reparto. */
  pending: Array<{ pingId: string; title: string; contentName: string; callerName: string; closedAt: number }>;
}

/** Servidor de Albion. */
export type AlbionServer = 'americas' | 'europe' | 'asia';

/** Nombre del servidor de Albion tal como se muestra. */
export const ALBION_SERVER_LABEL: Record<AlbionServer, string> = { americas: 'América', europe: 'Europa', asia: 'Asia' };

/** Rol que se da a los vinculados de un gremio o una alianza; coincide con AlbionRoleRule del bot. */
export interface AlbionRoleRule {
  id: string;
  kind: 'guild' | 'alliance';
  albionId: string;
  /** Lo pone el bot al guardar, con el nombre que da la API. */
  name: string;
  tag?: string;
  roleId: string;
}

/** Ajustes del vínculo de Albion; coinciden con AlbionSettings del bot. */
export interface AlbionSettings {
  enabled: boolean;
  server: AlbionServer;
  requireApproval: boolean;
  officerRoleId: string | null;
  logChannelId: string | null;
  linkedRoleId: string | null;
  setNickname: boolean;
  rules: AlbionRoleRule[];
}

/** Respuesta de GET /api/guilds/:id/albion y de las escrituras del vínculo. */
export interface AlbionData {
  settings: AlbionSettings;
  limits: { maxRules: number; syncHours: number };
  links: Array<{
    userId: string;
    userName: string;
    server: AlbionServer;
    playerId: string;
    name: string;
    status: 'pending' | 'verified';
    guildName: string | null;
    allianceTag: string | null;
    createdAt: number;
    verifiedAt: number | null;
    /** Id de quien aprobó, 'auto' o 'ticket'. */
    verifiedBy: string | null;
    checkedAt: number | null;
    /** Ya falló una revisión: perderá roles en la siguiente si sigue fuera del gremio. */
    losingRoles: boolean;
  }>;
  sync: {
    lastAt: number | null;
    last: { at: number; checked: number; added: number; removed: number; held: number; left: number; problems: string[] } | null;
    /** Momento a partir del cual se puede volver a revisar a mano. */
    manualAvailableAt: number;
  };
  issues: string[];
  /** Solo en la respuesta de aprobar: problemas al dar roles o apodo. */
  problems?: string[];
}

/** Gremio encontrado al buscar en el panel. */
/** Cambio hecho desde el panel (GET /audit). */
export interface AuditEntry {
  at: number;
  userId: string;
  userName: string;
  /** Método y ruta: "PUT /tickets". */
  action: string;
  detail?: string;
}

export interface AlbionGuildMatch {
  id: string;
  name: string;
  alliance: { id: string; name: string; tag: string } | null;
}

/** Ajustes del feed del killboard; coinciden con KillfeedSettings del bot. */
export interface KillfeedSettings {
  enabled: boolean;
  channelId: string | null;
  deathsChannelId: string | null;
  mode: 'all' | 'kills' | 'deaths';
  minFame: number;
  minIp: number;
  /** Valor estimado mínimo en plata; 0 sin filtro. */
  minValue: number;
  /** Desde este valor el evento sale destacado; 0 nunca. */
  highlightValue: number;
  highlightRoleId: string | null;
  /** Desde cuántos eventos de una batalla se agrupan en un mensaje; 0 nunca. */
  battleMinEvents: number;
  /** Resumen de la semana cada lunes. */
  weeklySummary: boolean;
  guilds: Array<{ albionId: string; name: string }>;
  linkedOnly: boolean;
  includeLinked: boolean;
}

/** Respuesta de GET y PUT /api/guilds/:id/killfeed. */
export interface KillfeedData {
  settings: KillfeedSettings;
  limits: { maxGuilds: number; pro: boolean; maxLinkedPlayers: number };
  /** Servidor de Albion del vínculo, donde se buscan los gremios. */
  server: AlbionServer;
  linkedCount: number;
  issues: string[];
}

/** Estado de una solicitud de regear. */
export type RegearStatus = 'pending' | 'approved' | 'delivered' | 'rejected';

/** Ajustes del regear; coinciden con RegearSettings del bot. */
export interface RegearSettings {
  enabled: boolean;
  channelId: string | null;
  managerRoleId: string | null;
  windowHours: number;
  requireRoster: boolean;
}

/** Respuesta de GET /api/guilds/:id/regear y de sus escrituras. */
export interface RegearData {
  settings: RegearSettings;
  pro: boolean;
  /** Días de historial cerrado que se muestran; null es todo (Premium). */
  historyDays: number | null;
  issues: string[];
  requests: Array<{
    id: string;
    userId: string;
    userName: string;
    playerName: string;
    eventId: number;
    diedAt: number;
    killerName: string;
    killerGuild: string | null;
    ip: number;
    fame: number;
    items: Array<{ slot: string; type: string; quality: number; name: string; warn: boolean }>;
    ping: { title: string; contentName: string; roleName: string | null; startTimeUnix: number } | null;
    warnings: string[];
    status: RegearStatus;
    createdAt: number;
    decidedByName: string | null;
    decidedAt: number | null;
    deliveredByName: string | null;
    deliveredAt: number | null;
    /** Plata abonada al banco si se entregó en plata. */
    paidSilver: number | null;
    reason: string | null;
    messageUrl: string | null;
  }>;
  /** Se puede entregar en plata al banco (banco activado y Premium). */
  canPaySilver: boolean;
}

/** Ajustes del banco del gremio; coinciden con BankSettings del bot. */
export interface BankSettings {
  enabled: boolean;
  bankerRoleId: string | null;
  channelId: string | null;
}

export type BankTxKind = 'deposit' | 'withdraw' | 'adjust' | 'transfer' | 'loot' | 'store' | 'regear' | 'loot_tax' | 'treasury';

/** Saldo del banco: plata líquida (sale de la tesorería) o loot (se paga con items). */
export type BankCurrency = 'silver' | 'loot';

/** Respuesta de GET /api/guilds/:id/bank y de las escrituras del banco. */
export interface BankData {
  settings: BankSettings;
  pro: boolean;
  /** Días de historial que se muestran; null es todo (Premium). */
  historyDays: number | null;
  issues: string[];
  totals: { treasury: number; silver: number; loot: number; pendingCount: number; pendingSilver: number; pendingLoot: number };
  accounts: Array<{ userId: string; name: string; avatar: string | null; silver: number; loot: number; total: number; rank: number }>;
  withdrawals: Array<{
    id: string;
    userId: string;
    name: string;
    avatar: string | null;
    amount: number;
    currency: BankCurrency;
    createdAt: number;
    messageUrl: string | null;
  }>;
  history: Array<{
    id: string;
    kind: BankTxKind;
    at: number;
    byName: string | null;
    deltas: Array<{ userId: string; name: string; silver: number; loot: number }>;
    treasury: number;
    note: string | null;
  }>;
}

/** Miembro del servidor encontrado con el buscador del panel. */
export interface MemberHit {
  id: string;
  name: string;
  username: string;
  avatar: string | null;
}
