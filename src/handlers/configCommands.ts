/**
 * Comandos de Discord sobre la configuración y el plan del servidor: /panel, /plan, /canjear,
 * /plan-admin y /votar. La configuración en sí se hace en el panel web; aquí solo se enlaza a él.
 */
import { supportButton, trialButton } from '../utils/community';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import { GuildConfig } from '../types/ping';
import { ConfigManager } from '../utils/configManager';
import { grantPremium, MembershipError, redeemCode, revokePremium, TRIAL_DAYS, trialBlocker } from '../utils/memberships';
import { mercadoPagoEnv } from '../payments/mercadopago';
import { payPalEnv } from '../payments/paypal';
import { polarEnv } from '../payments/polar';
import { getEffectiveTier, hasActiveSubscription, hasTimedPremium, PLAN_LIMITS, botBrandName, premiumSkuId } from '../utils/plans';
import { panelButtonRow, panelUrl } from '../utils/panelLink';
import { baseEmbed, fitEmbed } from '../utils/ui';
import { lastVote, VOTE_COOLDOWN_MS, voteLinks } from '../utils/botLists';

/** /panel: responde con el enlace al panel web del servidor. */
export async function handlePanelCommand(interaction: ChatInputCommandInteraction) {
  if (!interaction.inGuild()) return;
  const url = panelUrl(interaction.guildId, 'contenidos');
  if (!url) {
    await interaction.reply({ content: 'El panel web todavía no está activado en este bot.', flags: MessageFlags.Ephemeral });
    return;
  }
  const config = ConfigManager.getConfig(interaction.guildId, interaction.guild?.name);
  const embed = baseEmbed(config, 'Panel web')
    .setTitle('🖥️ Panel de administración')
    .setDescription(
      [
        'Desde el panel configuras todo el bot en este servidor:',
        '',
        '⚔️ **Contenidos, compos y builds** por rol con los ítems del juego',
        '🔔 **A quién avisa** cada contenido y **quién** puede tirar pings',
        '🏆 **Puntos**: ranking, historial y temporadas',
        '📺 **Canal** de pings y **categoría** de las voces',
        '👑 **Pings activos**: verlos y cerrarlos',
        '💎 **Marca y logo** del gremio (Premium)',
        '',
        '-# Entras con tu cuenta de Discord. Necesitas el permiso Gestionar servidor.',
      ].join('\n')
    );
  await interaction.reply({
    embeds: [fitEmbed(embed)],
    components: panelButtonRow(interaction.guildId, 'contenidos'),
    flags: MessageFlags.Ephemeral,
  });
}

// Texto con el estado de la membresía: qué fuentes de Premium tiene y cuándo terminan.
function membershipSummary(config: GuildConfig): string {
  const tier = getEffectiveTier(config);
  if (tier === 'free') return 'Este servidor está en **🆓 Gratis**.';
  const lines: string[] = [];
  if (hasActiveSubscription(config)) {
    const s = config.subscription!;
    lines.push(
      s.endsAt
        ? `💳 Suscripción de Discord cancelada: termina <t:${Math.floor(s.endsAt / 1000)}:D>`
        : '💳 Suscripción de Discord activa (se renueva sola)'
    );
  }
  if (hasTimedPremium(config)) {
    const origin = { code: 'Código canjeado', payment: 'Premium pagado', manual: 'Premium concedido', trial: 'Prueba gratuita' }[config.premiumSource ?? 'manual'];
    lines.push(
      config.premiumUntil
        ? `🎟️ ${origin}: hasta <t:${Math.floor(config.premiumUntil / 1000)}:D>`
        : `🎟️ ${origin}: de por vida`
    );
  }
  return `Este servidor está en **💎 Premium**.\n${lines.join('\n')}`;
}

// Botón nativo de compra del SKU (si está configurado) y enlace al panel.
function planComponents(guildId: string, showBuy: boolean, showTrial: boolean) {
  const row = new ActionRowBuilder<ButtonBuilder>();
  const sku = premiumSkuId();
  if (showBuy && sku) row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Premium).setSKUId(sku));
  const url = panelUrl(guildId, 'plan');
  if (url) {
    const sells = Boolean(mercadoPagoEnv() || payPalEnv() || polarEnv());
    row.addComponents(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setURL(url)
        .setLabel(sells ? 'Comprar Premium' : 'Ver en el panel')
        .setEmoji(sells ? '💎' : '🖥️')
    );
  }
  if (showTrial) row.addComponents(trialButton());
  row.addComponents(supportButton());
  return [row];
}

/** /plan: muestra el plan del servidor, qué incluye cada uno y cómo conseguir Premium. */
export async function handlePlanCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const tier = getEffectiveTier(config);
  const free = PLAN_LIMITS.free;
  const premium = PLAN_LIMITS.premium;

  const embed = baseEmbed(config, 'Planes')
    .setTitle(`💎 Planes de ${botBrandName()}`)
    .setDescription(
      `${membershipSummary(config)}\n\n-# ¿Tienes un código? Canjéalo con \`/canjear\`.` +
        (trialBlocker(config, interaction.user.id) === null ? `\n-# 🎁 Únete al servidor de soporte y prueba Premium ${TRIAL_DAYS} días gratis.` : '')
    )
    .addFields(
      {
        name: tier === 'free' ? '🆓 Gratis · tu plan' : '🆓 Gratis',
        value: [
          `✓ **${free.maxActivePings}** pings abiertos a la vez`,
          `✓ **${free.maxContentTypes}** contenidos`,
          '✓ Roster, banca, voz e hilo',
          '✓ Aviso por rol en cada contenido',
          `✓ Puntos y ranking (top ${free.pointsRankingSize})`,
          '✓ Reparto de loot a partes iguales',
          `✓ Tickets: ${free.maxTicketTypes} tipos y ficha de Albion`,
          `✓ Vincular cuenta de Albion: ${free.albionRoleRules} rol por gremio, revisión cada ${free.albionSyncHours} h`,
          `✓ Killboard de ${free.killfeedGuilds} gremio con tarjeta de la kill (equipo, valor, inventario y daño)`,
          '✓ Regear comprobado en el killboard y con la build',
          '✓ Banco del gremio: saldos, retiros, transferencias y tesorería',
          `✓ Panel de Callers y alertas a tu gusto: textos, botones, tiempos de espera y ${free.maxAlertPresets} alertas guardadas de un clic`,
        ].join('\n'),
        inline: true,
      },
      {
        name: tier === 'premium' ? '💎 Premium · tu plan' : '💎 Premium',
        value: [
          `✓ **${premium.maxActivePings}** pings abiertos a la vez`,
          `✓ **${premium.maxContentTypes}** contenidos`,
          '✓ Marca propia: nombre, siglas, lema y color',
          `✓ Sin "Creado con ${botBrandName()}"`,
          '✓ Temporadas de ranking con su historial y ajustes',
          '✓ Loot: importar el log del loot logger, historial completo y CSV',
          `✓ ${premium.maxTicketTypes} tipos de ticket, gremios anteriores y transcripción HTML`,
          `✓ Roles de Albion: ${premium.albionRoleRules} gremios o alianzas, revisión cada hora`,
          `✓ Killboard de ${premium.killfeedGuilds} gremios: destacados, batallas, resumen semanal y más filtros`,
          '✓ Regear: historial completo, CSV y avisos por privado',
          '✓ Banco: regear pagado en plata, recargo del loot a la tesorería, historial completo y CSV',
          `✓ Panel de Callers con color, imagen y emojis propios; ${premium.maxAlertPresets} alertas guardadas`,
        ].join('\n'),
        inline: true,
      }
    );
  await interaction.reply({
    embeds: [fitEmbed(embed)],
    components: planComponents(config.guildId, tier === 'free' || !hasActiveSubscription(config), trialBlocker(config, interaction.user.id) === null),
    flags: MessageFlags.Ephemeral,
  });
}

/** /canjear: aplica un código de Premium al servidor actual. */
export async function handleRedeemCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ content: '⛔ Necesitas el permiso **Gestionar servidor** para canjear códigos.', flags: MessageFlags.Ephemeral });
    return;
  }
  const code = interaction.options.getString('codigo', true);
  try {
    const { days, until } = redeemCode(code, config, interaction.user.id);
    await interaction.reply({
      content: `✅ **Código canjeado.** ${days === null ? 'Este servidor tiene Premium **de por vida**.' : `Se sumaron **${days} días** de Premium: hasta <t:${Math.floor((until ?? 0) / 1000)}:D>.`}`,
      flags: MessageFlags.Ephemeral,
    });
  } catch (err) {
    if (!(err instanceof MembershipError)) throw err;
    await interaction.reply({ content: `❌ ${err.message}`, flags: MessageFlags.Ephemeral });
  }
}

/**
 * /plan-admin: el dueño del bot (BOT_OWNER_ID) da o quita Premium a cualquier servidor. El comando
 * solo se registra en su servidor, pero el id se comprueba igualmente aquí.
 */
export async function handlePlanAdminCommand(interaction: ChatInputCommandInteraction) {
  const ownerId = process.env.BOT_OWNER_ID;
  if (!ownerId || interaction.user.id !== ownerId) {
    await interaction.reply({ content: '⛔ Solo el dueño del bot puede usar esto.', flags: MessageFlags.Ephemeral });
    return;
  }
  const guildId = interaction.options.getString('servidor', true).trim();
  if (!/^\d{5,25}$/.test(guildId)) {
    await interaction.reply({ content: '❌ ID de servidor inválido.', flags: MessageFlags.Ephemeral });
    return;
  }
  const plan = interaction.options.getString('plan', true) as 'free' | 'premium';
  const days = interaction.options.getInteger('dias');

  const guildName = interaction.client.guilds.cache.get(guildId)?.name;
  const target = ConfigManager.getConfig(guildId, guildName);
  if (plan === 'premium') grantPremium(target, days ?? null, interaction.user.id, '/plan-admin');
  else revokePremium(target, interaction.user.id, '/plan-admin');

  await interaction.reply({
    content: `✅ ${guildName ?? guildId}: plan **${plan}**${
      target.premiumUntil ? ` hasta <t:${Math.floor(target.premiumUntil / 1000)}:D>` : plan === 'premium' ? ' de por vida' : ''
    }.`,
    flags: MessageFlags.Ephemeral,
  });
}

/** /votar: enlaces para votar por el bot en los directorios activos y cuándo se puede volver a votar. */
export async function handleVoteCommand(interaction: ChatInputCommandInteraction) {
  const links = voteLinks(interaction.client.user.id);
  if (links.length === 0) {
    await interaction.reply({ content: 'Las votaciones todavía no están abiertas. ¡Gracias por querer apoyar!', flags: MessageFlags.Ephemeral });
    return;
  }
  const now = Date.now();
  const lines = links.map(({ site, name }) => {
    const last = lastVote(site, interaction.user.id);
    if (last && now - last < VOTE_COOLDOWN_MS) {
      return `✅ **${name}**: ya votaste. Puedes volver a votar <t:${Math.floor((last + VOTE_COOLDOWN_MS) / 1000)}:R>.`;
    }
    return `🗳️ **${name}**: puedes votar ahora.`;
  });
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`🗳️ Vota por ${botBrandName()}`)
    .setDescription(
      `Cada voto ayuda a que más gremios encuentren ${botBrandName()}. Se puede votar cada 12 horas.\n\n${lines.join('\n')}`
    );
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    links.map(({ name, url }) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(`Votar en ${name}`).setURL(url))
  );
  await interaction.reply({ embeds: [embed], components: [row], flags: MessageFlags.Ephemeral });
}
