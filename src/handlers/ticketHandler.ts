/**
 * Sistema de tickets y fichas de Albion.
 *
 * Flujo: un panel con un botón por tipo de ticket → formulario (personaje de Albion en los de
 * reclutamiento y las preguntas configuradas) → canal privado o hilo privado con el aspirante y el
 * staff → Atender, Cerrar (con transcripción al canal de registro), Reabrir, Borrar y, en
 * reclutamiento, Aceptar (da roles y apodo) o Rechazar.
 *
 * Prefijo de customId: tk_*. El id de un ticket es el de su canal o hilo.
 *
 * Este archivo solo enruta los tk_*; cada parte vive en tickets/: panel, open (abrir), controls
 * (atender, cerrar, aceptar…), profile (fichas de Albion), log (registro y transcripción),
 * commands (/ticket y /stats) y common (permisos, ajustes y utilidades).
 */
import { Interaction } from 'discord.js';
import { GuildConfig } from '../types/ping';
import { AlbionError, AlbionServer } from '../utils/albion';
import { TicketError, replyError } from './tickets/common';
import { onOpenButton, onForm } from './tickets/open';
import { onClaim, showReasonModal, onCloseForm, onReopen, onDelete, onAccept, onRejectForm } from './tickets/controls';
import { onPick, onRefresh, showCharacterModal, onCharacterForm } from './tickets/profile';
import { onStatsPick } from './tickets/commands';

// Lo que usan otros módulos (panel web, enrutador de interacciones).
export { MAX_QUESTIONS, MAX_RECRUIT_QUESTIONS, TicketError, ticketPermissionIssues, ticketSettings } from './tickets/common';
export { buildTicketPanelMessage, publishTicketPanel } from './tickets/panel';
export { buildProfileEmbed } from './tickets/profile';
export { handleStatsCommand, handleTicketCommand } from './tickets/commands';

// ---------- Entrada ----------

/** Botones, menús y formularios con prefijo tk_. */
export async function handleTicketInteraction(interaction: Interaction, config: GuildConfig): Promise<void> {
  if (!interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isModalSubmit()) return;
  const [action, arg, arg2] = interaction.customId.split(':');
  try {
    if (interaction.isButton()) {
      if (action === 'tk_open') return await onOpenButton(interaction, config, arg);
      if (action === 'tk_claim') return await onClaim(interaction, config, arg);
      if (action === 'tk_close') return await showReasonModal(interaction, config, arg, 'close');
      if (action === 'tk_reject') return await showReasonModal(interaction, config, arg, 'reject');
      if (action === 'tk_accept') return await onAccept(interaction, config, arg);
      if (action === 'tk_reopen') return await onReopen(interaction, config, arg);
      if (action === 'tk_delete') return await onDelete(interaction, config, arg);
      if (action === 'tk_char') return await showCharacterModal(interaction, config, arg);
      if (action === 'tk_refresh') return await onRefresh(interaction, config, arg);
    }
    if (interaction.isStringSelectMenu()) {
      if (action === 'tk_pick') return await onPick(interaction, config, arg);
      if (action === 'tk_stats') return await onStatsPick(interaction, config, arg as AlbionServer, arg2);
    }
    if (interaction.isModalSubmit()) {
      if (action === 'tk_form') return await onForm(interaction, config, arg);
      if (action === 'tk_closeform') return await onCloseForm(interaction, config, arg);
      if (action === 'tk_rejectform') return await onRejectForm(interaction, config, arg);
      if (action === 'tk_charform') return await onCharacterForm(interaction, config, arg);
    }
  } catch (err) {
    if (err instanceof TicketError || err instanceof AlbionError) {
      await replyError(interaction, err.message);
      return;
    }
    throw err;
  }
}
