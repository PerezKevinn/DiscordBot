import type { Lang } from '../utils/i18n';
/**
 * Tipos compartidos del bot: config de cada servidor, plantillas de contenido, pings y borradores.
 * Se guardan tal cual en data/ como JSON, así que un campo obligatorio nuevo obliga a migrar los
 * archivos existentes; por eso casi todos los campos añadidos después son opcionales.
 */

/** Build de un rol: id de ítem del catálogo por hueco (ver src/data/items.ts). */
export type RoleBuild = Partial<Record<'weapon' | 'offhand' | 'head' | 'armor' | 'shoes' | 'cape' | 'mount' | 'food' | 'potion', string>>;

/**
 * Encantamiento de cada hueco de una build (el .1 a .4 de T8.1…T8.4). Va aparte de RoleBuild para
 * que las builds guardadas antes sigan valiendo tal cual: un hueco sin valor es .0. Solo se guardan
 * los huecos que tienen ítem y encantamiento mayor que 0 (ver maxEnchant en src/data/items.ts).
 */
export type BuildEnchant = Partial<Record<keyof RoleBuild, number>>;

/** Rol dentro de una compo (Tanque, Healer…), con su cupo y su build opcional. */
export interface RoleTemplate {
  id: string;
  label: string;
  emoji: string;
  /** Cupos del rol; 0 significa ilimitado. */
  maxSlots: number;
  description?: string;
  build?: RoleBuild;
  /** Encantamiento de los huecos de la build. */
  enchant?: BuildEnchant;
  /** Cambios de equipo para un momento concreto (p. ej. "Boss"): solo los huecos que cambian. */
  swaps?: BuildSwap[];
}

/** Máximo de cambios de equipo (swaps) por rol. */
export const MAX_SWAPS_PER_ROLE = 3;

/** Cambio de equipo de un rol para un momento concreto de la actividad. */
export interface BuildSwap {
  /** Momento en que se aplica, p. ej. "Boss". */
  label: string;
  /** Solo los huecos que cambian respecto a la build principal. */
  build: RoleBuild;
  /** Encantamiento de los huecos que cambian; los heredados llevan el de la build principal. */
  enchant?: BuildEnchant;
}

/** Límite de la voz temporal de un contenido (ver ContentTypeConfig.voiceLimit). */
export type VoiceLimit = 'party' | number;

/** Plantilla de un tipo de contenido (Gankeo, ZvZ…): valores por defecto del ping y compo de roles. */
export interface ContentTypeConfig {
  id: string;
  name: string;
  emoji: string;
  subtitle: string;
  /** Color hex de los detalles secundarios del banner. */
  accentColor: string;
  defaultGearTier: string;
  defaultMount: string;
  defaultZone: string;
  roles: RoleTemplate[];
  /** Tamaño fijo de la party (p. ej. 7). Útil si hay roles sin límite. Sin valor = suma de cupos. */
  partySize?: number;
  /** Crear canal de voz temporal al publicar. Por defecto, sí. */
  createVoice?: boolean;
  /**
   * Límite de personas de la voz temporal: 'party' = el tamaño de la party (sin límite si la party
   * no tiene máximo), un número = ese límite (1 a 99). Sin valor = sin límite.
   */
  voiceLimit?: VoiceLimit;
  /** Crear hilo de builds al publicar. Por defecto, sí. */
  createThread?: boolean;
  /**
   * Canal de texto o anuncios donde se publican los pings de este contenido (se elige en el panel).
   * Sin valor: el canal de pings por defecto del servidor y, si tampoco hay, donde se usó /ping.
   */
  channelId?: string;
}

/** Ajustes del reparto de loot de un servidor (ver utils/loot.ts). */
export interface LootSettings {
  enabled: boolean;
  /** Recargo del gremio por defecto, en % (0 a 90; admite decimales). */
  guildTaxPct: number;
  /** Pago por defecto a quien vende el loot, en %. */
  sellerPct: number;
  /** Unidad a la que se redondea hacia abajo la parte de cada jugador (1, 100, 1000…). */
  roundTo: number;
  /** Rol de tesorería: puede crear, editar y marcar pagos en cualquier reparto. */
  managerRoleId?: string;
}

/** Plan de un servidor. */
/** Plan de un servidor, de menos a más: Aprendiz (gratis), Adepto, Maestro y Anciano. */
export type PlanTier = 'free' | 'adept' | 'master' | 'elder';
/** Planes de pago. */
export type PaidTier = Exclude<PlanTier, 'free'>;

/** Ajustes de los puntos de actividad de un servidor. */
export interface PointsSettings {
  enabled: boolean;
  /** Puntos que se proponen a cada participante al repartir. */
  defaultAward: number;
  /** Máximo que un Caller puede dar a un jugador en una actividad. */
  maxPerActivity: number;
}

/** Suscripción de Discord (entitlement del SKU Premium) tal como se guardó la última vez. */
export interface GuildSubscription {
  entitlementId: string;
  /** Usuario que paga la suscripción. */
  userId: string;
  startsAt?: number;
  /** Sin valor: se renueva sola. Con valor: está cancelada y termina en esa fecha. */
  endsAt?: number;
  active: boolean;
  updatedAt: number;
}

/**
 * Configuración de un servidor de Discord, guardada en SQLite (tabla guild_configs de data/massup.db).
 */
export interface GuildConfig {
  guildId: string;
  /** Nombre que se muestra en los pings; por defecto, el del servidor. */
  guildName: string;
  /** Siglas del gremio, p. ej. [KOS]. Solo se muestran en Premium. */
  guildTag: string;
  /** Lema del gremio. Solo se muestra en Premium. */
  motto: string;
  colors: {
    primaryBlack: string;
    secondaryBlack: string;
    goldPrimary: string;
    goldLight: string;
    goldDark: string;
    embedHex: number;
  };
  /** Rol que puede crear pings. Si no hay, puede cualquiera. */
  callerRoleId?: string;
  /** Rol a mencionar por tipo de contenido: contentTypeId -> roleId. */
  pingRoles: Record<string, string>;
  /** Contenidos que avisan a @everyone o @here, elegido en el panel (manda sobre pingRoles). */
  pingMentions?: Record<string, 'everyone' | 'here'>;
  /** Rol a mencionar si el contenido no tiene uno propio. */
  defaultPingRoleId?: string;
  /** Categoría donde se crean los canales de voz temporales. */
  voiceCategoryId?: string;
  /** Canal por defecto donde se publican los pings de los contenidos sin canal propio. */
  pingTargetChannelId?: string;
  /**
   * Premium por tiempo (manual, código o pago). No refleja la suscripción de Discord:
   * el plan real lo da getEffectiveTier(). 'premium' significa que hay un plan de pago por tiempo;
   * cuál de ellos lo dice premiumTier.
   */
  plan: 'free' | 'premium';
  /** Plan de pago del Premium por tiempo. Sin valor: Maestro (el Premium de antes de los planes). */
  premiumTier?: PaidTier;
  /** Icono del servidor en Discord; se actualiza solo con GuildUpdate. */
  iconUrl?: string;
  /** Hay un logo propio en data/logos/<guildId>.png (Premium). */
  customLogo?: boolean;
  /** Momento en que el bot salió del servidor; los datos se borran pasado el plazo de retención. */
  leftAt?: number;
  /** Fin del Premium por tiempo, en ms. Sin valor y con plan premium significa de por vida. */
  premiumUntil?: number;
  /** Origen del Premium por tiempo. */
  premiumSource?: 'manual' | 'code' | 'payment' | 'trial';
  /** Suscripción de Discord. Convive con el Premium por tiempo: ninguno de los dos pisa al otro. */
  subscription?: GuildSubscription;
  /** Avisos de vencimiento ya enviados, por fecha de fin, para no repetirlos. */
  notices?: { warnedFor?: number; expiredFor?: number };
  /** Puntos de actividad (ver utils/points.ts). Sin valor se usan los valores por defecto. */
  points?: PointsSettings;
  /** Reparto de loot (ver utils/loot.ts). Sin valor se usan los valores por defecto. */
  loot?: LootSettings;
  /** Sistema de tickets. Sin valor, no está configurado. */
  tickets?: TicketSettings;
  /** Vínculo de cuentas de Albion y roles automáticos (ver utils/albionLinks.ts). Sin valor, desactivado. */
  albion?: AlbionSettings;
  /** Feed de kills y muertes del killboard (ver utils/killfeed.ts). Sin valor, desactivado. */
  killfeed?: KillfeedSettings;
  /** Red de gremios MassUp (ver utils/network.ts). Sin canal, el servidor no participa. */
  network?: NetworkSettings;
  /** Solicitudes de regear (ver utils/regear.ts). Sin valor, desactivado. */
  regear?: RegearSettings;
  /** Banco del gremio (ver utils/bank.ts). Sin valor se usan los valores por defecto. */
  bank?: BankSettings;
  /** Aspecto del panel fijo de Callers (/panel-ping) y paneles ya puestos (ver utils/callerPanel.ts). */
  callerPanel?: CallerPanelSettings;
  /** Alertas rápidas (/alerta y botón 🚨 de /panel-ping; ver utils/guildAlerts.ts). Sin valor, los valores por defecto. */
  alerts?: AlertSettings;
  /** Rutas: canal fijo, rol que registra portales y HO del gremio (ver utils/routes.ts). */
  routes?: RouteSettings;
  contentTypes: ContentTypeConfig[];
  /** Idioma de las respuestas del bot (ver utils/i18n.ts). Sin valor, español. */
  language?: Lang;
  /** Versión de la corrección a nombres oficiales del juego ya aplicada (ver data/gameNames.ts). */
  namesVersion?: number;
  createdAt: number;
}

/** Jugador anotado en un rol, en la banca o como ausente. */
export interface RosterSlotUser {
  userId: string;
  username: string;
  displayName: string;
  joinedAt: number;
  customWeapon?: string;
}

/** Ping publicado. Se conserva en disco hasta CLOSED_PING_TTL_MS después de cerrarse. */
export interface ActivePing {
  id: string;
  /** Opcional por los pings migrados de la versión de un solo servidor; savePing lo rellena. */
  guildId?: string;
  messageId: string;
  channelId: string;
  threadId?: string;
  voiceChannelId?: string;
  /** Alguien entró a la voz temporal; sirve para detectar cuándo terminó la actividad. */
  voiceUsed?: boolean;
  callerId: string;
  callerName: string;
  callerAvatarUrl?: string;
  contentTypeId: string;
  contentName: string;
  title: string;
  departureLocation: string;
  gearTier: string;
  mountRequired: string;
  /** Hora de salida en segundos, para las marcas de tiempo de Discord (<t:UNIX:R>). */
  startTimeUnix: number;
  timeLabel: string;
  notes: string;
  roles: RoleTemplate[];
  /** Tamaño fijo de la party copiado del contenido al publicar. Sin valor: suma de cupos. */
  partySize?: number;
  /** Jugadores anotados por rol: roleId -> jugadores. */
  roster: Record<string, RosterSlotUser[]>;
  /** Banca o relleno (Fill). */
  bench: RosterSlotUser[];
  /** Jugadores que marcaron que no pueden asistir. */
  absent: RosterSlotUser[];
  status: 'OPEN' | 'IN_PROGRESS' | 'CLOSED' | 'CANCELLED';
  createdAt: number;
  closedAt?: number;
  /** Id de quien dio GG o canceló. Sin valor: cierre automático o ping anterior a este campo. */
  closedBy?: string;
  /** Nombre visible de closedBy en ese momento, para los registros. */
  closedByName?: string;
  closedVia?: 'discord' | 'panel' | 'auto';
  /** Cuándo borrar el mensaje del ping, p. ej. unos minutos después de repartir puntos. */
  messageDeleteAt?: number;
  /** El mensaje del ping ya se borró de Discord. */
  messageDeleted?: boolean;
}

/** A quién menciona el ping al publicarse; ROLE usa el rol de aviso del contenido. */
export type MentionType = 'NONE' | 'HERE' | 'EVERYONE' | 'ROLE';

/** Panel fijo de Callers que se pone con /panel-ping, personalizable desde el panel web. */
export interface CallerPanelSettings {
  title: string;
  description: string;
  /** Lista de contenidos (con su rol de aviso) en dos columnas. */
  showContents: boolean;
  createLabel: string;
  alertLabel: string;
  /** Botón 🚨 (además, las alertas tienen que estar activadas). */
  showAlertButton: boolean;
  /** Botón que lleva al panel web. */
  showPanelLink: boolean;
  /** Premium: color del embed (#RRGGBB); sin valor, el de la marca. */
  color?: string;
  /** Premium: imagen grande del embed (https). */
  imageUrl?: string;
  /** Premium: emojis de los botones. */
  createEmoji?: string;
  alertEmoji?: string;
  /** Mensajes del panel ya publicados: se actualizan al guardar los cambios en la web. */
  posted?: Array<{ channelId: string; messageId: string }>;
}

/** A quién menciona una alerta rápida. */
export type AlertMention = 'everyone' | 'here' | 'role' | 'none';

/** Ajustes de las alertas rápidas (/alerta y botón 🚨 del panel de Callers). */
export interface AlertSettings {
  enabled: boolean;
  /** A quién se menciona si el Caller no elige otra cosa. */
  mention: AlertMention;
  /** Rol de `mention: 'role'`. */
  roleId?: string;
  /** El Caller puede elegir otra mención al lanzarla (siempre dentro de sus permisos de Discord). */
  allowOverride: boolean;
  /** Quién puede lanzar alertas; sin valor, los mismos que pueden tirar pings. */
  launcherRoleId?: string;
  /** Segundos que espera cada Caller entre una alerta y la siguiente (0 = sin espera). */
  cooldownSeconds: number;
  /** Alertas por hora en todo el servidor (0 = sin límite). */
  maxPerHour: number;
  /** Segundos entre una alerta y la siguiente en todo el servidor, sea de quien sea (0 = sin espera). */
  serverCooldownSeconds: number;
  /** Alertas listas para lanzar con un clic. */
  presets: AlertPreset[];
  /** Mostrar las plantillas como botones en el panel de Callers (las 5 primeras). */
  presetButtons: boolean;
  /** Permitir escribir un mensaje propio además de las plantillas. */
  allowCustom: boolean;
  /**
   * Canal general donde se publican las alertas. Sin valor, salen en el canal donde se lanzan
   * (el comportamiento de siempre).
   */
  channelId?: string;
}

/** Plantilla de alerta: mensaje y mención fijados por un admin en el panel web. */
export interface AlertPreset {
  id: string;
  /** Texto del botón y de la opción del menú. */
  label: string;
  emoji?: string;
  message: string;
  mention: AlertMention;
  roleId?: string;
  /** Canal propio de este tipo de alerta, que manda sobre el general (plan de pago: alertTypeChannels). */
  channelId?: string;
}

/** Borrador del asistente de /ping. Vive solo en memoria (ver ConfigManager.getDraft). */
export interface DraftPingSession {
  guildId: string;
  callerId: string;
  callerName: string;
  callerAvatarUrl?: string;
  contentTypeId: string;
  title?: string;
  departureLocation?: string;
  gearTier?: string;
  mountRequired?: string;
  /** Hora de salida elegida, en UTC. */
  utcHour?: number;
  utcMinute?: number;
  startTimeUnix?: number;
  timeLabel?: string;
  notes?: string;
  mentionType: MentionType;
  createThread: boolean;
  createVoice: boolean;
}

// ---------- Tickets (ver handlers/ticketHandler.ts) ----------

/** Pregunta del formulario que se rellena al abrir un ticket. */
export interface TicketQuestion {
  id: string;
  /** Título del campo; Discord admite 45 caracteres. */
  label: string;
  placeholder: string;
  style: 'short' | 'paragraph';
  required: boolean;
}

/** Tipo de ticket: un botón del panel (Aplicar al gremio, Soporte…). */
export interface TicketType {
  id: string;
  name: string;
  emoji: string;
  /** Texto corto bajo el nombre en el panel. */
  description: string;
  buttonStyle: 'primary' | 'secondary' | 'success' | 'danger';
  /** Canal privado en una categoría o hilo privado en un canal de texto. */
  mode: 'channel' | 'thread';
  /** Categoría de los canales (modo canal). Sin valor, la del canal del panel. */
  categoryId?: string;
  /** Canal donde se crean los hilos (modo hilo). Sin valor, el del panel. */
  threadChannelId?: string;
  staffRoleIds: string[];
  /** Mencionar a los roles de staff al abrir. En modo hilo es lo que los añade al hilo. */
  pingStaff: boolean;
  /** Mensaje de bienvenida dentro del ticket. */
  welcome: string;
  questions: TicketQuestion[];
  /** Ticket de reclutamiento: pide el personaje de Albion y publica su ficha. */
  recruitment: boolean;
  /** Roles que se dan al aceptar (reclutamiento). */
  acceptRoleIds: string[];
  /** Roles que se quitan al aceptar (p. ej. Invitado). */
  removeRoleIds: string[];
  /** Poner el nombre del personaje como apodo al aceptar. */
  setNickname: boolean;
}

/** Mensaje con los botones para abrir tickets. */
export interface TicketPanel {
  id: string;
  channelId: string;
  title: string;
  description: string;
  typeIds: string[];
  /** Mensaje publicado; se edita al volver a publicar. */
  messageId?: string;
}

/** Ajustes de tickets de un servidor. */
export interface TicketSettings {
  /** Canal donde se registran aperturas y cierres con su transcripción. */
  logChannelId?: string;
  /** Servidor de Albion del gremio, o 'ask' para que el aspirante lo elija. */
  albionServer: 'americas' | 'europe' | 'asia' | 'ask';
  /** Avisar por mensaje privado al aspirante al cerrar y al aceptar o rechazar. */
  dmUser: boolean;
  types: TicketType[];
  panels: TicketPanel[];
}

/** Rol de Discord que se da a los vinculados de un gremio o una alianza de Albion. */
export interface AlbionRoleRule {
  id: string;
  kind: 'guild' | 'alliance';
  /** Id del gremio o la alianza en la API de Albion. */
  albionId: string;
  /** Nombre del gremio o la alianza cuando se configuró, para mostrarlo. */
  name: string;
  /** Siglas de la alianza, si las tiene. */
  tag?: string;
  roleId: string;
}

/** Ajustes del vínculo de cuentas de Albion de un servidor. */
export interface AlbionSettings {
  enabled: boolean;
  /** Servidor de Albion que se propone por defecto en /vincular. */
  server: 'americas' | 'europe' | 'asia';
  /** Los vínculos nuevos esperan a que un oficial los apruebe. */
  requireApproval: boolean;
  /** Rol que aprueba, rechaza y quita vínculos. Sin valor: quien tenga Gestionar servidor. */
  officerRoleId?: string;
  /** Canal donde llegan las solicitudes y los avisos (conflictos, roles quitados). */
  logChannelId?: string;
  /** Rol para todos los vinculados verificados, estén o no en un gremio configurado. */
  linkedRoleId?: string;
  /** Poner como apodo el nombre del personaje al verificar. */
  setNickname: boolean;
  rules: AlbionRoleRule[];
}

/** Ajustes del feed del killboard de un servidor. El servidor de Albion es el de AlbionSettings. */
export interface KillfeedSettings {
  enabled: boolean;
  /** Canal de las kills, y de las muertes si no hay canal propio. */
  channelId?: string;
  /** Canal aparte para las muertes (Premium). */
  deathsChannelId?: string;
  mode: 'all' | 'kills' | 'deaths';
  /** Fama mínima de la víctima para publicar. */
  minFame: number;
  /** IP mínima de la víctima (Premium); 0 sin filtro. */
  minIp: number;
  /** Valor estimado mínimo (plata) de lo que perdió la víctima; 0 sin filtro. */
  minValue: number;
  /** Desde este valor estimado el evento sale destacado; 0 nunca. */
  highlightValue: number;
  /** Rol al que se menciona en los eventos destacados. */
  highlightRoleId?: string;
  /** Desde cuántas kills y muertes de una misma batalla se agrupan en un solo mensaje; 0 nunca. */
  battleMinEvents: number;
  /** Publicar cada lunes el resumen de la semana en el canal del killboard. */
  weeklySummary: boolean;
  /** Gremios de Albion que se siguen, con su nombre cuando se añadieron. */
  guilds: Array<{ albionId: string; name: string }>;
  /** Publicar solo los eventos en los que hay un jugador vinculado (Premium). */
  linkedOnly: boolean;
  /** Seguir también a los vinculados que no están en esos gremios (Premium). */
  includeLinked: boolean;
}

/** Tipos de anuncio de la red de gremios. */
export type NetworkKind = 'mercs_wanted' | 'mercs_offer' | 'alliance' | 'recruit';

/** Ajustes de la red de gremios de un servidor. Sin canal, el servidor no participa. */
export interface NetworkSettings {
  /** Canal donde llegan los anuncios de los demás servidores. */
  channelId?: string;
  /** Tipos de anuncio que recibe; vacío o sin valor = todos. */
  kinds?: NetworkKind[];
}

/** Ajustes de las rutas de un servidor. */
export interface RouteSettings {
  /** Canal fijo: tablero de portales activos y rutas publicadas. */
  channelId?: string;
  /** Rol que puede registrar y quitar portales; sin valor, cualquiera. */
  editorRoleId?: string;
  /** Zona del HO del gremio (id del catálogo de zonas). */
  hoZoneId?: string;
}

/** Ajustes del regear de un servidor. */
/** Ajustes del banco del gremio. */
export interface BankSettings {
  enabled: boolean;
  /** Rol de banquero: registra depósitos, ajustes y movimientos de tesorería y paga los retiros. */
  bankerRoleId?: string;
  /** Canal donde llegan las solicitudes de retiro. Sin valor, el canal donde se pide. */
  channelId?: string;
}

export interface RegearSettings {
  enabled: boolean;
  /** Canal donde llegan las solicitudes con los botones de los oficiales. */
  channelId?: string;
  /** Rol que aprueba, rechaza y entrega. Sin valor: el de oficiales de Albion o Gestionar servidor. */
  managerRoleId?: string;
  /** Horas desde la muerte durante las que se puede pedir. */
  windowHours: number;
  /** Solo pueden pedirlo quienes estaban anotados en la salida (en un rol o en la banca). */
  requireRoster: boolean;
}
