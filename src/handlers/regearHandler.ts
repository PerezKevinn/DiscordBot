/**
 * Regear desde Discord.
 *
 * Flujo del jugador: botón 🩹 Regear del ping (o /regear [salida] [evento]) → el bot busca sus
 * últimas muertes en el killboard que caen dentro de la salida → el jugador elige una (o pega el
 * enlace del evento) → se crea la solicitud y llega al canal de regear con el equipo perdido y los
 * avisos de la comparación con la build de su rol.
 *
 * Flujo del oficial, en ese canal o en el panel: Aprobar o Rechazar (con motivo) y, ya aprobada,
 * Marcar entregado.
 *
 * Prefijo de customId: rg_*. En los customId del jugador, '-' significa "sin salida".
 */
import {
  ActionRowBuilder,
  AttachmentBuilder,
  AutocompleteInteraction,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  ChatInputCommandInteraction,
  Client,
  escapeMarkdown,
  Guild,
  Interaction,
  MessageFlags,
  ModalBuilder,
  ModalSubmitInteraction,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { createCanvas } from '@napi-rs/canvas';
import { ActivePing, GuildConfig } from '../types/ping';
import { AlbionError, getKillEvent, getPlayerEvents, killboardEventUrl, shortNumber } from '../utils/albion';
import { AlbionLink, albionSettings, getLink } from '../utils/albionLinks';
import { ConfigManager } from '../utils/configManager';
import { fromTier, getLimits } from '../utils/plans';
import { isGuildManager, displayNameOf } from '../utils/permissions';
import { cleanUserText, takeCooldown } from '../utils/security';
import { baseEmbed, UI_COLORS } from '../utils/ui';
import { reportError } from '../utils/alerts';
import { drawEquipment, eventItemName } from '../utils/killfeedCard';
import { FONT_STACK } from '../utils/fonts';
import { assertCanPayRegear, BankError, bankSettings, payRegear } from '../utils/bank';
import { formatSilver, parseSilver } from '../utils/loot';
import { estimateItems } from '../utils/marketPrices';
import {
  compareWithBuild,
  createRegear,
  diedDuringPing,
  eventSnapshot,
  getRegear,
  parseEventRef,
  pingSnapshot,
  REGEAR_STATUS_LABEL,
  RegearError,
  RegearRequest,
  regearForEvent,
  regearSettings,
  RegearStatus,
  roleOfUser,
  saveRegear,
  setRegearStatus,
  wasInPing,
} from '../utils/regear';

type Replyable = ChatInputCommandInteraction | ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;

const NO_PING = '-';

async function replyError(interaction: Replyable, text: string) {
  const content = `⚠️ ${text}`;
  if (interaction.deferred || interaction.replied) await interaction.followUp({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
  else await interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
}

/** Puede gestionar regears: rol de regear, rol de oficiales de Albion o Gestionar servidor. */
export function isRegearManager(interaction: Interaction, config: GuildConfig): boolean {
  if (isGuildManager(interaction)) return true;
  const ids = [regearSettings(config).managerRoleId, albionSettings(config).officerRoleId].filter((x): x is string => Boolean(x));
  const roles = interaction.member?.roles;
  if (!roles || ids.length === 0) return false;
  return ids.some((id) => (Array.isArray(roles) ? roles.includes(id) : roles.cache.has(id)));
}

// ---------- Pedir ----------

function requireLink(config: GuildConfig, guildId: string, userId: string): AlbionLink {
  if (!regearSettings(config).enabled) throw new RegearError('El regear no está activado en este servidor.');
  const link = getLink(guildId, userId);
  if (!link) throw new RegearError('Primero vincula tu personaje con `/vincular`: así el bot puede comprobar tu muerte en el killboard.');
  if (link.status !== 'verified') throw new RegearError('Tu vínculo con Albion aún no está aprobado por un oficial.');
  return link;
}

function requirePing(config: GuildConfig, guildId: string, userId: string, pingId: string): ActivePing | undefined {
  if (pingId === NO_PING) return undefined;
  const ping = ConfigManager.getPing(guildId, pingId);
  if (!ping) throw new RegearError('Esa salida ya no está guardada. Usa `/regear` sin elegir salida.');
  if (ping.status === 'CANCELLED') throw new RegearError('Esa salida se canceló.');
  if (regearSettings(config).requireRoster && !wasInPing(ping, userId)) throw new RegearError('No estabas anotado en esa salida.');
  return ping;
}

/** /regear [salida] [evento]. */
export async function handleRegearCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const pingId = interaction.options.getString('salida') ?? NO_PING;
  const ref = interaction.options.getString('evento');
  await startRequest(interaction, config, pingId, ref ?? undefined);
}

async function startRequest(interaction: ChatInputCommandInteraction | ButtonInteraction, config: GuildConfig, pingId: string, eventRef?: string) {
  try {
    const guildId = interaction.guildId!;
    const link = requireLink(config, guildId, interaction.user.id);
    const ping = requirePing(config, guildId, interaction.user.id, pingId);
    const wait = takeCooldown(`regear:${interaction.user.id}`, 10_000);
    if (wait) throw new RegearError(`Espera ${wait} s antes de volver a intentarlo.`);

    if (eventRef) {
      const id = parseEventRef(eventRef);
      if (!id) throw new RegearError('No reconozco ese evento. Pega el enlace del killboard (…/killboard/kill/123456789) o solo el número.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return await submit(interaction, config, link, ping, id);
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const s = regearSettings(config);
    const since = Date.now() - s.windowHours * 3_600_000;
    const deaths = (await getPlayerEvents(link.server, link.playerId, 'deaths')).filter(
      (e) => e.at >= since && (!ping || diedDuringPing(ping, e.at)) && !regearForEvent(guildId, e.id)
    );
    const linkButton = new ButtonBuilder().setCustomId(`rg_link:${pingId}`).setLabel('Pegar enlace del evento').setEmoji('🔗').setStyle(ButtonStyle.Secondary);
    if (deaths.length === 0) {
      await interaction.editReply({
        content:
          `🔎 No encontré muertes de **${escapeMarkdown(link.name)}** ${ping ? `durante **${escapeMarkdown(ping.title)}**` : `en las últimas ${s.windowHours} h`} sin regear pedido.\n` +
          '-# La API de Albion tarda unos minutos en mostrar una muerte y solo guarda las 10 últimas. Si la tienes en el killboard, pega el enlace.',
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(linkButton)],
      });
      return;
    }
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`rg_pick:${pingId}`)
      .setPlaceholder('Elige la muerte')
      .addOptions(
        deaths.slice(0, 25).map((e) => ({
          label: `${new Date(e.at).toISOString().slice(11, 16)} UTC · ante ${e.killer.name}`.slice(0, 100),
          description: `${eventItemName(e.victim.equipment.MainHand)} · IP ${e.victim.ip} · ${new Date(e.at).toISOString().slice(0, 10)}`.slice(0, 100),
          value: String(e.id),
        }))
      );
    await interaction.editReply({
      content: `🩹 ¿Qué muerte de **${escapeMarkdown(link.name)}** quieres que te repongan${ping ? ` de **${escapeMarkdown(ping.title)}**` : ''}?`,
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), new ActionRowBuilder<ButtonBuilder>().addComponents(linkButton)],
    });
  } catch (err) {
    await handleError(interaction, err);
  }
}

// Busca la salida de una muerte cuando el jugador no eligió ninguna: la más reciente en la que estaba
// anotado y que cubre la hora de la muerte.
function findPingFor(guildId: string, userId: string, diedAt: number): ActivePing | undefined {
  return Object.values(ConfigManager.getActivePings(guildId))
    .filter((p) => p.status !== 'CANCELLED' && wasInPing(p, userId) && diedDuringPing(p, diedAt))
    .sort((a, b) => b.startTimeUnix - a.startTimeUnix)[0];
}

async function submit(interaction: Replyable, config: GuildConfig, link: AlbionLink, chosen: ActivePing | undefined, eventId: number) {
  const guild = interaction.guild!;
  const s = regearSettings(config);
  const existing = regearForEvent(guild.id, eventId);
  if (existing) throw new RegearError(`Ya hay una solicitud para esa muerte (${REGEAR_STATUS_LABEL[existing.status].toLowerCase()}).`);
  const e = await getKillEvent(link.server, eventId);
  if (!e) throw new RegearError('Ese evento no existe en el killboard de tu servidor.');
  if (e.victim.id !== link.playerId) throw new RegearError(`En ese evento no murió tu personaje (**${escapeMarkdown(link.name)}**).`);
  if (Date.now() - e.at > s.windowHours * 3_600_000) throw new RegearError(`El regear se pide como mucho ${s.windowHours} h después de la muerte.`);
  if (chosen && !diedDuringPing(chosen, e.at)) throw new RegearError('Esa muerte no cae dentro de la salida que elegiste.');
  const ping = chosen ?? findPingFor(guild.id, interaction.user.id, e.at);
  if (!ping && s.requireRoster) throw new RegearError('No encuentro ninguna salida en la que estuvieras anotado a la hora de esa muerte.');

  const role = ping ? roleOfUser(ping, interaction.user.id) : undefined;
  const cmp = compareWithBuild(e.victim.equipment, role, ping?.gearTier ?? '');
  const req = createRegear(guild.id, {
    userId: interaction.user.id,
    userName: displayNameOf(interaction),
    server: link.server,
    playerId: link.playerId,
    ...eventSnapshot(e),
    ping: ping ? pingSnapshot(ping, interaction.user.id) : undefined,
    warnings: cmp.warnings,
    warnSlots: cmp.slots,
  });
  const msg = await postToChannel(interaction.client, config, req);
  if (msg) {
    req.message = msg;
    saveRegear(guild.id, req);
  }
  const reply = {
    content:
      `✅ Solicitud de regear enviada${ping ? ` para **${escapeMarkdown(ping.title)}**` : ''}. Un oficial la revisará.` +
      (cmp.warnings.length ? `\n${cmp.warnings.map((w) => `⚠️ ${w}`).join('\n')}` : '') +
      (msg ? '' : '\n-# No hay canal de regear configurado: los oficiales la verán en el panel.'),
    components: [],
  };
  await interaction.editReply(reply);
}

// ---------- Mensaje para los oficiales ----------

async function regearCard(r: RegearRequest): Promise<Buffer> {
  const PAD = 24;
  const ICON_W = 5 * 72 + 4 * 6;
  const width = PAD * 2 + ICON_W;
  const height = 250;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#08080b');
  bg.addColorStop(1, '#14141a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = 'rgba(212,175,55,0.7)';
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 6, width - 12, height - 12);
  ctx.textBaseline = 'middle';
  ctx.font = `bold 18px ${FONT_STACK}`;
  ctx.fillStyle = '#D4AF37';
  ctx.fillText('REGEAR · EQUIPO PERDIDO', PAD, 30);
  ctx.font = `14px ${FONT_STACK}`;
  ctx.fillStyle = '#b9b2a0';
  ctx.fillText(`${r.playerName} · IP ${r.ip}${r.warnSlots.length ? ' · en rojo, lo que no es de la build' : ''}`, PAD, 54);
  await drawEquipment(ctx, { id: r.playerId, name: r.playerName, ip: r.ip, equipment: r.equipment }, PAD, 76, new Set(r.warnSlots));
  return canvas.encode('png'); // En otro hilo: toBuffer pararía el bot mientras comprime.
}

const STATUS_COLOR: Record<RegearStatus, number> = {
  pending: UI_COLORS.brand,
  approved: 0x3498db,
  delivered: UI_COLORS.success,
  rejected: UI_COLORS.danger,
};

/** Mensaje de una solicitud con los botones que tocan según su estado. */
export async function regearMessage(config: GuildConfig, r: RegearRequest) {
  const lost = (['MainHand', 'OffHand', 'Head', 'Armor', 'Shoes', 'Cape', 'Mount'] as const)
    .filter((s) => r.equipment[s])
    .map((s) => eventItemName(r.equipment[s]))
    .join(' · ');
  const embed = baseEmbed(config, 'Regear')
    .setColor(STATUS_COLOR[r.status])
    .setTitle(`🩹 ${r.playerName} · ${REGEAR_STATUS_LABEL[r.status]}`)
    .setURL(killboardEventUrl(r.eventId))
    .setDescription(
      [
        `<@${r.userId}> murió <t:${Math.floor(r.diedAt / 1000)}:f> ante **${escapeMarkdown(r.killerName)}**${r.killerGuild ? ` (${escapeMarkdown(r.killerGuild)})` : ''}.`,
        r.ping
          ? `⚔️ Salida: **${escapeMarkdown(r.ping.title)}** (${escapeMarkdown(r.ping.contentName)})${r.ping.roleName ? ` · rol **${escapeMarkdown(r.ping.roleName)}**` : ''}`
          : '⚔️ Sin salida asociada.',
        `🎒 ${lost || 'Sin equipo'}`,
        `IP **${r.ip}** · ${shortNumber(r.fame)} de fama`,
      ].join('\n')
    )
    .setImage(`attachment://regear-${r.id}.png`)
    .setTimestamp(r.createdAt);
  if (r.warnings.length) embed.addFields({ name: '⚠️ Revisar', value: r.warnings.join('\n').slice(0, 1024) });
  else if (r.ping?.roleName && r.ping.roleName !== 'Banca') embed.addFields({ name: '✅ Build', value: 'El equipo coincide con la build del rol.' });
  const history: string[] = [];
  if (r.decidedBy) history.push(`${r.status === 'rejected' ? '✖️ Rechazado' : '✅ Aprobado'} por <@${r.decidedBy}> <t:${Math.floor(r.decidedAt! / 1000)}:R>${r.reason ? `: ${escapeMarkdown(r.reason)}` : ''}`);
  if (r.deliveredBy) {
    const how = r.paidSilver ? ` en plata (**${formatSilver(r.paidSilver)}** abonados al banco)` : '';
    history.push(`📦 Entregado${how} por <@${r.deliveredBy}> <t:${Math.floor(r.deliveredAt! / 1000)}:R>`);
  }
  if (history.length) embed.addFields({ name: 'Historial', value: history.join('\n').slice(0, 1024) });

  const row = new ActionRowBuilder<ButtonBuilder>();
  if (r.status === 'pending') {
    row.addComponents(
      new ButtonBuilder().setCustomId(`rg_ok:${r.id}`).setLabel('Aprobar').setEmoji('✅').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`rg_rej:${r.id}`).setLabel('Rechazar').setEmoji('✖️').setStyle(ButtonStyle.Danger)
    );
  } else if (r.status === 'approved') {
    row.addComponents(new ButtonBuilder().setCustomId(`rg_del:${r.id}`).setLabel('Marcar entregado').setEmoji('📦').setStyle(ButtonStyle.Primary));
    if (canPayInSilver(config)) row.addComponents(new ButtonBuilder().setCustomId(`rg_silver:${r.id}`).setLabel('Pagar en plata').setEmoji('🪙').setStyle(ButtonStyle.Success));
    row.addComponents(new ButtonBuilder().setCustomId(`rg_rej:${r.id}`).setLabel('Rechazar').setStyle(ButtonStyle.Secondary));
  } else if (r.status === 'rejected') {
    row.addComponents(new ButtonBuilder().setCustomId(`rg_ok:${r.id}`).setLabel('Aprobar al final').setStyle(ButtonStyle.Secondary));
  }
  const file = new AttachmentBuilder(await regearCard(r), { name: `regear-${r.id}.png` });
  return { embeds: [embed], files: [file], components: row.components.length ? [row] : [], allowedMentions: { parse: [] as const } };
}

async function postToChannel(client: Client, config: GuildConfig, r: RegearRequest) {
  const id = regearSettings(config).channelId;
  if (!id) return null;
  const channel = await client.channels.fetch(id).catch(() => null);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) return null;
  const msg = await channel.send(await regearMessage(config, r)).catch(() => null);
  return msg ? { channelId: msg.channelId, messageId: msg.id } : null;
}

/**
 * Cambia el estado de una solicitud, actualiza su mensaje en el canal y, en Premium, avisa al
 * jugador por mensaje privado. La usan los botones y el panel.
 * @throws RegearError si el cambio no es válido.
 */
export async function changeRegearStatus(client: Client, guild: Guild, config: GuildConfig, id: string, status: Exclude<RegearStatus, 'pending'>, by: string, reason?: string) {
  const r = setRegearStatus(guild.id, id, status, by, reason);
  if (r.message) {
    const channel = await client.channels.fetch(r.message.channelId).catch(() => null);
    const msg = channel?.isTextBased() ? await channel.messages.fetch(r.message.messageId).catch(() => null) : null;
    if (msg) await msg.edit({ ...(await regearMessage(config, r)), attachments: [] }).catch(() => null);
  }
  if (getLimits(config).regearPro) {
    const text: Record<typeof status, string> = {
      approved: `✅ En **${guild.name}** aprobaron tu regear de la muerte ante ${r.killerName}.`,
      rejected: `✖️ En **${guild.name}** rechazaron tu regear de la muerte ante ${r.killerName}.${reason ? `\nMotivo: ${reason}` : ''}`,
      delivered: r.paidSilver
        ? `🪙 En **${guild.name}** te pagaron en plata el regear de la muerte ante ${r.killerName}: ${formatSilver(r.paidSilver)} abonados a tu plata del banco (\`/banco saldo\`).`
        : `📦 En **${guild.name}** ya te entregaron el regear de la muerte ante ${r.killerName}.`,
    };
    await client.users.send(r.userId, { content: text[status] }).catch(() => null);
  }
  return r;
}

/** El regear se puede pagar en plata al banco: banco activado y Premium. */
export function canPayInSilver(config: GuildConfig): boolean {
  return bankSettings(config).enabled && getLimits(config).bankPro;
}

/** Valor de mercado del equipo perdido; 0 si los precios no llegan a tiempo. */
async function estimateLost(r: RegearRequest, timeoutMs: number): Promise<number> {
  const items = Object.values(r.equipment).filter((x): x is NonNullable<typeof x> => Boolean(x));
  const timeout = new Promise<{ total: number }>((resolve) => setTimeout(() => resolve({ total: 0 }), timeoutMs));
  const { total } = await Promise.race([estimateItems(r.server, items).catch(() => ({ total: 0 })), timeout]);
  return total;
}

/**
 * Entrega un regear aprobado pagándolo en plata: se abona a la plata del jugador (sale de la
 * tesorería cuando la retira) y el regear queda entregado. La usan el botón y el panel.
 * @throws RegearError o BankError si no se puede.
 */
export async function deliverRegearInSilver(client: Client, guild: Guild, config: GuildConfig, id: string, amount: number, by: string) {
  assertCanPayRegear(config, amount);
  const r = getRegear(guild.id, id);
  if (!r) throw new RegearError('Esa solicitud ya no existe.');
  if (r.status !== 'approved') throw new RegearError('Solo se puede pagar en plata un regear aprobado.');
  payRegear(config, r, amount, by);
  r.paidSilver = amount;
  saveRegear(guild.id, r);
  return changeRegearStatus(client, guild, config, id, 'delivered', by);
}

// ---------- Autocompletado ----------

/** Autocompletado de /regear salida: salidas en ruta o terminadas en las que estuvo el usuario. */
export async function handleRegearAutocomplete(interaction: AutocompleteInteraction) {
  if (!interaction.guildId) return interaction.respond([]);
  const config = ConfigManager.getConfig(interaction.guildId);
  const since = Date.now() - regearSettings(config).windowHours * 3_600_000;
  const q = interaction.options.getFocused().toLowerCase();
  const choices = Object.values(ConfigManager.getActivePings(interaction.guildId))
    .filter((p) => (p.status === 'IN_PROGRESS' || p.status === 'CLOSED') && (p.closedAt ?? Date.now()) >= since && wasInPing(p, interaction.user.id))
    .sort((a, b) => b.startTimeUnix - a.startTimeUnix)
    .map((p) => ({ name: `${p.title} · ${new Date(p.startTimeUnix * 1000).toISOString().slice(5, 16).replace('T', ' ')} UTC`.slice(0, 100), value: p.id }))
    .filter((c) => c.name.toLowerCase().includes(q));
  await interaction.respond(choices.slice(0, 25));
}

// ---------- Enrutado ----------

async function handleError(interaction: Replyable, err: unknown) {
  if (err instanceof RegearError || err instanceof AlbionError || err instanceof BankError) return replyError(interaction, err.message);
  void reportError('Regear', err);
  return replyError(interaction, 'Algo salió mal. Inténtalo de nuevo en un momento.');
}

/** Atiende los botones, menús y formularios con prefijo rg_. */
export async function handleRegearInteraction(interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction, config: GuildConfig) {
  const [action, arg] = interaction.customId.split(':');
  try {
    // Jugador.
    if (interaction.isButton() && action === 'rg_req') return await startRequest(interaction, config, arg);
    if (interaction.isButton() && action === 'rg_link') {
      const modal = new ModalBuilder()
        .setCustomId(`rg_modal:${arg}`)
        .setTitle('Evento del killboard')
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('ref')
              .setLabel('Enlace o número del evento')
              .setPlaceholder('https://albiononline.com/killboard/kill/123456789')
              .setStyle(TextInputStyle.Short)
              .setMaxLength(120)
              .setRequired(true)
          )
        );
      return await interaction.showModal(modal);
    }
    if ((interaction.isStringSelectMenu() && action === 'rg_pick') || (interaction.isModalSubmit() && action === 'rg_modal')) {
      const link = requireLink(config, interaction.guildId!, interaction.user.id);
      const ping = requirePing(config, interaction.guildId!, interaction.user.id, arg);
      const id = interaction.isStringSelectMenu() ? Number(interaction.values[0]) : parseEventRef(interaction.fields.getTextInputValue('ref'));
      if (!id) throw new RegearError('No reconozco ese evento. Pega el enlace del killboard o solo el número.');
      if (interaction.isStringSelectMenu()) await interaction.update({ content: '⏳ Comprobando la muerte en el killboard…', components: [] });
      else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return await submit(interaction, config, link, ping, id);
    }

    // Oficiales.
    if (!['rg_ok', 'rg_rej', 'rg_del', 'rg_rejm', 'rg_silver', 'rg_silverm'].includes(action)) return;
    if (!isRegearManager(interaction, config)) throw new RegearError('Solo los oficiales pueden gestionar los regears.');
    if (!getRegear(interaction.guildId!, arg)) throw new RegearError('Esa solicitud ya no existe.');
    if (interaction.isButton() && action === 'rg_rej') {
      const modal = new ModalBuilder()
        .setCustomId(`rg_rejm:${arg}`)
        .setTitle('Rechazar regear')
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('reason').setLabel('Motivo (lo verá el jugador)').setStyle(TextInputStyle.Short).setMaxLength(200).setRequired(false)
          )
        );
      return await interaction.showModal(modal);
    }
    if (interaction.isButton() && action === 'rg_silver') {
      const r = getRegear(interaction.guildId!, arg)!;
      if (!canPayInSilver(config)) throw new RegearError(`Pagar regears en plata está disponible ${fromTier('bankPro')} y necesita el banco activado.`);
      // El formulario tiene que abrirse en menos de 3 s: si los precios tardan, se deja en blanco.
      const estimate = await estimateLost(r, 2000);
      const input = new TextInputBuilder()
        .setCustomId('amount')
        .setLabel('Plata que se abona al jugador')
        .setPlaceholder('2500000, 2,5m, 800k…')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(30)
        .setRequired(true);
      if (estimate > 0) input.setValue(String(Math.round(estimate)));
      const modal = new ModalBuilder()
        .setCustomId(`rg_silverm:${arg}`)
        .setTitle(estimate > 0 ? 'Pagar en plata (valor de mercado)' : 'Pagar en plata')
        .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
      return await interaction.showModal(modal);
    }
    if (interaction.isModalSubmit() && action === 'rg_silverm') {
      const amount = parseSilver(interaction.fields.getTextInputValue('amount'));
      if (!amount) throw new RegearError('No entiendo esa cantidad. Escríbela como 2500000, 2,5m o 800k.');
      await interaction.deferUpdate();
      await deliverRegearInSilver(interaction.client, interaction.guild!, config, arg, amount, interaction.user.id);
      return;
    }
    if (interaction.isModalSubmit() && action === 'rg_rejm') {
      await interaction.deferUpdate();
      const reason = cleanUserText(interaction.fields.getTextInputValue('reason') || '', 200) || undefined;
      await changeRegearStatus(interaction.client, interaction.guild!, config, arg, 'rejected', interaction.user.id, reason);
      return;
    }
    if (interaction.isButton()) {
      await interaction.deferUpdate();
      await changeRegearStatus(interaction.client, interaction.guild!, config, arg, action === 'rg_ok' ? 'approved' : 'delivered', interaction.user.id);
    }
  } catch (err) {
    await handleError(interaction, err);
  }
}
