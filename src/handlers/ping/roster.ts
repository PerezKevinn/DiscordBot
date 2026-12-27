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
import { noCallerPerms, getOrInitDraft, isPingFinished, refreshActivePingMessage, removeUserFromPing } from './shared';
import { callerPanel, canCommandPing } from './mando';
import { Lang, langOf, t } from '../../utils/i18n';

const notActive = (lang: Lang) => t(lang, '⚠️ Este ping ya no está activo.', '⚠️ Este ping não está mais ativo.');
const slowDown = (lang: Lang) => t(lang, '⏳ Despacio, vuelve a intentarlo en un segundo.', '⏳ Calma, tente de novo em um segundo.');

// Botones del ping publicado: Arma/IP, Bajarme, Builds y, en pings antiguos, el Mando.
export async function handlePingActionButtons(interaction: ButtonInteraction, config: GuildConfig, displayName: string) {
  const [action, pingId] = interaction.customId.split(':');
  const ping = ConfigManager.getPing(config.guildId, pingId);
  const lang = langOf(config);

  if (!ping) {
    await interaction.reply({ content: notActive(lang), flags: MessageFlags.Ephemeral });
    return;
  }

  if (action === 'ping_btn_builds') {
    if (takeCooldown(`builds:${interaction.user.id}`, 3000) > 0) {
      await interaction.reply({ content: t(lang, '⏳ Un momento…', '⏳ Um momento…'), flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const card = await generateBuildCard(ping.title, ping.roles).catch(() => null);
    await interaction.editReply(
      card
        ? { files: [new AttachmentBuilder(card, { name: 'builds.png' })] }
        : { content: t(lang, 'Esta salida no tiene builds definidas.', 'Esta saída não tem builds definidas.') }
    );
    return;
  }

  // Botón de los pings publicados antes de que el Mando pasara a ser privado.
  if (action === 'ping_btn_caller') {
    if (!canCommandPing(interaction, ping)) {
      await interaction.reply({
        content: t(lang, `⛔ Solo el Caller (<@${ping.callerId}>) o un Oficial puede tocar esto.`, `⛔ Só o Caller (<@${ping.callerId}>) ou um Oficial pode mexer nisso.`),
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return;
    }
    await interaction.reply({ ...callerPanel(config, ping), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return;
  }

  if (isPingFinished(ping)) {
    await interaction.reply({ content: t(lang, '🔒 Esta salida ya terminó.', '🔒 Esta saída já terminou.'), flags: MessageFlags.Ephemeral });
    return;
  }

  if ((action === 'ping_btn_flex' || action === 'ping_btn_leave') && takeCooldown(`roster:${interaction.user.id}`, COOLDOWNS.rosterAction) > 0) {
    await interaction.reply({ content: slowDown(lang), flags: MessageFlags.Ephemeral });
    return;
  }

  if (action === 'ping_btn_flex') {
    const prevWeapon = removeUserFromPing(ping, interaction.user.id);
    ping.bench.push({
      userId: interaction.user.id,
      username: interaction.user.username,
      displayName,
      joinedAt: Date.now(),
      customWeapon: prevWeapon || t(lang, 'Flex / Cualquier Rol', 'Flex / Qualquer Função'),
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
    const modal = new ModalBuilder().setCustomId(`ping_modal_weapon:${ping.id}`).setTitle(t(lang, 'Arma e IP', 'Arma e IP'));
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('input_weapon_note')
          .setLabel(t(lang, '¿Qué arma e IP llevas?', 'Qual arma e IP você leva?'))
          .setStyle(TextInputStyle.Short)
          .setPlaceholder(t(lang, 'Ej: Maza íncubo 1500 IP / Santificador 8.2', 'Ex: Maça Íncubo 1500 IP / Santificador 8.2'))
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
  const lang = langOf(config);
  if (takeCooldown(`roster:${interaction.user.id}`, COOLDOWNS.rosterAction) > 0) {
    await interaction.reply({ content: slowDown(lang), flags: MessageFlags.Ephemeral });
    return;
  }
  const pingId = customId.split(':')[1];
  const ping = ConfigManager.getPing(config.guildId, pingId);
  if (!ping || isPingFinished(ping)) {
    await interaction.reply({ content: notActive(lang), flags: MessageFlags.Ephemeral });
    return;
  }
  const selectedRoleId = values[0];
  const roleObj = ping.roles.find((r) => r.id === selectedRoleId);
  if (!roleObj) {
    await interaction.reply({ content: t(lang, '⚠️ Rol inválido.', '⚠️ Função inválida.'), flags: MessageFlags.Ephemeral });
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
      customWeapon: prevWeapon ? `${prevWeapon} (${t(lang, 'Cola', 'Fila')}: ${roleObj.label})` : `${t(lang, 'Cola', 'Fila')}: ${roleObj.label}`,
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
  const lang = langOf(config);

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
      await interaction.reply({ content: noCallerPerms(config), flags: MessageFlags.Ephemeral });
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
      await interaction.reply({ content: t(lang, '❌ Escribe tu arma o IP.', '❌ Escreva sua arma ou IP.'), flags: MessageFlags.Ephemeral });
      return;
    }
    const ping = ConfigManager.getPing(config.guildId, pingId);

    if (!ping || isPingFinished(ping)) {
      await interaction.reply({ content: notActive(lang), flags: MessageFlags.Ephemeral });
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
        ? t(lang, `🗡️ Tu arma/IP (**${weaponNote}**) quedó registrada en el roster.`, `🗡️ Sua arma/IP (**${weaponNote}**) ficou registrada no roster.`)
        : t(lang, `🗡️ Te anoté en **Banca** con **${weaponNote}**. Elige rol en el menú si quieres un puesto fijo.`, `🗡️ Coloquei você na **Reserva** com **${weaponNote}**. Escolha uma função no menu se quiser uma vaga fixa.`),
    });
  }
}
