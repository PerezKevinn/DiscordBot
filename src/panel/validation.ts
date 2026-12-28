/**
 * Esquemas Zod de los cuerpos que acepta la API del panel. Nada de lo que llega del navegador se
 * guarda sin pasar por aquí: largos máximos, emojis válidos, ids con formato correcto e ítems que
 * existen en el catálogo y van en su hueco. Cada esquema se llama como el recurso que valida en
 * src/panel/server.ts.
 */
import crypto from 'crypto';
import { z } from 'zod';
import { clampEnchant, getItem, ItemSlot } from '../data/items';
import { sanitizeEmoji } from '../utils/emoji';
import { cleanUserText } from '../utils/security';
import { composeRoleLabel } from '../utils/ui';
import { BuildEnchant, ContentTypeConfig, MAX_SWAPS_PER_ROLE, RoleBuild, RoleTemplate } from '../types/ping';
import { MAX_PARTY_SIZE, MAX_VOICE_LIMIT } from '../utils/party';

/** Id de Discord (snowflake). */
export const snowflake = z.string().regex(/^\d{15,25}$/);
const optionalSnowflake = snowflake.nullable().optional();
/** A quién avisa un contenido: un rol, @everyone o @here. */
const mentionTarget = z.union([snowflake, z.literal('everyone'), z.literal('here')]);
// Admite el doble del largo antes de limpiar, porque cleanUserText quita caracteres invisibles y
// reescribe enlaces; el recorte final a `max` lo hace cleanUserText.
const text = (max: number) => z.string().max(max * 2).transform((s) => cleanUserText(s, max));
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const SLOTS = ['weapon', 'offhand', 'head', 'armor', 'shoes', 'cape', 'mount', 'food', 'potion'] as const;

// Cada hueco admite solo ítems del catálogo que correspondan a ese hueco.
const buildSchema = z
  .object(Object.fromEntries(SLOTS.map((s) => [s, z.string().max(60).nullable().optional()])) as Record<
    (typeof SLOTS)[number],
    z.ZodOptional<z.ZodNullable<z.ZodString>>
  >)
  .partial()
  .transform((b, ctx) => {
    const out: RoleBuild = {};
    for (const slot of SLOTS) {
      const id = b[slot];
      if (!id) continue;
      const item = getItem(id);
      if (!item || item.slot !== (slot as ItemSlot)) {
        ctx.addIssue({ code: 'custom', message: `Ítem no válido en ${slot}: ${id}` });
        continue;
      }
      out[slot] = id;
    }
    return out;
  });

// Encantamiento por hueco (0 a 4). Lo que no corresponde al hueco se ajusta al guardar (cleanEnchant).
const enchantSchema = z
  .object(Object.fromEntries(SLOTS.map((s) => [s, z.number().int().min(0).max(4).nullable().optional()])) as Record<
    (typeof SLOTS)[number],
    z.ZodOptional<z.ZodNullable<z.ZodNumber>>
  >)
  .partial();

/**
 * Deja solo el encantamiento de los huecos que tienen ítem, dentro de lo que admite cada hueco y sin
 * los .0. undefined si no queda ninguno, para no guardar un objeto vacío.
 */
export function cleanEnchant(build: RoleBuild | undefined, enchant: Partial<Record<string, number | null>> | undefined): BuildEnchant | undefined {
  if (!build || !enchant) return undefined;
  const out: BuildEnchant = {};
  for (const slot of SLOTS) {
    const n = clampEnchant(slot, enchant[slot] ?? 0);
    if (build[slot] && n > 0) out[slot] = n;
  }
  return Object.keys(out).length ? out : undefined;
}

const roleSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/).optional(),
  name: text(60).refine((s) => s.length > 0, 'El rol necesita nombre'),
  weapons: text(80).optional().default(''),
  emoji: z.string().max(64).transform((e) => sanitizeEmoji(e)),
  maxSlots: z.number().int().min(0).max(100),
  description: text(100).optional().default(''),
  build: buildSchema.optional(),
  enchant: enchantSchema.optional(),
  swaps: z
    .array(z.object({ label: text(20), build: buildSchema, enchant: enchantSchema.optional() }))
    .max(MAX_SWAPS_PER_ROLE)
    .optional()
    .default([]),
});

/** Plantilla de contenido (POST y PUT de /contents). */
export const contentSchema = z.object({
  name: text(60).refine((s) => s.length > 0, 'El contenido necesita nombre'),
  emoji: z.string().max(64).transform((e) => sanitizeEmoji(e)),
  subtitle: text(60),
  accentColor: hexColor,
  defaultGearTier: text(100),
  defaultMount: text(100),
  defaultZone: text(100),
  roles: z.array(roleSchema).min(1).max(20),
  /** Tamaño fijo de la party; null o sin valor significa la suma de los cupos de los roles. */
  partySize: z.number().int().min(1).max(MAX_PARTY_SIZE).nullable().optional(),
  createVoice: z.boolean().optional().default(true),
  /** Límite de la voz temporal: 'party', un número de 1 a 99, o null / sin valor para sin límite. */
  voiceLimit: z.union([z.literal('party'), z.number().int().min(1).max(MAX_VOICE_LIMIT)]).nullable().optional(),
  createThread: z.boolean().optional().default(true),
  /** Canal donde se publican sus pings; null lo quita (se usa el de por defecto) y sin valor no cambia. */
  channelId: optionalSnowflake,
  /**
   * A quién mencionan sus pings: un rol (config.pingRoles), 'everyone' o 'here' (config.pingMentions);
   * null usa el aviso por defecto y sin valor no cambia.
   */
  pingRoleId: mentionTarget.nullable().optional(),
});

/** Importar una compo compartida (POST /contents/import): código y, si se sustituye, el contenido. */
/** Contenido activo que cede su sitio a uno bloqueado por el plan. */
export const activateContentSchema = z.object({ replaceId: z.string().min(1).max(60) }).strict();

export const importCompoSchema = z
  .object({
    code: z.string().min(8).max(20),
    replaceId: z.string().max(60).nullable().optional(),
  })
  .strict();

/** Plantilla de contenido ya validada y limpiada. */
export type ContentInput = z.infer<typeof contentSchema>;

// Id estable a partir del nombre (r_tanque, r_tanque_2…), sin repetir dentro de la misma plantilla.
function newRoleId(name: string, used: Set<string>): string {
  const slug = name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '').slice(0, 12) || 'rol';
  let id = `r_${slug}`;
  for (let i = 2; used.has(id); i++) id = `r_${slug}_${i}`;
  used.add(id);
  return id;
}

/** Id nuevo de contenido a partir del nombre ("ZvZ 20" → "zvz_20"), sin repetir uno existente. */
export function newContentId(name: string, existing: ContentTypeConfig[]): string {
  let id =
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 24) || 'contenido';
  while (existing.some((c) => c.id === id)) id = `${id.slice(0, 20)}_${crypto.randomBytes(2).toString('hex')}`;
  return id;
}

/**
 * Convierte lo que envía el panel en una plantilla del bot. Conserva los ids de rol que envía el
 * panel y genera uno nuevo si falta o está repetido.
 */
export function toContentType(id: string, input: ContentInput): ContentTypeConfig {
  const used = new Set<string>();
  const roles: RoleTemplate[] = input.roles.map((r) => {
    const roleId = r.id && !used.has(r.id) ? (used.add(r.id), r.id) : newRoleId(r.name, used);
    const build = r.build && Object.keys(r.build).length > 0 ? r.build : undefined;
    const enchant = cleanEnchant(build, r.enchant);
    // Un swap sin ningún ítem no sirve; si no tiene nombre se llama "Swap N".
    const swaps = (r.swaps ?? [])
      .filter((s) => Object.keys(s.build).length > 0)
      .map((s, i) => {
        const swapEnchant = cleanEnchant(s.build, s.enchant);
        return { label: s.label.trim() || `Swap ${i + 1}`, build: s.build, ...(swapEnchant ? { enchant: swapEnchant } : {}) };
      });
    return {
      id: roleId,
      label: composeRoleLabel(r.name, r.weapons),
      emoji: r.emoji,
      maxSlots: r.maxSlots,
      description: r.description,
      ...(build ? { build } : {}),
      ...(enchant ? { enchant } : {}),
      ...(swaps.length ? { swaps } : {}),
    };
  });
  return {
    id,
    name: input.name,
    emoji: input.emoji,
    subtitle: input.subtitle.toUpperCase(),
    accentColor: input.accentColor.toUpperCase(),
    defaultGearTier: input.defaultGearTier,
    defaultMount: input.defaultMount,
    defaultZone: input.defaultZone,
    roles,
    ...(input.partySize ? { partySize: input.partySize } : {}),
    createVoice: input.createVoice,
    ...(input.voiceLimit != null ? { voiceLimit: input.voiceLimit } : {}),
    createThread: input.createThread,
    ...(input.channelId ? { channelId: input.channelId } : {}),
  };
}

/** Ajustes del servidor (PATCH /settings). null borra el valor. */
export const settingsSchema = z.object({
  callerRoleId: optionalSnowflake,
  defaultPingRoleId: optionalSnowflake,
  pingTargetChannelId: optionalSnowflake,
  voiceCategoryId: optionalSnowflake,
  pingRoles: z.record(z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/), mentionTarget.nullable()).optional(),
  alerts: z
    .object({
      enabled: z.boolean().optional(),
      mention: z.enum(['everyone', 'here', 'role', 'none']).optional(),
      roleId: snowflake.nullable().optional(),
      allowOverride: z.boolean().optional(),
      launcherRoleId: snowflake.nullable().optional(),
      cooldownSeconds: z.number().int().min(0).max(3600).optional(),
      maxPerHour: z.number().int().min(0).max(60).optional(),
      serverCooldownSeconds: z.number().int().min(0).max(3600).optional(),
      presetButtons: z.boolean().optional(),
      allowCustom: z.boolean().optional(),
      channelId: snowflake.nullable().optional(),
      presets: z
        .array(
          z
            .object({
              id: z.string().max(16).nullable().optional(),
              label: text(40),
              emoji: z.string().max(64).nullable().optional(),
              message: text(1500).refine((m) => m.length > 0, 'Cada alerta necesita un mensaje'),
              mention: z.enum(['everyone', 'here', 'role', 'none']),
              roleId: snowflake.nullable().optional(),
              channelId: snowflake.nullable().optional(),
            })
            .strict()
        )
        .max(25)
        .optional(),
    })
    .strict()
    .optional(),
});

/** Marca del servidor (PATCH /branding, Premium). */
export const brandingSchema = z.object({
  guildName: text(40).optional(),
  guildTag: text(8).optional(),
  motto: text(80).optional(),
  color: hexColor.optional(),
});

/** Aspecto del panel de Callers (PATCH /caller-panel). Color, imagen y emojis son Premium. */
export const callerPanelSchema = z
  .object({
    title: text(256).optional(),
    description: text(2000).optional(),
    showContents: z.boolean().optional(),
    createLabel: text(40).optional(),
    alertLabel: text(40).optional(),
    showAlertButton: z.boolean().optional(),
    showPanelLink: z.boolean().optional(),
    color: hexColor.nullable().optional(),
    imageUrl: z
      .string()
      .max(500)
      .regex(/^https:\/\/\S+$/, 'La imagen tiene que ser un enlace https')
      .nullable()
      .optional(),
    createEmoji: z.string().max(16).nullable().optional(),
    alertEmoji: z.string().max(16).nullable().optional(),
  })
  .strict();

/** Publicar el panel de Callers en un canal (POST /caller-panel/publish). */
export const callerPanelPublishSchema = z.object({ channelId: snowflake }).strict();

/** Logo subido como data URL (PUT /logo). */
export const logoSchema = z.object({
  // 6 MB de base64 son unos 4,5 MB de imagen; el límite real (4 MB) lo aplica utils/logo.ts.
  dataUrl: z
    .string()
    .max(6 * 1024 * 1024)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/),
});

/** Cierre de un ping desde el panel: GG o cancelación. */
export const closePingSchema = z.object({ status: z.enum(['CLOSED', 'CANCELLED']) });

/** Formatea el primer error de validación en español para mostrarlo en el panel. */
export function firstIssue(err: z.ZodError): string {
  const i = err.issues[0];
  return i ? `${i.path.join('.') || 'datos'}: ${i.message}` : 'Datos no válidos';
}

// ---------- Membresías ----------

/** Canje de un código; normalizeCode se encarga del formato. */
export const redeemSchema = z.object({ code: z.string().min(8).max(32) });

const days = z.number().int().min(1).max(3650);
const note = z.string().max(200).optional().transform((s) => (s ? cleanUserText(s, 120) : undefined));

/** Cambio manual de Premium desde la administración. */
const paidTier = z.enum(['adept', 'master', 'elder']);

export const adminPlanSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('grant'), days: days.nullable(), tier: paidTier.default('master'), note }), // null: de por vida.
  z.object({ action: z.literal('extend'), days, note }),
  z.object({ action: z.literal('revoke'), note }),
]);

/** Creación de códigos desde la administración. */
export const createCodesSchema = z.object({
  days: days.nullable(),
  tier: paidTier.default('master'),
  maxUses: z.number().int().min(1).max(1000),
  count: z.number().int().min(1).max(50),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
  note,
});

/** Activar o desactivar un código. */
export const codeUpdateSchema = z.object({ disabled: z.boolean() });

/** Compra de un paquete de Premium; los ids salen de premiumPackages(). */
// provider es opcional para que un panel antiguo en caché siga pagando con Mercado Pago.
export const checkoutSchema = z.object({
  packageId: z.enum(['1m', '3m', '12m']),
  tier: paidTier.default('master'),
  provider: z.enum(['mercadopago', 'polar']).default('mercadopago'),
  lang: z.enum(['es', 'en', 'pt']).optional(),
});

// ---------- Puntos ----------

/** Cambio parcial de los ajustes de puntos. strict() rechaza campos desconocidos. */
export const pointsSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    defaultAward: z.number().int().min(0).max(10_000).optional(),
    maxPerActivity: z.number().int().min(1).max(10_000).optional(),
  })
  .strict();

/**
 * Reparto de puntos de una actividad. El tope de 10 000 es solo de formato: el límite real es el
 * maxPerActivity del servidor, que se comprueba en setActivityAward.
 */
export const pointsAwardSchema = z.object({
  entries: z
    .array(z.object({ userId: snowflake, points: z.number().int().min(0).max(10_000) }))
    .max(300),
});

/** Ajustes del reparto de loot. Los límites coinciden con utils/loot.ts (MAX_DEDUCTION_PCT, ROUND_OPTIONS). */
export const lootSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    guildTaxPct: z.number().min(0).max(90).optional(),
    sellerPct: z.number().min(0).max(90).optional(),
    roundTo: z.union([z.literal(1), z.literal(100), z.literal(1000), z.literal(10000), z.literal(100000)]).optional(),
    managerRoleId: snowflake.nullable().optional(),
  })
  .strict();

/** Marcar a un jugador como pagado (o no) en un reparto de loot. */
export const lootPaidSchema = z.object({ userId: snowflake, paid: z.boolean() }).strict();

/** Ajuste manual de puntos (Premium). Los límites coinciden con MAX_ADJUST de utils/points.ts. */
export const pointsAdjustSchema = z.object({
  userId: snowflake,
  points: z.number().int().min(-100_000).max(100_000).refine((n) => n !== 0, 'no puede ser 0'),
  note,
});

/** Temporada del ranking en la query: 'current' o el id de una terminada ("s3"). Lo desconocido es 'current'. */
export const seasonIdSchema = z.string().regex(/^(current|s\d{1,4})$/).catch('current');

/** Cerrar la temporada (POST /points/season): nombre de la nueva y canal donde anunciar el top 3. */
export const newSeasonSchema = z
  .object({
    name: text(60).optional().default(''),
    announceChannelId: snowflake.nullable().optional(),
  })
  .strict();

// ---------- Tickets ----------

const localId = z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/);

const ticketQuestionSchema = z.object({
  id: localId,
  label: text(45).refine((s) => s.length > 0, 'La pregunta necesita título'),
  placeholder: text(100).optional().default(''),
  style: z.enum(['short', 'paragraph']),
  required: z.boolean(),
});

const ticketTypeSchema = z
  .object({
    id: localId,
    name: text(40).refine((s) => s.length > 0, 'El ticket necesita nombre'),
    emoji: z.string().max(64).transform((e) => sanitizeEmoji(e, '🎫')),
    description: text(100).optional().default(''),
    buttonStyle: z.enum(['primary', 'secondary', 'success', 'danger']),
    mode: z.enum(['channel', 'thread']),
    categoryId: optionalSnowflake,
    threadChannelId: optionalSnowflake,
    staffRoleIds: z.array(snowflake).max(10),
    pingStaff: z.boolean(),
    welcome: text(1500).optional().default(''),
    // Discord admite 5 campos por formulario; el reclutamiento usa uno para el personaje y otro
    // para el servidor. Los mismos límites están en handlers/tickets/common.ts.
    questions: z.array(ticketQuestionSchema).max(5),
    recruitment: z.boolean(),
    acceptRoleIds: z.array(snowflake).max(10),
    removeRoleIds: z.array(snowflake).max(10),
    setNickname: z.boolean(),
  })
  .refine((t) => !t.recruitment || t.questions.length <= 3, 'Un ticket de reclutamiento admite 3 preguntas como máximo');

const ticketPanelSchema = z.object({
  id: localId,
  channelId: snowflake,
  title: text(100).refine((s) => s.length > 0, 'El panel necesita título'),
  description: text(1500).optional().default(''),
  typeIds: z.array(localId).min(1, 'El panel necesita al menos un tipo de ticket').max(10),
});

/** Configuración completa de los tickets (PUT /tickets). Los límites del plan se comprueban en el servidor. */
export const ticketsSchema = z.object({
  logChannelId: optionalSnowflake,
  albionServer: z.enum(['americas', 'europe', 'asia', 'ask']),
  dmUser: z.boolean(),
  types: z.array(ticketTypeSchema).max(10),
  panels: z.array(ticketPanelSchema).max(5),
});

// ---------- Vínculo de Albion ----------

const albionId = z.string().regex(/^[A-Za-z0-9_-]{10,40}$/);

/**
 * Ajustes del vínculo de Albion (PUT /albion/settings). El nombre y las siglas de cada gremio o
 * alianza no se aceptan del navegador: los pone el servidor consultando la API de Albion. El
 * límite de reglas del plan se comprueba en el servidor.
 */
export const albionSettingsSchema = z
  .object({
    enabled: z.boolean(),
    server: z.enum(['americas', 'europe', 'asia']),
    requireApproval: z.boolean(),
    officerRoleId: optionalSnowflake,
    logChannelId: optionalSnowflake,
    linkedRoleId: optionalSnowflake,
    setNickname: z.boolean(),
    rules: z
      .array(z.object({ id: localId, kind: z.enum(['guild', 'alliance']), albionId, roleId: snowflake }).strict())
      .max(10),
  })
  .strict();

/** Búsqueda de gremios de Albion desde el panel (query de GET /albion/guilds). */
export const albionGuildSearchSchema = z.object({
  server: z.enum(['americas', 'europe', 'asia']),
  q: z.string().trim().min(2).max(40),
});

/** Revisión manual de roles; confirmRemovals quita también una retirada retenida por ser masiva. */
export const albionSyncSchema = z.object({ confirmRemovals: z.boolean().optional().default(false) }).strict();

/**
 * Ajustes del feed del killboard (PUT /killfeed). El nombre de cada gremio lo pone el servidor con
 * la API de Albion; los límites del plan se comprueban en el servidor.
 */
export const killfeedSchema = z
  .object({
    enabled: z.boolean(),
    channelId: optionalSnowflake,
    deathsChannelId: optionalSnowflake,
    mode: z.enum(['all', 'kills', 'deaths']),
    minFame: z.number().int().min(0).max(1_000_000_000),
    minIp: z.number().int().min(0).max(2500),
    minValue: z.number().int().min(0).max(1_000_000_000_000),
    highlightValue: z.number().int().min(0).max(1_000_000_000_000),
    highlightRoleId: optionalSnowflake,
    battleMinEvents: z.number().int().min(0).max(100),
    weeklySummary: z.boolean(),
    guildIds: z.array(albionId).max(5),
    linkedOnly: z.boolean(),
    includeLinked: z.boolean(),
  })
  .strict();

/** Cambio parcial de los ajustes del regear. */
export const regearSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    channelId: snowflake.nullable().optional(),
    managerRoleId: snowflake.nullable().optional(),
    windowHours: z.number().int().min(1).max(168).optional(),
    requireRoster: z.boolean().optional(),
  })
  .strict();

/** Cambio de estado de una solicitud de regear desde el panel. */
export const regearStatusSchema = z
  .object({
    status: z.enum(['approved', 'rejected', 'delivered']),
    reason: text(200).optional(),
    /** Al entregar: plata que se abona al banco del jugador en vez de entregar el equipo (Premium). */
    silver: z.number().int().min(1).max(100_000_000_000).optional(),
  })
  .strict();

/** Ajustes del banco del gremio. */
export const bankSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    bankerRoleId: snowflake.nullable().optional(),
    channelId: snowflake.nullable().optional(),
  })
  .strict();

/**
 * Movimiento manual del banco: depósito a la plata de un miembro, ajuste de su plata (con signo),
 * loot (con signo; se paga con items) o ingreso/gasto de la tesorería (con signo). El máximo coincide con MAX_AMOUNT de utils/bank.ts.
 */
export const bankMoveSchema = z
  .object({
    kind: z.enum(['deposit', 'adjust', 'loot', 'treasury']),
    userId: snowflake.optional(),
    amount: z.number().int().min(-100_000_000_000).max(100_000_000_000).refine((n) => n !== 0, 'no puede ser 0'),
    note: text(120).optional(),
  })
  .strict()
  .refine((b) => b.kind === 'treasury' || b.userId, 'Elige un miembro');

/** Pagar o rechazar una solicitud de retiro. */
export const bankWithdrawalSchema = z
  .object({
    action: z.enum(['paid', 'rejected']),
    reason: text(200).optional(),
  })
  .strict();
