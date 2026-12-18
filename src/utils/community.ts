/**
 * Comunidad: enlace al servidor de soporte, mensaje de bienvenida al añadir el bot y la prueba de
 * Premium por unirse al servidor de soporte.
 *
 * Variables de entorno:
 *   SUPPORT_INVITE_URL  invitación al servidor de soporte (por defecto, la de MassUp)
 *   SUPPORT_GUILD_ID    id del servidor de soporte, para comprobar quién es miembro (por defecto, GUILD_ID)
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  Client,
  EmbedBuilder,
  Guild,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import { GuildConfig } from '../types/ping';
import { ConfigManager } from './configManager';
import { MembershipError, startTrial, TRIAL_DAYS, TRIAL_TIER, trialBlocker } from './memberships';
import { botBrandName, TIER_INFO, tierLabel } from './plans';
import { UI_COLORS } from './ui';
import { Lang, t } from './i18n';

const DEFAULT_SUPPORT_INVITE = 'https://discord.gg/PwePmR8gak';
/** customId del botón que activa la prueba de Premium. */
export const TRIAL_BUTTON = 'cm_trial';

/** Invitación al servidor de soporte. */
export function supportInviteUrl(): string {
  const url = process.env.SUPPORT_INVITE_URL?.trim();
  return url && /^https:\/\/(discord\.gg|discord\.com\/invite)\//.test(url) ? url : DEFAULT_SUPPORT_INVITE;
}

/** Id del servidor de soporte, o null si no hay ninguno configurado. */
export function supportGuildId(): string | null {
  const id = (process.env.SUPPORT_GUILD_ID || process.env.GUILD_ID || '').trim();
  return /^\d{15,25}$/.test(id) ? id : null;
}

/** Botón con enlace al servidor de soporte. */
export function supportButton(label = 'Servidor de soporte'): ButtonBuilder {
  return new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(supportInviteUrl()).setLabel(label).setEmoji('💬');
}

/** Botón que activa la prueba de Premium de 7 días. */
export function trialButton(lang: Lang = 'es'): ButtonBuilder {
  return new ButtonBuilder()
    .setCustomId(TRIAL_BUTTON)
    .setStyle(ButtonStyle.Success)
    .setLabel(t(lang, `Probar ${TIER_INFO[TRIAL_TIER].name} ${TRIAL_DAYS} días`, `Testar ${TIER_INFO[TRIAL_TIER].name} ${TRIAL_DAYS} dias`))
    .setEmoji('🎁');
}

/** Texto corto para los errores: dónde pedir ayuda. */
export function supportHint(): string {
  return `Si sigue pasando, avísanos en el servidor de soporte: ${supportInviteUrl()}`;
}

/**
 * Si un usuario es miembro del servidor de soporte. Sin servidor de soporte configurado o si el bot
 * no está en él, devuelve null (no se puede comprobar).
 */
export async function isSupportMember(client: Client, userId: string): Promise<boolean | null> {
  const id = supportGuildId();
  const guild = id ? client.guilds.cache.get(id) : undefined;
  if (!guild) return null;
  const member = await guild.members.fetch(userId).catch(() => null);
  return Boolean(member);
}

// ---------- Bienvenida ----------

/** Embed de bienvenida al añadir el bot a un servidor. */
export function welcomeEmbed(panelUrl: string | null, lang: Lang = 'es'): EmbedBuilder {
  const name = botBrandName();
  if (lang === 'pt') {
    return new EmbedBuilder()
      .setColor(UI_COLORS.brand)
      .setTitle(`👋 Valeu por adicionar o ${name}!`)
      .setDescription(
        [
          'Deixe tudo pronto em poucos minutos:',
          '',
          `**1.** ${panelUrl ? 'Clique em **Abrir o painel** ou escreva \`/panel\`' : 'Escreva \`/panel\`'} (precisa de *Gerenciar servidor*): o guia de **Primeiros passos** deixa Callers, canal e avisos prontos em 5 missões rápidas.`,
          '**2.** Teste um ping com `/ping`: sua galera entra na função direto pela mensagem.',
          '**3.** Ative o que servir: killboard, regear, tickets, vínculos do Albion ou rotas com `/ruta`.',
          '',
          '🇧🇷 O bot já responde em **português** neste servidor. Para mudar, use `/idioma`.',
          `💬 **Dúvidas?** No servidor de suporte a gente te ajuda, e as novidades saem lá primeiro.`,
          `🎁 **Teste ${tierLabel(TRIAL_TIER)} por ${TRIAL_DAYS} dias grátis:** entre no servidor de suporte e clique no botão abaixo.`,
        ].join('\n')
      )
      .setFooter({ text: `${name} · use /plan para ver o que cada plano inclui` });
  }
  return new EmbedBuilder()
    .setColor(UI_COLORS.brand)
    .setTitle(`👋 ¡Gracias por añadir ${name}!`)
    .setDescription(
      [
        'Así lo dejas listo en un par de minutos:',
        '',
        `**1.** ${panelUrl ? 'Pulsa **Abrir el panel** o escribe \`/panel\`' : 'Escribe \`/panel\`'} (necesitas *Gestionar servidor*): la guía de **Primeros pasos** te deja Callers, canal y avisos listos en 5 misiones rápidas.`,
        '**2.** Prueba un ping con `/ping`: tu gente se anota en su rol desde el mensaje.',
        '**3.** Activa lo que te sirva: killboard, regear, tickets, vínculos de Albion o rutas con `/ruta`.',
        '',
        `💬 **¿Dudas?** En el servidor de soporte te ayudamos, y ahí salen las novedades antes que en ningún sitio.`,
        `📣 **Novedades en tu servidor:** en el servidor de soporte, entra en \`#novedades\` y pulsa **Seguir**. Cada novedad llegará sola a un canal tuyo.`,
        `🎁 **Prueba ${tierLabel(TRIAL_TIER)} ${TRIAL_DAYS} días gratis:** únete al servidor de soporte y pulsa el botón de abajo.`,
        '-# 🇧🇷 Bot também em português: `/idioma`',
      ].join('\n')
    )
    .setFooter({ text: `${name} · usa /plan para ver qué incluye cada plan` });
}

/** Botones de la bienvenida: panel, soporte y prueba de Premium. */
export function welcomeButtons(panelUrl: string | null, lang: Lang = 'es') {
  const row = new ActionRowBuilder<ButtonBuilder>();
  if (panelUrl) row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(panelUrl).setLabel(t(lang, 'Abrir el panel', 'Abrir o painel')).setEmoji('🖥️'));
  row.addComponents(supportButton(t(lang, 'Servidor de soporte', 'Servidor de suporte')), trialButton(lang));
  return [row];
}

/**
 * Envía la bienvenida al añadir el bot: en el canal de sistema del servidor si el bot puede
 * escribir ahí y, si no, por privado al dueño. Si nada funciona, no hace nada.
 */
export async function sendWelcome(guild: Guild, panelUrl: string | null, lang: Lang = 'es'): Promise<void> {
  const payload = { embeds: [welcomeEmbed(panelUrl, lang)], components: welcomeButtons(panelUrl, lang), allowedMentions: { parse: [] as [] } };
  const me = guild.members.me;
  const system = guild.systemChannel;
  if (system && system.type === ChannelType.GuildText && me && system.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    const ok = await system.send(payload).then(
      () => true,
      () => false
    );
    if (ok) return;
  }
  const owner = await guild.fetchOwner().catch(() => null);
  await owner?.send(payload).catch(() => undefined);
}

// ---------- Prueba de Premium ----------

/**
 * Botón «Probar Premium»: comprueba que quien lo pulsa gestiona el servidor y está en el servidor
 * de soporte, y activa la prueba. Pulsado por privado (bienvenida enviada al dueño) no sabe a qué
 * servidor aplicarla, así que explica cómo hacerlo desde /plan.
 */
export async function handleTrialButton(interaction: ButtonInteraction): Promise<void> {
  const reply = (content: string, withSupport = false) =>
    interaction.reply({
      content,
      components: withSupport ? [new ActionRowBuilder<ButtonBuilder>().addComponents(supportButton('Unirme al servidor de soporte'))] : [],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });

  if (!interaction.inGuild()) {
    return void (await reply('Pulsa el botón desde tu servidor: escribe `/plan` allí y usa **Probar ${TIER_INFO[TRIAL_TIER].name}**.'));
  }
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    return void (await reply('⛔ Solo quien tiene **Gestionar servidor** puede activar la prueba.'));
  }
  const config: GuildConfig = ConfigManager.getConfig(interaction.guildId);
  const blocker = trialBlocker(config, interaction.user.id);
  if (blocker) return void (await reply(`ℹ️ ${blocker}`));

  const member = await isSupportMember(interaction.client, interaction.user.id);
  if (member === null) return void (await reply('La prueba no está disponible ahora mismo. Inténtalo más tarde.'));
  if (!member) {
    return void (await reply(`🎁 Para activar la prueba de **${TRIAL_DAYS} días de ${tierLabel(TRIAL_TIER)}**, únete primero al servidor de soporte y vuelve a pulsar el botón.`, true));
  }
  try {
    const until = startTrial(config, interaction.user.id);
    await reply(
      `✅ **Prueba de ${tierLabel(TRIAL_TIER)} activada** hasta <t:${Math.floor(until / 1000)}:D>. ¡Gracias por unirte a la comunidad!\n` +
        '-# Mira todo lo que incluye con `/plan`. Al terminar, el servidor vuelve a Gratis sin perder nada de lo configurado.'
    );
  } catch (err) {
    if (err instanceof MembershipError) return void (await reply(`ℹ️ ${err.message}`));
    throw err;
  }
}

/** Invitación para añadir el bot a otro servidor, con los mismos permisos que la del panel. */
export function botInviteUrl(clientId: string): string {
  return `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=395539893264&integration_type=0&scope=bot+applications.commands`;
}
