/**
 * Lo que hacen los jugadores en un ping publicado: botones (ping_btn_*), elegir rol
 * (ping_role_select:*) y formularios (Arma/IP y los del asistente y versiones anteriores).
 */
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonInteraction,
  ModalBuilder,
  ModalSubmitInteraction,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
  StringSelectMenuInteraction,
} from 'discord.js';
import { DraftPingSession, GuildConfig } from '../../types/ping';
import { ConfigManager } from '../../utils/configManager';
import { buildWizardStepMessage } from '../../utils/panelBuilder';
import { generateBuildCard } from '../../utils/buildCard';
import { cleanPlayerText, COOLDOWNS, takeCooldown } from '../../utils/security';
import { canCreatePings } from '../../utils/permissions';
import { movedToPanelReply } from '../../utils/panelLink';
import { joinGoesToBench } from '../../utils/party';
import { NO_CALLER_PERMS, getOrInitDraft, isPingFinished, refreshActivePingMessage, removeUserFromPing } from './shared';
import { callerPanel, canCommandPing } from './mando';

// Botones del ping publicado: Arma/IP, Bajarme, Builds y, en pings antiguos, el Mando.
export async function handlePingActionButtons(interaction: ButtonInteraction, config: GuildConfig, displayName: string) {
  const [action, pingId] = interaction.customId.split(':');
  const ping = ConfigManager.getPing(config.guildId, pingId);

  if (!ping) {
    await interaction.reply({ content: '⚠️ Este ping ya no está activo.', flags: MessageFlags.Ephemeral });
    return;
  }

  if (action === 'ping_btn_builds') {
    if (takeCooldown(`builds:${interaction.user.id}`, 3000) > 0) {
      await interaction.reply({ content: '⏳ Un momento…', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const card = await generateBuildCard(ping.title, ping.roles).catch(() => null);
    await interaction.editReply(
      card
        ? { files: [new AttachmentBuilder(card, { name: 'builds.png' })] }
        : { content: 'Esta salida no tiene builds definidas.' }
    );
    return;
  }

  // Botón de los pings publicados antes de que el Mando pasara a ser privado.
  if (action === 'ping_btn_caller') {
    if (!canCommandPing(interaction, ping)) {
      await interaction.reply({
        content: `⛔ Solo el Caller (<@${ping.callerId}>) o un Oficial puede tocar esto.`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return;
    }
    await interaction.reply({ ...callerPanel(config, ping), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return;
  }

  if (isPingFinished(ping)) {
    await interaction.reply({ content: '🔒 Esta salida ya terminó.', flags: MessageFlags.Ephemeral });
    return;
  }

  if ((action === 'ping_btn_flex' || action === 'ping_btn_leave') && takeCooldown(`roster:${interaction.user.id}`, COOLDOWNS.rosterAction) > 0) {
    await interaction.reply({ content: '⏳ Despacio, vuelve a intentarlo en un segundo.', flags: MessageFlags.Ephemeral });
    return;
  }

  if (action === 'ping_btn_flex') {
    const prevWeapon = removeUserFromPing(ping, interaction.user.id);
    ping.bench.push({
      userId: interaction.user.id,
      username: interaction.user.username,
      displayName,
      joinedAt: Date.now(),
      customWeapon: prevWeapon || 'Flex / Cualquier Rol',
    });
    ConfigManager.savePing(config.guildId, ping);
    await refreshActivePingMessage(interaction, config, ping);
    return;
  }

  if (action === 'ping_btn_leave') {
    removeUserFromPing(ping, interaction.user.id);
    ping.absent.push({
      userId: interaction.user.id,
      username: interaction.user.username,
      displayName,
      joinedAt: Date.now(),
    });
    ConfigManager.savePing(config.guildId, ping);
    await refreshActivePingMessage(interaction, config, ping);
    return;
  }

  if (action === 'ping_btn_weapon') {
    const modal = new ModalBuilder().setCustomId(`ping_modal_weapon:${ping.id}`).setTitle('Arma e IP');
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('input_weapon_note')
          .setLabel('¿Qué arma e IP llevas?')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('Ej: Maza íncubo 1500 IP / Santificador 8.2')
          .setMaxLength(45)
          .setRequired(true)
      )
    );
    await interaction.showModal(modal);
  }
}

/** Menú ping_role_select:<ping> del ping publicado: el jugador elige su rol (o va a la banca si está lleno). */
export async function handlePingRoleSelect(interaction: StringSelectMenuInteraction, config: GuildConfig, displayName: string) {
  const { customId, values } = interaction;
  if (takeCooldown(`roster:${interaction.user.id}`, COOLDOWNS.rosterAction) > 0) {
    await interaction.reply({ content: '⏳ Despacio, vuelve a intentarlo en un segundo.', flags: MessageFlags.Ephemeral });
    return;
  }
  const pingId = customId.split(':')[1];
  const ping = ConfigManager.getPing(config.guildId, pingId);
  if (!ping || isPingFinished(ping)) {
    await interaction.reply({ content: '⚠️ Este ping ya no está activo.', flags: MessageFlags.Ephemeral });
    return;
  }
  const selectedRoleId = values[0];
  const roleObj = ping.roles.find((r) => r.id === selectedRoleId);
  if (!roleObj) {
    await interaction.reply({ content: '⚠️ Rol inválido.', flags: MessageFlags.Ephemeral });
    return;
  }

  const prevWeapon = removeUserFromPing(ping, interaction.user.id);
  ping.roster[selectedRoleId] ||= [];
  const currentList = ping.roster[selectedRoleId];
  const isFull = joinGoesToBench(ping, roleObj);
  const entry = {
    userId: interaction.user.id,
    username: interaction.user.username,
    displayName,
    joinedAt: Date.now(),
  };

  if (isFull) {
    // Rol lleno o party completa: va a la banca, con el rol que quería como nota.
    ping.bench.push({
      ...entry,
      customWeapon: prevWeapon ? `${prevWeapon} (Cola: ${roleObj.label})` : `Cola: ${roleObj.label}`,
    });
  } else {
    currentList.push({ ...entry, customWeapon: prevWeapon });
  }

  ConfigManager.savePing(config.guildId, ping);
  await refreshActivePingMessage(interaction, config, ping);
  return;
}

// Formularios: detalles del asistente, roles personalizados, Arma/IP y los de versiones anteriores.
export async function handleModalSubmissions(interaction: ModalSubmitInteraction, config: GuildConfig, displayName: string) {
  const { customId } = interaction;

  if (customId.startsWith('compo_')) {
    await interaction.reply({ ...movedToPanelReply(config.guildId), flags: MessageFlags.Ephemeral });
    return;
  }

  const replyWizard = async (draft: DraftPingSession) => {
    if (interaction.isFromMessage()) await interaction.update(buildWizardStepMessage(draft, config, interaction.guild));
    else await interaction.reply({ ...buildWizardStepMessage(draft, config, interaction.guild), flags: MessageFlags.Ephemeral });
  };

  // 1. Formularios del asistente antiguo (detalles y roles del ping): ahora todo sale del contenido
  // en el panel web, así que no se aplica nada y se muestra el asistente actual.
  if (customId === 'wizard_modal_details' || customId === 'wizard_modal_custom_roles') {
    if (!canCreatePings(interaction, config)) {
      await interaction.reply({ content: NO_CALLER_PERMS, flags: MessageFlags.Ephemeral });
      return;
    }
    await replyWizard(getOrInitDraft(config, interaction.user.id, displayName));
    return;
  }

  // 3. Formularios de plantillas de versiones anteriores: ahora se gestionan en el panel web.
  if (customId.startsWith('tpl_modal_')) {
    await interaction.reply({ ...movedToPanelReply(config.guildId), flags: MessageFlags.Ephemeral });
    return;
  }

  // 4. Arma o IP que indica el jugador.
  if (customId.startsWith('ping_modal_weapon:')) {
    const pingId = customId.split(':')[1];
    const weaponNote = cleanPlayerText(interaction.fields.getTextInputValue('input_weapon_note'), 45);
    if (!weaponNote) {
      await interaction.reply({ content: '❌ Escribe tu arma o IP.', flags: MessageFlags.Ephemeral });
      return;
    }
    const ping = ConfigManager.getPing(config.guildId, pingId);

    if (!ping || isPingFinished(ping)) {
      await interaction.reply({ content: '⚠️ Este ping ya no está activo.', flags: MessageFlags.Ephemeral });
      return;
    }

    let found = false;
    for (const list of Object.values(ping.roster)) {
      const entry = list.find((u) => u.userId === interaction.user.id);
      if (entry) {
        entry.customWeapon = weaponNote;
        found = true;
      }
    }
    const benchEntry = ping.bench.find((u) => u.userId === interaction.user.id);
    if (benchEntry) {
      benchEntry.customWeapon = weaponNote;
      found = true;
    }
    if (!found) {
      ping.absent = ping.absent.filter((u) => u.userId !== interaction.user.id);
      ping.bench.push({
        userId: interaction.user.id,
        username: interaction.user.username,
        displayName,
        joinedAt: Date.now(),
        customWeapon: weaponNote,
      });
    }

    ConfigManager.savePing(config.guildId, ping);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await refreshActivePingMessage(interaction, config, ping);
    await interaction.editReply({
      content: found
        ? `🗡️ Tu arma/IP (**${weaponNote}**) quedó registrada en el roster.`
        : `🗡️ Te anoté en **Banca** con **${weaponNote}**. Elige rol en el menú si quieres un puesto fijo.`,
    });
  }
}
