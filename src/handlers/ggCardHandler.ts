/**
 * Botón "📸 Tarjeta del GG": genera la tarjeta de una salida terminada (utils/ggCard.ts) y la
 * publica en el canal del ping, con botones para añadir el bot y para el servidor de soporte.
 * Pueden pedirla el Caller, un oficial con Gestionar canales o cualquiera que fue a la salida.
 */
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import { ActivePing, GuildConfig } from '../types/ping';
import { getLink } from '../utils/albionLinks';
import { botInviteUrl, supportButton } from '../utils/community';
import { ConfigManager } from '../utils/configManager';
import { eventsForPing, generateGgCard, GG_CARD_PREFIX, ggCardData, pingWindow } from '../utils/ggCard';

export { GG_CARD_PREFIX, ggCardButton } from '../utils/ggCard';
import { statsBetween } from '../utils/killStats';
import { botBrandName, brandForRender } from '../utils/plans';
import { getActivityAward, participantsOf } from '../utils/points';
import { takeCooldown } from '../utils/security';

/** Una tarjeta por salida cada 2 minutos, para que no se llene el canal. */
const CARD_COOLDOWN_MS = 2 * 60 * 1000;

function canRequestCard(interaction: ButtonInteraction, ping: ActivePing): boolean {
  if (interaction.user.id === ping.callerId) return true;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) return true;
  return participantsOf(ping).some((p) => p.userId === interaction.user.id);
}

/** Atiende el botón ggc:<pingId>. */
export async function handleGgCardButton(interaction: ButtonInteraction, config: GuildConfig) {
  const pingId = interaction.customId.slice(GG_CARD_PREFIX.length);
  const ping = ConfigManager.getPing(config.guildId, pingId);
  const ephemeral = { flags: MessageFlags.Ephemeral } as const;
  if (!ping || ping.status !== 'CLOSED') {
    await interaction.reply({ content: '⚠️ Esta salida ya no está guardada o no terminó con GG.', ...ephemeral });
    return;
  }
  if (!canRequestCard(interaction, ping)) {
    await interaction.reply({ content: '⛔ La tarjeta la pueden pedir el Caller, un oficial o quien fue a la salida.', ...ephemeral });
    return;
  }
  const wait = takeCooldown(`ggcard:${config.guildId}:${ping.id}`, CARD_COOLDOWN_MS);
  if (wait) {
    await interaction.reply({ content: `⏳ La tarjeta de esta salida se acaba de publicar. Prueba otra vez en ${wait} s.`, ...ephemeral });
    return;
  }
  await interaction.deferReply(ephemeral);

  const { from, to } = pingWindow(ping);
  const linked = participantsOf(ping)
    .map((p) => getLink(config.guildId, p.userId))
    .filter((l) => l?.status === 'verified')
    .map((l) => l!.name);
  const events = eventsForPing(statsBetween(config.guildId, from, to), linked);
  const data = ggCardData(config, ping, events, getActivityAward(config.guildId, ping.id), botBrandName());
  const png = await generateGgCard(data, brandForRender(config));

  const buttons = [supportButton('Soporte')];
  const clientId = interaction.client.user?.id;
  if (clientId) {
    buttons.unshift(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(botInviteUrl(clientId)).setLabel(`Añade ${botBrandName()} a tu servidor`).setEmoji('➕'));
  }

  const channel = (await interaction.client.channels.fetch(ping.channelId).catch(() => null)) ?? interaction.channel;
  if (!channel || !channel.isSendable()) {
    await interaction.editReply('❌ No encuentro el canal del ping para publicar la tarjeta.');
    return;
  }
  const sent = await channel
    .send({
      content: `🏆 **¡GG!** ${ping.title} · ${data.players} jugador${data.players === 1 ? '' : 'es'}`,
      files: [new AttachmentBuilder(png, { name: `gg-${ping.id}.png` })],
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)],
      allowedMentions: { parse: [] },
    })
    .catch(() => null);
  if (!sent) {
    await interaction.editReply(`❌ No pude publicar en <#${ping.channelId}>: revisa que el bot pueda enviar mensajes y adjuntar archivos ahí.`);
    return;
  }
  await interaction.editReply({
    content: `✅ Tarjeta publicada: ${sent.url}\nDescárgala y compártela donde quieras.${data.combat ? '' : '\n-# Sin kills: activa el killboard en el panel para que salgan en la tarjeta.'}`,
  });
}
