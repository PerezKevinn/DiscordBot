/**
 * Punto de entrada de todas las interacciones de Discord: comandos, botones, menús y formularios.
 * Enruta por tipo y customId a los handlers de cada módulo. El flujo de los pings vive en ping/:
 * asistente de creación (wizard.ts), publicación (launch.ts), roster de los jugadores (roster.ts),
 * Mando del Caller (mando.ts) y piezas comunes (shared.ts).
 *
 * Prefijos de customId: ping_* (mensaje público del ping), wizard_* (asistente), caller_action:* (Mando),
 * pts_* (puntos), loot_* (reparto de loot), bk_* (banco), tk_* (tickets). Los de versiones anteriores (tpl_*, compo_*, config…) se
 * siguen atendiendo para redirigir al panel web cuando alguien pulsa un mensaje antiguo.
 */
import { GG_CARD_PREFIX, handleGgCardButton } from './ggCardHandler';
import { Interaction, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { ConfigManager } from '../utils/configManager';
import { buildFixedCallerPanel, buildWizardStepMessage } from '../utils/panelBuilder';
import { canCreatePings, displayNameOf, isGuildManager } from '../utils/permissions';
import { handlePanelCommand, handlePlanAdminCommand, handlePlanCommand, handleRedeemCommand, handleVoteCommand, handleLanguageCommand } from './configCommands';
import { applyEntitlement } from '../utils/memberships';
import { movedToPanelReply } from '../utils/panelLink';
import { handlePointsCommand, handlePointsInteraction, handleRankingAutocomplete, handleRankingCommand } from './pointsHandler';
import { handleLootAutocomplete, handleLootCommand, handleLootInteraction } from './lootHandler';
import { handleStatsCommand, handleTicketCommand, handleTicketInteraction } from './ticketHandler';
import { handleRivalCommand, handleRivalInteraction, RIVAL_PREFIX } from './rivalHandler';
import { handleNetworkAdminCommand, handleNetworkAutocomplete, handleNetworkCommand, handleNetworkInteraction, NETWORK_PREFIX } from './networkHandler';
import { handleAlbionInteraction, handleLinkCommand, handleUnlinkCommand } from './albionHandler';
import { handleRegearAutocomplete, handleRegearCommand, handleRegearInteraction } from './regearHandler';
import { handleBankCommand, handleBankInteraction } from './bankHandler';
import { handleRouteAutocomplete, handleRouteCommand, handleRouteInteraction } from './routeHandler';
import { handleTrialButton, supportHint, TRIAL_BUTTON } from '../utils/community';
import { COMPO_SHARE_PREFIX, handleCompoAutocomplete, handleCompoCommand, handleCompoShareButton } from './compoShareHandler';
import { reportError } from '../utils/alerts';
import { trackCallerPanel } from '../utils/callerPanel';
import { handleAlertAutocomplete, handleAlertCommand, handleAlertInteraction, isAlertInteraction } from './alertHandler';
import { describeExpired, isExpiredInteractionError, maxEventLoopBlockMs } from '../utils/interactionTiming';
import { noAdminPerms, noCallerPerms, getOrInitDraft } from './ping/shared';
import { callerPanel, canCommandPing, handleCallerStatusAction, handleCallerTime, handleMandoCommand } from './ping/mando';
import { handleModalSubmissions, handlePingActionButtons, handlePingRoleSelect } from './ping/roster';
import { handleWizardButton, handleWizardSelect } from './ping/wizard';

/**
 * Atiende cualquier interacción. Nunca lanza: los errores se registran con reportError y, si se
 * puede, se responde al usuario con un mensaje genérico.
 */
export async function handleInteraction(interaction: Interaction) {
  // Cuánto tardó la interacción en llegar desde que se pulsó; sirve para diagnosticar las caducadas.
  const receivedAfterMs = Date.now() - interaction.createdTimestamp;
  try {
    if (interaction.isAutocomplete()) {
      // /loot repartir y /regear usan autocompletado para elegir la salida.
      if (interaction.commandName === 'loot' && interaction.inGuild()) await handleLootAutocomplete(interaction);
      else if (interaction.commandName === 'regear' && interaction.inGuild()) await handleRegearAutocomplete(interaction);
      else if (interaction.commandName === 'ruta' && interaction.inGuild()) await handleRouteAutocomplete(interaction);
      else if (interaction.commandName === 'red' && interaction.inGuild()) await handleNetworkAutocomplete(interaction);
      else if (interaction.commandName === 'compo' && interaction.inGuild()) await handleCompoAutocomplete(interaction);
      else if (interaction.commandName === 'ranking' && interaction.inGuild()) await handleRankingAutocomplete(interaction);
      else if (interaction.commandName === 'alerta' && interaction.inGuild()) await handleAlertAutocomplete(interaction, ConfigManager.getConfig(interaction.guildId));
      else await interaction.respond([]);
      return;
    }

    // Prueba de Premium por unirse al servidor de soporte. Va antes de la comprobación de servidor
    // porque el botón también sale en la bienvenida que se manda por privado al dueño.
    if (interaction.isButton() && interaction.customId === TRIAL_BUTTON) {
      await handleTrialButton(interaction);
      return;
    }

    if (!interaction.inGuild()) {
      if (interaction.isRepliable()) {
        await interaction.reply({ content: 'Este bot solo funciona dentro de servidores.', flags: MessageFlags.Ephemeral });
      }
      return;
    }

    const config = ConfigManager.getConfig(interaction.guildId, interaction.guild?.name);
    if (interaction.guild) ConfigManager.syncGuildIcon(config, interaction.guild);
    // Cada interacción trae las suscripciones vigentes: así un pago recién hecho se nota al instante.
    for (const e of interaction.entitlements.values()) applyEntitlement(interaction.client, e);
    const displayName = displayNameOf(interaction);

    // Reparto de loot: botones, menús y formularios con prefijo loot_.
    if (
      (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isUserSelectMenu() || interaction.isModalSubmit()) &&
      interaction.customId.startsWith('loot_')
    ) {
      await handleLootInteraction(interaction, config);
      return;
    }

    // Tickets: botones, menús y formularios con prefijo tk_.
    if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && interaction.customId.startsWith('tk_')) {
      await handleTicketInteraction(interaction, config);
      return;
    }

    // Alertas rápidas: botón 🚨 del panel de Callers y su formulario (prefijo alr_).
    if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && isAlertInteraction(interaction.customId)) {
      await handleAlertInteraction(interaction, config);
      return;
    }

    // Vínculo de Albion: botones y menús con prefijo al_.
    if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith('al_')) {
      await handleAlbionInteraction(interaction, config);
      return;
    }

    // Red de gremios: botones de los anuncios y menú de tipos, con prefijo net_.
    if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith(NETWORK_PREFIX)) {
      await handleNetworkInteraction(interaction, config);
      return;
    }

    // Gremios rivales: menú para elegir el gremio de /rival, con prefijo rv_.
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith(RIVAL_PREFIX)) {
      await handleRivalInteraction(interaction, config);
      return;
    }

    // Compos compartidas: botón «Importar» de la vista previa, con prefijo cs_.
    if (interaction.isButton() && interaction.customId.startsWith(COMPO_SHARE_PREFIX)) {
      await handleCompoShareButton(interaction, config);
      return;
    }

    // Rutas: botón del tablero y formulario de portales, con prefijo rt_.
    if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith('rt_')) {
      await handleRouteInteraction(interaction, config);
      return;
    }

    // Regear: botones, menús y formularios con prefijo rg_.
    if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && interaction.customId.startsWith('rg_')) {
      await handleRegearInteraction(interaction, config);
      return;
    }

    // Banco: botones y formularios de los retiros, con prefijo bk_.
    if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith('bk_')) {
      await handleBankInteraction(interaction, config);
      return;
    }

    // 1. Comandos de barra.
    if (interaction.isChatInputCommand()) {
      const { commandName } = interaction;

      if (commandName === 'panel') return handlePanelCommand(interaction);
      // /config ya no existe (se configura en el panel), pero Discord puede seguir mostrándolo en caché.
      if (commandName === 'config') {
        await interaction.reply({ ...movedToPanelReply(config.guildId, 'ajustes'), flags: MessageFlags.Ephemeral });
        return;
      }
      if (commandName === 'plan') return handlePlanCommand(interaction, config);
      if (commandName === 'votar') return handleVoteCommand(interaction);
      if (commandName === 'idioma') return handleLanguageCommand(interaction, config);
      if (commandName === 'plan-admin') return handlePlanAdminCommand(interaction);
      if (commandName === 'canjear') return handleRedeemCommand(interaction, config);
      if (commandName === 'ranking') return handleRankingCommand(interaction, config);
      if (commandName === 'puntos') return handlePointsCommand(interaction, config);
      if (commandName === 'loot') return handleLootCommand(interaction, config);
      if (commandName === 'banco') return handleBankCommand(interaction, config);
      if (commandName === 'alerta') return handleAlertCommand(interaction, config);
      if (commandName === 'mando') return handleMandoCommand(interaction, config);
      if (commandName === 'ticket') return handleTicketCommand(interaction, config);
      if (commandName === 'stats') return handleStatsCommand(interaction, config);
      if (commandName === 'rival') return handleRivalCommand(interaction, config);
      if (commandName === 'red') return handleNetworkCommand(interaction, config);
      if (commandName === 'red-admin') return handleNetworkAdminCommand(interaction);
      if (commandName === 'vincular') return handleLinkCommand(interaction, config);
      if (commandName === 'desvincular') return handleUnlinkCommand(interaction, config);
      if (commandName === 'regear') return handleRegearCommand(interaction, config);
      if (commandName === 'ruta') return handleRouteCommand(interaction, config);
      if (commandName === 'compo') return handleCompoCommand(interaction, config);

      if (commandName === 'panel-ping') {
        if (!isGuildManager(interaction) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
          await interaction.reply({ content: noAdminPerms(config), flags: MessageFlags.Ephemeral });
          return;
        }
        await interaction.reply({ content: '✅ **Panel de Callers desplegado en este canal.**', flags: MessageFlags.Ephemeral });
        if (interaction.channel && 'send' in interaction.channel) {
          const sent = await interaction.channel.send(buildFixedCallerPanel(config));
          // Se recuerda para actualizarlo cuando se cambie su aspecto en el panel web.
          trackCallerPanel(config, sent.channelId, sent.id);
          ConfigManager.saveConfig(config);
        }
        return;
      }

      if (commandName === 'ping') {
        if (!canCreatePings(interaction, config)) {
          await interaction.reply({ content: noCallerPerms(config), flags: MessageFlags.Ephemeral });
          return;
        }
        const draft = getOrInitDraft(config, interaction.user.id, displayName, interaction.user.displayAvatarURL());
        await interaction.reply({ ...buildWizardStepMessage(draft, config, interaction.guild), flags: MessageFlags.Ephemeral });
        return;
      }
    }

    // 2. Botones.
    if (interaction.isButton()) {
      const { customId } = interaction;

      // --- Botones del ping publicado; los usa cualquier jugador ---
      if (customId.startsWith('ping_btn_')) {
        await handlePingActionButtons(interaction, config, displayName);
        return;
      }
      if (customId.startsWith('caller_action:')) {
        await handleCallerStatusAction(interaction, config);
        return;
      }
      if (customId.startsWith('caller_time:')) {
        await handleCallerTime(interaction, config);
        return;
      }
      if (customId.startsWith('pts_')) {
        await handlePointsInteraction(interaction, config);
        return;
      }
      if (customId.startsWith(GG_CARD_PREFIX)) {
        await handleGgCardButton(interaction, config);
        return;
      }

      // --- Editor de compos de versiones anteriores: las compos se editan en el panel web ---
      if (customId.startsWith('compo_')) {
        await interaction.reply({ ...movedToPanelReply(config.guildId), flags: MessageFlags.Ephemeral });
        return;
      }

      // --- Recargar el panel de Callers; no cambia nada, así que puede cualquiera ---
      if (customId === 'panel_refresh') {
        await interaction.update(buildFixedCallerPanel(config));
        return;
      }

      // --- Botones de paneles antiguos que configuraban desde Discord: ahora llevan al panel web ---
      if (customId === 'panel_manage_templates' || customId.startsWith('tpl_')) {
        await interaction.reply({ ...movedToPanelReply(config.guildId), flags: MessageFlags.Ephemeral });
        return;
      }

      // --- Todo lo demás es del asistente de creación y requiere ser Caller ---
      await handleWizardButton(interaction, config, displayName);
      return;
    }

    // 3. Menús desplegables.
    if (interaction.isStringSelectMenu()) {
      const { customId, values } = interaction;

      if (customId.startsWith('compo_')) {
        await interaction.reply({ ...movedToPanelReply(config.guildId), flags: MessageFlags.Ephemeral });
        return;
      }

      // --- /mando con varios pings: el Caller elige cuál ---
      // --- Mando: cambiar la hora de un ping publicado ---
      if (customId.startsWith('caller_time:')) {
        await handleCallerTime(interaction, config);
        return;
      }

      if (customId === 'mando_select') {
        const ping = ConfigManager.getPing(config.guildId, values[0]);
        if (!ping) {
          await interaction.update({ content: '⚠️ Esa salida ya no está guardada.', components: [] });
          return;
        }
        if (!canCommandPing(interaction, ping)) {
          await interaction.update({ content: '⛔ No eres el Caller de esta salida.', components: [] });
          return;
        }
        await interaction.update({ ...callerPanel(config, ping), allowedMentions: { parse: [] } });
        return;
      }

      // --- Ping publicado: el jugador elige su rol ---
      if (customId.startsWith('ping_role_select:')) {
        await handlePingRoleSelect(interaction, config, displayName);
        return;
      }

      // --- Menús de plantillas de versiones anteriores: ahora se gestionan en el panel web ---
      if (customId.startsWith('tpl_')) {
        await interaction.reply({ ...movedToPanelReply(config.guildId), flags: MessageFlags.Ephemeral });
        return;
      }

      // --- Asistente, solo para Callers ---
      if (customId.startsWith('wizard_')) {
        await handleWizardSelect(interaction, config, displayName);
        return;
      }
    }

    // Añadir jugadores al reparto de puntos.
    if (interaction.isUserSelectMenu() && interaction.customId.startsWith('pts_')) {
      await handlePointsInteraction(interaction, config);
      return;
    }

    // 4. Selector de canal de asistentes antiguos: el canal ya sale del contenido (panel web), así
    // que solo se vuelve a mostrar el asistente actual.
    if (interaction.isChannelSelectMenu() && interaction.customId === 'wizard_select_channel') {
      if (!canCreatePings(interaction, config)) {
        await interaction.reply({ content: noCallerPerms(config), flags: MessageFlags.Ephemeral });
        return;
      }
      const draft = getOrInitDraft(config, interaction.user.id, displayName);
      await interaction.update(buildWizardStepMessage(draft, config, interaction.guild));
      return;
    }

    // 5. Formularios.
    if (interaction.isModalSubmit()) {
      if (interaction.customId.startsWith('pts_')) {
        await handlePointsInteraction(interaction, config);
        return;
      }
      await handleModalSubmissions(interaction, config, displayName);
      return;
    }
  } catch (err) {
    const where = interaction.isCommand()
      ? `/${interaction.commandName}`
      : 'customId' in interaction
        ? String(interaction.customId).split(':')[0]
        : String(interaction.type);
    // Caducada: ya no se puede responder, así que solo se avisa con el diagnóstico.
    if (isExpiredInteractionError(err)) {
      const totalMs = Date.now() - interaction.createdTimestamp;
      void reportError(`Interacción ${where}`, new Error(describeExpired(where, receivedAfterMs, totalMs, maxEventLoopBlockMs(), interaction.client.ws.ping)));
      return;
    }
    void reportError(`Interacción ${where}`, err);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction
        .reply({ content: `⚠️ Ocurrió un error procesando esta acción. Inténtalo de nuevo.\n-# ${supportHint()}`, flags: MessageFlags.Ephemeral })
        .catch(() => null);
    }
  }
}
