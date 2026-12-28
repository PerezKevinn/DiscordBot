/**
 * Asistente de creación de pings (wizard_*): botones y menús del mensaje efímero del Caller.
 */
import { ButtonInteraction, MessageFlags, StringSelectMenuInteraction } from 'discord.js';
import { GuildConfig } from '../../types/ping';
import { ConfigManager } from '../../utils/configManager';
import { buildWizardStepMessage, effectiveMention, mentionChoices, nextMention, defaultMentionFor } from '../../utils/panelBuilder';
import { canCreatePings, canMentionEveryone } from '../../utils/permissions';
import { usableContents } from '../../utils/plans';
import { draftSlot, formatUtc, nextUtcStartUnix } from '../../utils/pingTime';
import { noCallerPerms, getOrInitDraft } from './shared';
import { launchOfficialPing } from './launch';
import { langOf, t } from '../../utils/i18n';

/**
 * Botones del asistente de creación (wizard_* y panel_start_ping_wizard). Recibe también los botones
 * que el enrutador no reconoce: para ellos solo se crea el borrador si no existía, como antes.
 */
export async function handleWizardButton(interaction: ButtonInteraction, config: GuildConfig, displayName: string) {
  const { customId } = interaction;

  if (customId.startsWith('wizard_') || customId === 'panel_start_ping_wizard') {
    if (!canCreatePings(interaction, config)) {
      await interaction.reply({ content: noCallerPerms(config), flags: MessageFlags.Ephemeral });
      return;
    }
  }

  if (customId === 'panel_start_ping_wizard') {
    ConfigManager.clearDraft(config.guildId, interaction.user.id);
    const draft = getOrInitDraft(config, interaction.user.id, displayName, interaction.user.displayAvatarURL());
    await interaction.reply({ ...buildWizardStepMessage(draft, config, interaction.guild), flags: MessageFlags.Ephemeral });
    return;
  }

  // Antes de getOrInitDraft, que cambiaría un contenido bloqueado por el primero sin avisar.
  if (customId === 'wizard_btn_launch_ping') {
    await launchOfficialPing(interaction, config, displayName);
    return;
  }

  const draft = getOrInitDraft(config, interaction.user.id, displayName);
  // Detalles, compo, aviso, voz e hilo ya no se ajustan por ping: salen del panel web. Si alguien
  // pulsa uno de esos botones en un mensaje antiguo, se le muestra el asistente actual.
  if (customId === 'wizard_btn_cycle_mention') {
    draft.mentionType = nextMention(effectiveMention(draft, config), mentionChoices(config, draft.contentTypeId, canMentionEveryone(interaction)));
    ConfigManager.setDraft(config.guildId, interaction.user.id, draft);
    await interaction.update(buildWizardStepMessage(draft, config, interaction.guild));
    return;
  }
  if (['wizard_btn_edit_details', 'wizard_btn_edit_roles', 'wizard_btn_toggle_extras'].includes(customId)) {
    await interaction.update(buildWizardStepMessage(draft, config, interaction.guild));
    return;
  }

  if (customId === 'wizard_btn_cancel') {
    ConfigManager.clearDraft(config.guildId, interaction.user.id);
    await interaction.update({ content: t(langOf(config), '❌ Creación de ping cancelada.', '❌ Criação de ping cancelada.'), embeds: [], components: [] });
    return;
  }
}

/** Menús del asistente (wizard_*), solo para Callers: contenido, hora y minuto de salida. */
export async function handleWizardSelect(interaction: StringSelectMenuInteraction, config: GuildConfig, displayName: string) {
  const { customId, values } = interaction;
  if (!canCreatePings(interaction, config)) {
    await interaction.reply({ content: noCallerPerms(config), flags: MessageFlags.Ephemeral });
    return;
  }
  const draft = getOrInitDraft(config, interaction.user.id, displayName);

  if (customId === 'wizard_select_content') {
    const selected = usableContents(config).find((c) => c.id === values[0]) || config.contentTypes[0];
    draft.contentTypeId = selected.id;
    draft.title = selected.name;
    draft.departureLocation = selected.defaultZone;
    draft.gearTier = selected.defaultGearTier;
    draft.mountRequired = selected.defaultMount;
    draft.mentionType = defaultMentionFor(config, selected.id);
    draft.createVoice = selected.createVoice !== false;
    draft.createThread = selected.createThread !== false;
  }

  if (customId === 'wizard_select_hour' || customId === 'wizard_select_minute') {
    const slot = draftSlot(draft);
    const n = parseInt(values[0], 10);
    if (customId === 'wizard_select_hour' && n >= 0 && n <= 23) slot.hour = n;
    if (customId === 'wizard_select_minute' && n >= 0 && n <= 59) slot.minute = n;
    draft.utcHour = slot.hour;
    draft.utcMinute = slot.minute;
    draft.startTimeUnix = nextUtcStartUnix(slot);
    draft.timeLabel = formatUtc(slot);
  }

  ConfigManager.setDraft(config.guildId, interaction.user.id, draft);
  await interaction.update(buildWizardStepMessage(draft, config, interaction.guild));
  return;
}
