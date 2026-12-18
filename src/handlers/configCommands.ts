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
import { GuildConfig, PaidTier, PlanTier } from '../types/ping';
import { ConfigManager } from '../utils/configManager';
import { grantPremium, MembershipError, redeemCode, revokePremium, TRIAL_DAYS, TRIAL_TIER, trialBlocker } from '../utils/memberships';
import { mercadoPagoEnv } from '../payments/mercadopago';
import { polarEnv } from '../payments/polar';
import {
  botBrandName,
  fromTier,
  getEffectiveTier,
  hasActiveSubscription,
  hasTimedPremium,
  isPaidTier,
  PLAN_LIMITS,
  premiumPackages,
  premiumSkuId,
  tierLabel,
} from '../utils/plans';
import { panelButtonRow, panelUrl } from '../utils/panelLink';
import { baseEmbed, fitEmbed } from '../utils/ui';
import { lastVote, VOTE_COOLDOWN_MS, voteLinks } from '../utils/botLists';
import { Lang, LANG_NAMES, LANGS, t } from '../utils/i18n';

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
        `💎 **Marca y logo** del gremio (${fromTier('customBranding')})`,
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
  if (tier === 'free') return `Este servidor está en **${tierLabel('free')}** (gratis).`;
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
    const origin = { code: 'Código canjeado', payment: 'Plan pagado', manual: 'Plan concedido', trial: 'Prueba gratuita' }[config.premiumSource ?? 'manual'];
    lines.push(
      config.premiumUntil
        ? `🎟️ ${origin}: hasta <t:${Math.floor(config.premiumUntil / 1000)}:D>`
        : `🎟️ ${origin}: de por vida`
    );
  }
  return `Este servidor está en **${tierLabel(tier)}**.\n${lines.join('\n')}`;
}

// Botón nativo de compra del SKU (si está configurado) y enlace al panel.
function planComponents(guildId: string, showBuy: boolean, showTrial: boolean) {
  const row = new ActionRowBuilder<ButtonBuilder>();
  const sku = premiumSkuId();
  if (showBuy && sku) row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Premium).setSKUId(sku));
  const url = panelUrl(guildId, 'plan');
  if (url) {
    const sells = Boolean(mercadoPagoEnv() || polarEnv());
    row.addComponents(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setURL(url)
        .setLabel(sells ? 'Ver planes y precios' : 'Ver en el panel')
        .setEmoji(sells ? '💎' : '🖥️')
    );
  }
  if (showTrial) row.addComponents(trialButton());
  row.addComponents(supportButton());
  return [row];
}

/** Precio del mes de un plan para /plan: en pesos si se vende con Mercado Pago y en dólares si con Polar. */
function monthPrice(tier: PaidTier): string {
  const p = premiumPackages(tier)[0];
  const parts: string[] = [];
  if (polarEnv()) parts.push(`US$${p.priceUsd.toFixed(2)}`);
  if (mercadoPagoEnv()) parts.push(`$${p.priceCop.toLocaleString('es-CO')} COP`);
  return parts.length ? ` · ${parts.join(' / ')} al mes` : '';
}

/** /plan: muestra el plan del servidor, qué incluye cada uno y cómo conseguir un plan de pago. */
export async function handlePlanCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const tier = getEffectiveTier(config);
  const free = PLAN_LIMITS.free;
  const adept = PLAN_LIMITS.adept;
  const master = PLAN_LIMITS.master;
  const elder = PLAN_LIMITS.elder;
  const head = (t: PlanTier) => `${tierLabel(t)}${t === tier ? ' · tu plan' : ''}`;

  const embed = baseEmbed(config, 'Planes')
    .setTitle(`💎 Planes de ${botBrandName()}`)
    .setDescription(
      `${membershipSummary(config)}\n\nLo básico siempre es gratis; los planes de pago dan imagen, comodidad y más espacio.\n-# ¿Tienes un código? Canjéalo con \`/canjear\`.` +
        (trialBlocker(config, interaction.user.id) === null ? `\n-# 🎁 Únete al servidor de soporte y prueba ${tierLabel(TRIAL_TIER)} ${TRIAL_DAYS} días gratis.` : '')
    )
    .addFields(
      {
        name: head('free'),
        value: [
          '**Gratis, para siempre**',
          `✓ **${free.maxActivePings}** pings abiertos y **${free.maxContentTypes}** contenidos`,
          '✓ Roster, banca, voz, hilo y aviso por rol',
          `✓ Puntos y ranking (top ${free.pointsRankingSize}) y reparto de loot`,
          `✓ Tickets (${free.maxTicketTypes} tipos) y ficha de Albion`,
          `✓ Vincular Albion: ${free.albionRoleRules} regla de rol, revisión cada ${free.albionSyncHours} h`,
          `✓ Killboard de ${free.killfeedGuilds} gremio con tarjeta de la kill`,
          `✓ Regear comprobado y banco del gremio (${free.historyDays} días de historial)`,
          `✓ Panel de Callers y ${free.maxAlertPresets} alertas guardadas, con su canal`,
        ].join('\n'),
        inline: true,
      },
      {
        name: head('adept'),
        value: [
          `**Todo lo gratis, más:**${monthPrice('adept')}`,
          `✓ Marca propia y sin "Creado con ${botBrandName()}"`,
          `✓ **${adept.maxActivePings}** pings y **${adept.maxContentTypes}** contenidos`,
          `✓ Ranking top ${adept.pointsRankingSize}`,
          '✓ Loot: loot logger, historial y CSV',
          `✓ Regear y banco: ${adept.historyDays} días de historial`,
          `✓ Tickets: ${adept.maxTicketPanels} paneles, ${adept.maxTicketTypes} tipos, HTML y gremios anteriores`,
          `✓ Albion: ${adept.albionRoleRules} reglas, revisión cada ${adept.albionSyncHours} h`,
          `✓ Panel de Callers con estilo propio, ${adept.maxAlertPresets} alertas y canal por tipo`,
        ].join('\n'),
        inline: true,
      },
      {
        name: `${head('master')} ⭐`,
        value: [
          `**Todo lo de Adepto, más:**${monthPrice('master')}`,
          `✓ **${master.maxActivePings}** pings y **${master.maxContentTypes}** contenidos`,
          `✓ Temporadas de ranking (top ${master.pointsRankingSize}) con historial y ajustes`,
          `✓ Killboard de ${master.killfeedGuilds} gremios: destacados, batallas y resumen semanal`,
          '✓ Regear: historial, CSV y avisos por privado',
          '✓ Banco: regear en plata, recargo del loot, historial y CSV',
          `✓ Tickets: ${master.maxTicketPanels} paneles y ${master.maxTicketTypes} tipos`,
          `✓ Albion: ${master.albionRoleRules} reglas, revisión cada hora · ${master.maxAlertPresets} alertas`,
        ].join('\n'),
        inline: true,
      },
      {
        name: head('elder'),
        value: [
          `**Todo lo de Maestro, con los límites más altos:**${monthPrice('elder')}`,
          `✓ **${elder.maxActivePings}** pings y **${elder.maxContentTypes}** contenidos`,
          `✓ Killboard de **${elder.killfeedGuilds}** gremios`,
          `✓ Albion: **${elder.albionRoleRules}** reglas de rol`,
          `✓ Tickets: **${elder.maxTicketPanels}** paneles y **${elder.maxTicketTypes}** tipos`,
          `✓ **${elder.maxAlertPresets}** alertas guardadas`,
          '-# Para gremios grandes y alianzas.',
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
    const { days, until, tier } = redeemCode(code, config, interaction.user.id);
    await interaction.reply({
      content: `✅ **Código canjeado.** ${days === null ? `Este servidor tiene **${tierLabel(tier)}** de por vida.` : `Se sumaron **${days} días** de **${tierLabel(tier)}**: hasta <t:${Math.floor((until ?? 0) / 1000)}:D>.`}`,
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
  const raw = interaction.options.getString('plan', true);
  // 'premium' es el valor de antes de los planes: equivale a Maestro.
  const plan: PlanTier = raw === 'premium' ? 'master' : isPaidTier(raw) ? raw : 'free';
  const days = interaction.options.getInteger('dias');

  const guildName = interaction.client.guilds.cache.get(guildId)?.name;
  const target = ConfigManager.getConfig(guildId, guildName);
  if (plan !== 'free') grantPremium(target, days ?? null, interaction.user.id, '/plan-admin', plan);
  else revokePremium(target, interaction.user.id, '/plan-admin');

  await interaction.reply({
    content: `✅ ${guildName ?? guildId}: plan **${tierLabel(plan)}**${
      target.premiumUntil ? ` hasta <t:${Math.floor(target.premiumUntil / 1000)}:D>` : plan !== 'free' ? ' de por vida' : ''
    }.`,
    flags: MessageFlags.Ephemeral,
  });
}

/** /votar: enlaces para votar por el bot en los directorios activos y cuándo se puede volver a votar. */
/** /idioma: cambia el idioma de las respuestas del bot en el servidor. */
export async function handleLanguageCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const value = interaction.options.getString('idioma', true);
  if (!(LANGS as readonly string[]).includes(value)) {
    await interaction.reply({ content: '❌ Idioma no disponible.', flags: MessageFlags.Ephemeral });
    return;
  }
  config.language = value as Lang;
  ConfigManager.saveConfig(config);
  await interaction.reply({
    content: t(
      config.language,
      `✅ Listo: el bot responde en **${LANG_NAMES.es}** en este servidor. Los pings que ya están publicados cambian al anotarse alguien.\n-# Los contenidos y roles que creaste en el panel no se traducen: edítalos ahí si quieres.`,
      `✅ Pronto: o bot responde em **${LANG_NAMES.pt}** neste servidor. Os pings já publicados mudam quando alguém se inscrever.\n-# Os conteúdos e funções que você criou no painel não são traduzidos: edite-os lá se quiser.`
    ),
    flags: MessageFlags.Ephemeral,
  });
}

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
