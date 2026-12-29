/** Datos de un servidor tal como los recibe el panel. */
import { ChannelType, Guild, PermissionFlagsBits } from 'discord.js';
import { missingPingPermissions } from '../utils/pingChannel';
import { ConfigManager } from '../utils/configManager';
import {
  getEffectiveTier,
  getLimits,
  hasActiveSubscription,
  hasTimedPremium,
  isContentLocked,
  PAID_TIERS,
  PLAN_LIMITS,
  premiumEndsAt,
  premiumPackages,
  premiumStoreUrl,
  timedTier,
} from '../utils/plans';
import { getHistory, tierChangePreview, TRIAL_DAYS, trialBlocker } from '../utils/memberships';
import { supportInviteUrl } from '../utils/community';
import { splitRoleLabel } from '../utils/ui';
import { partyJoined, partyMax } from '../utils/party';
import { GuildConfig } from '../types/ping';
import { alertChannelIssues, type AlertGuildLike, alertSettings } from '../utils/guildAlerts';
import { callerPanelSettings } from '../utils/callerPanel';
import { ticketPermissionIssues, ticketSettings } from '../handlers/ticketHandler';
import { openTickets, ticketNumber } from '../utils/tickets';
import { paymentMethods } from './paymentMethods';

// Todo lo que necesita el panel de un servidor en una sola respuesta. Casi todas las rutas de
// escritura devuelven esto mismo para que el panel se actualice sin otra petición.
export const serializeGuild = (guild: Guild, config: GuildConfig) => {
  const tier = getEffectiveTier(config);
  const limits = getLimits(config);
  const me = guild.members.me;
  const roles = [...guild.roles.cache.values()]
    .filter((r) => r.id !== guild.id && !r.managed)
    .sort((a, b) => b.position - a.position)
    .map((r) => ({ id: r.id, name: r.name, color: r.hexColor, mentionable: r.mentionable }));
  const channels = [...guild.channels.cache.values()]
    .filter((c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
    .sort((a, b) => ('position' in a && 'position' in b ? a.position - b.position : 0))
    .map((c) => ({
      id: c.id,
      name: c.name,
      botCanSend: Boolean(me && c.permissionsFor(me)?.has(PermissionFlagsBits.SendMessages)),
      // Permisos que le faltan al bot para publicar pings ahí (banner y embed); vacío si puede.
      pingMissing: missingPingPermissions(c, me),
    }));
  const categories = [...guild.channels.cache.values()]
    .filter((c) => c.type === ChannelType.GuildCategory)
    .map((c) => ({ id: c.id, name: c.name }));
  const pings = Object.values(ConfigManager.getActivePings(guild.id))
    .filter((p) => p.status === 'OPEN' || p.status === 'IN_PROGRESS')
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) => ({
      id: p.id,
      title: p.title,
      contentName: p.contentName,
      status: p.status,
      callerName: p.callerName,
      startTimeUnix: p.startTimeUnix,
      channelId: p.channelId,
      url: `https://discord.com/channels/${guild.id}/${p.channelId}/${p.messageId}`,
      joined: partyJoined(p),
      max: partyMax(p.roles, p.partySize) ?? 0,
      contentEmoji: config.contentTypes.find((c) => c.id === p.contentTypeId)?.emoji ?? '⚔️',
      zone: p.departureLocation,
      gearTier: p.gearTier,
      mount: p.mountRequired,
      callerAvatar: p.callerAvatarUrl ?? null,
      threadUrl: p.threadId ? `https://discord.com/channels/${guild.id}/${p.threadId}` : null,
      hasVoice: Boolean(p.voiceChannelId),
      roles: p.roles.map((r) => ({
        id: r.id,
        emoji: r.emoji,
        label: r.label,
        max: r.maxSlots,
        players: (p.roster[r.id] ?? []).map((u) => u.displayName || u.username),
      })),
      bench: p.bench.map((u) => u.displayName || u.username),
      absent: p.absent.length,
    }));

  return {
    guild: { id: guild.id, name: guild.name, icon: guild.iconURL({ extension: 'png', size: 128 }) },
    plan: {
      tier,
      limits,
      allLimits: PLAN_LIMITS,
      // Plan del Premium por tiempo (códigos, pagos, prueba); el de la suscripción de Discord es siempre Maestro.
      timedTier: hasTimedPremium(config) ? timedTier(config) : null,
      premiumUntil: config.premiumUntil ?? null,
      endsAt: premiumEndsAt(config) ?? null,
      timed: hasTimedPremium(config) ? { source: config.premiumSource ?? 'manual', until: config.premiumUntil ?? null } : null,
      subscription: hasActiveSubscription(config) ? { endsAt: config.subscription!.endsAt ?? null } : null,
      storeUrl: premiumStoreUrl(),
      // La prueba por unirse al soporte; si el usuario ya usó una en otro servidor, lo dice al activarla.
      trial: { available: trialBlocker(config) === null, days: TRIAL_DAYS, supportUrl: supportInviteUrl() },
      // Pasarelas activas: Mercado Pago para Colombia (COP) y Polar para el resto (USD).
      payments: paymentMethods().length
        ? {
            test: paymentMethods().some((m) => m.test),
            methods: paymentMethods(),
            // Paquetes por plan de pago, y lo que valdrían los días que quedan si se cambia de plan.
            tiers: PAID_TIERS.map((t) => ({
              tier: t,
              packages: premiumPackages(t).map(({ id, label, days, priceCop, priceUsd }) => ({ id, label, days, priceCop, priceUsd })),
              change: tierChangePreview(config, t),
            })),
          }
        : null,
      history: getHistory({ guildId: guild.id, limit: 15 }).map(({ at, type, days, until, code, tier }) => ({
        tier,
        at,
        type,
        days,
        until,
        code: code ? `${code.slice(0, 5)}••••-${code.slice(-4)}` : undefined, // Enmascarado: lo ven todos los admins del servidor.
      })),
    },
    settings: {
      callerRoleId: config.callerRoleId ?? null,
      defaultPingRoleId: config.defaultPingRoleId ?? null,
      pingTargetChannelId: config.pingTargetChannelId ?? null,
      voiceCategoryId: config.voiceCategoryId ?? null,
      // Rol de cada contenido o 'everyone' / 'here' si avisa a todos.
      pingRoles: { ...config.pingRoles, ...(config.pingMentions ?? {}) },
      alerts: (() => {
        const a = alertSettings(config);
        return {
          ...a,
          roleId: a.roleId ?? null,
          launcherRoleId: a.launcherRoleId ?? null,
          channelId: a.channelId ?? null,
          presets: a.presets.map((p) => ({ ...p, emoji: p.emoji ?? null, roleId: p.roleId ?? null, channelId: p.channelId ?? null })),
          // Canales configurados donde el bot ya no puede publicar (borrados o sin permisos).
          channelIssues: alertChannelIssues(guild as unknown as AlertGuildLike, config),
        };
      })(),
    },
    branding: {
      guildName: config.guildName,
      guildTag: config.guildTag,
      motto: config.motto,
      color: `#${config.colors.embedHex.toString(16).padStart(6, '0').toUpperCase()}`,
      customLogo: Boolean(config.customLogo),
    },
    contents: config.contentTypes.map((c) => ({
      ...c,
      locked: isContentLocked(config, c.id),
      pingRoleId: config.pingMentions?.[c.id] ?? config.pingRoles[c.id] ?? null,
      roles: c.roles.map((r) => {
        const { name, weapons } = splitRoleLabel(r.label);
        return { id: r.id, name, weapons: weapons ?? '', emoji: r.emoji, maxSlots: r.maxSlots, description: r.description ?? '', build: r.build ?? {}, enchant: r.enchant ?? {}, swaps: r.swaps ?? [] };
      }),
    })),
    discord: { roles, channels, categories },
    callerPanel: (() => {
      const p = callerPanelSettings(config);
      return {
        title: p.title,
        description: p.description,
        showContents: p.showContents,
        createLabel: p.createLabel,
        alertLabel: p.alertLabel,
        showAlertButton: p.showAlertButton,
        showPanelLink: p.showPanelLink,
        color: p.color ?? null,
        imageUrl: p.imageUrl ?? null,
        createEmoji: p.createEmoji ?? null,
        alertEmoji: p.alertEmoji ?? null,
        posted: (p.posted ?? []).map((x) => ({
          messageId: x.messageId,
          channelId: x.channelId,
          url: `https://discord.com/channels/${guild.id}/${x.channelId}/${x.messageId}`,
        })),
      };
    })(),
    pings,
    tickets: serializeTickets(guild, config),
  };
};

// Tickets: ajustes, tipos, paneles, tickets abiertos y avisos de permisos del bot.
const serializeTickets = (guild: Guild, config: GuildConfig) => {
  const t = ticketSettings(config);
  return {
    logChannelId: t.logChannelId ?? null,
    albionServer: t.albionServer,
    dmUser: t.dmUser,
    types: t.types.map((x) => ({ ...x, categoryId: x.categoryId ?? null, threadChannelId: x.threadChannelId ?? null })),
    panels: t.panels.map((p) => ({
      id: p.id,
      channelId: p.channelId,
      title: p.title,
      description: p.description,
      typeIds: p.typeIds,
      url: p.messageId ? `https://discord.com/channels/${guild.id}/${p.channelId}/${p.messageId}` : null,
    })),
    open: openTickets(guild.id).map((x) => ({
      id: x.id,
      number: ticketNumber(x.number),
      typeName: x.typeName,
      userName: x.userName,
      createdAt: x.createdAt,
      claimed: Boolean(x.claimedBy),
      character: x.albion?.name ?? null,
      url: `https://discord.com/channels/${guild.id}/${x.channelId}`,
    })),
    issues: ticketPermissionIssues(guild, t),
  };
};
