/**
 * Banco del gremio en Discord: el comando /banco y los botones de las solicitudes de retiro.
 *
 * Miembros: saldo, ranking, historial (el propio), guardar (efectivo → banco), retirar (crea una
 * solicitud que, al pagarse, sale de la tesorería) y transferir. Banqueros (rol de banquero o Gestionar servidor): depositar, ajustar,
 * tesorería, historial de cualquiera y pagar o rechazar retiros.
 *
 * Prefijo de customId: bk_*.
 */
import {
  ActionRowBuilder,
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
  TextInputBuilder,
  TextInputStyle,
  User,
} from 'discord.js';
import { GuildConfig } from '../types/ping';
import {
  adjust,
  balanceOf,
  bankHistory,
  bankRanking,
  bankSettings,
  bankTotals,
  BankError,
  BankTx,
  deposit,
  FREE_BANK_HISTORY_DAYS,
  getWithdrawal,
  parseSignedSilver,
  rankOf,
  requestWithdrawal,
  resolveWithdrawal,
  setWithdrawalMessage,
  storeCash,
  transfer,
  treasuryMove,
  treasuryOf,
  TX_LABEL,
  WithdrawRequest,
  WithdrawStatus,
} from '../utils/bank';
import { formatSilver, parseSilver } from '../utils/loot';
import { fromTier, getLimits } from '../utils/plans';
import { displayNameOf, isGuildManager } from '../utils/permissions';
import { cleanUserText, releaseCooldown, takeCooldown } from '../utils/security';
import { baseEmbed, fitEmbed, UI_COLORS } from '../utils/ui';
import { reportError } from '../utils/alerts';

const COIN = '🪙';
const RANKING_SIZE = 15;
const HISTORY_SIZE = 10;
const ephemeral = { flags: MessageFlags.Ephemeral } as const;

/** Puede gestionar el banco: rol de banquero o Gestionar servidor. */
export function isBanker(interaction: Interaction, config: GuildConfig): boolean {
  if (isGuildManager(interaction)) return true;
  const id = bankSettings(config).bankerRoleId;
  const roles = interaction.member?.roles;
  if (!id || !roles) return false;
  return Array.isArray(roles) ? roles.includes(id) : roles.cache.has(id);
}

/** Puesto con su ordinal: 1º, 2º… */
const ordinal = (n: number) => `${n}º`;
const silver = (n: number) => `${COIN} ${formatSilver(n)}`;

function amountOption(interaction: ChatInputCommandInteraction, name = 'cantidad'): number {
  const raw = interaction.options.getString(name, true);
  const n = parseSilver(raw);
  if (n === null || n <= 0) throw new BankError('No entiendo esa cantidad. Escríbela como 2500000, 2.500.000, 2,5m o 800k.');
  return n;
}

async function memberName(interaction: ChatInputCommandInteraction, user: User): Promise<string> {
  const m = await interaction.guild?.members.fetch(user.id).catch(() => null);
  return m?.displayName ?? user.displayName ?? user.username;
}

// ---------- Mensajes ----------

/** Tarjeta de saldo: efectivo, banco, total y puesto en el ranking. */
export function balanceEmbed(config: GuildConfig, user: { id: string; name: string; avatarUrl?: string }) {
  const b = balanceOf(config.guildId, user.id);
  const rank = rankOf(config.guildId, user.id);
  const embed = baseEmbed(config, 'Banco')
    .setAuthor({ name: user.name.slice(0, 256), iconURL: user.avatarUrl })
    .setDescription(rank ? `Puesto en el ranking: **${ordinal(rank)}**` : 'Aún sin saldo en el banco del gremio.')
    .addFields(
      { name: 'Efectivo', value: silver(b.cash), inline: true },
      { name: 'Banco', value: silver(b.bank), inline: true },
      { name: 'Total', value: silver(b.total), inline: true }
    );
  if (b.held) embed.addFields({ name: '⏳ Retiros pendientes', value: `${silver(b.held)} retenidos hasta que un banquero los pague.` });
  return embed;
}

function txLine(t: BankTx, userId?: string): string {
  const when = `<t:${Math.floor(t.at / 1000)}:d>`;
  const d = userId ? t.deltas.find((x) => x.userId === userId) : undefined;
  let amount: string;
  if (d) {
    const net = d.cash + d.bank;
    amount = t.kind === 'store' ? formatSilver(d.bank) : `${net >= 0 ? '+' : ''}${formatSilver(net)}`;
  } else if (t.deltas.length) {
    amount = t.deltas.map((x) => `${escapeMarkdown(x.name)} ${x.cash + x.bank >= 0 ? '+' : ''}${formatSilver(x.cash + x.bank)}`).join(' · ');
  } else {
    amount = `tesorería ${t.treasury >= 0 ? '+' : ''}${formatSilver(t.treasury)}`;
  }
  const who = !userId && t.kind === 'transfer' && t.deltas.length === 2 ? `${escapeMarkdown(t.deltas[0].name)} → ${escapeMarkdown(t.deltas[1].name)} ${formatSilver(t.deltas[1].cash)}` : amount;
  return `${when} **${TX_LABEL[t.kind]}** · ${who}${t.note ? ` — ${escapeMarkdown(t.note)}` : ''}`;
}

const WD_LABEL: Record<WithdrawStatus, string> = { pending: 'Pendiente', paid: 'Pagado', rejected: 'Rechazado', cancelled: 'Cancelado' };
const WD_COLOR: Record<WithdrawStatus, number> = { pending: UI_COLORS.brand, paid: UI_COLORS.success, rejected: UI_COLORS.danger, cancelled: 0x808080 };

/** Mensaje de una solicitud de retiro con los botones del banquero mientras esté pendiente. */
export function withdrawalMessage(config: GuildConfig, r: WithdrawRequest) {
  const b = balanceOf(config.guildId, r.userId);
  const lines = [`<@${r.userId}> pide retirar **${silver(r.amount)}** de plata.`, `Saldo: efectivo ${formatSilver(b.cash)} · banco ${formatSilver(b.bank)}`];
  if (r.status === 'pending') lines.push(`Tesorería del gremio: ${formatSilver(treasuryOf(config.guildId))}`);
  if (r.status === 'paid') lines.push(`✅ Pagado por <@${r.decidedBy}> <t:${Math.floor(r.decidedAt! / 1000)}:R>`);
  if (r.status === 'rejected') lines.push(`✖️ Rechazado por <@${r.decidedBy}> <t:${Math.floor(r.decidedAt! / 1000)}:R>${r.reason ? `: ${escapeMarkdown(r.reason)}` : ''}`);
  if (r.status === 'cancelled') lines.push('Cancelado por el miembro.');
  if (r.status === 'pending') lines.push('-# Entrégale la plata en el juego y pulsa **Pagado**: se descuenta de su saldo y de la tesorería. Hasta entonces la cantidad queda retenida.');
  const embed = baseEmbed(config, 'Banco')
    .setColor(WD_COLOR[r.status])
    .setTitle(`🏦 Retiro de ${r.name} · ${WD_LABEL[r.status]}`)
    .setDescription(lines.join('\n'))
    .setTimestamp(r.createdAt);
  const components =
    r.status === 'pending'
      ? [
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(`bk_paid:${r.id}`).setLabel('Pagado').setEmoji('✅').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`bk_rej:${r.id}`).setLabel('Rechazar').setEmoji('✖️').setStyle(ButtonStyle.Danger)
          ),
        ]
      : [];
  return { embeds: [embed], components, allowedMentions: { parse: [] as const } };
}

/**
 * Resuelve una solicitud de retiro, actualiza su mensaje y avisa al miembro por privado.
 * La usan los botones y el panel.
 * @throws BankError si no se puede.
 */
export async function settleWithdrawal(client: Client, guild: Guild, config: GuildConfig, id: string, status: Exclude<WithdrawStatus, 'pending'>, by: string, reason?: string) {
  // Con el banco desactivado no se mueve plata, pero sí se pueden rechazar o cancelar los pendientes.
  if (status === 'paid' && !bankSettings(config).enabled) throw new BankError('El banco está desactivado en este servidor (se activa en el panel).');
  const r = resolveWithdrawal(guild.id, id, status, by, reason);
  if (r.message) {
    const channel = await client.channels.fetch(r.message.channelId).catch(() => null);
    const msg = channel?.isTextBased() ? await channel.messages.fetch(r.message.messageId).catch(() => null) : null;
    if (msg) await msg.edit(withdrawalMessage(config, r)).catch(() => null);
  }
  if (status === 'paid' || status === 'rejected') {
    const text =
      status === 'paid'
        ? `🏦 En **${guild.name}** te pagaron el retiro de ${formatSilver(r.amount)} de plata.`
        : `🏦 En **${guild.name}** rechazaron tu retiro de ${formatSilver(r.amount)} de plata.${r.reason ? `\nMotivo: ${r.reason}` : ''}`;
    await client.users.send(r.userId, { content: text }).catch(() => null);
  }
  return r;
}

async function postWithdrawal(interaction: ChatInputCommandInteraction, config: GuildConfig, r: WithdrawRequest) {
  const id = bankSettings(config).channelId;
  let channel = id ? await interaction.client.channels.fetch(id).catch(() => null) : null;
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) channel = interaction.channel;
  if (!channel || !('send' in channel)) return null;
  const msg = await channel.send(withdrawalMessage(config, r)).catch(() => null);
  if (msg) setWithdrawalMessage(config.guildId, r.id, { channelId: msg.channelId, messageId: msg.id });
  return msg;
}

// ---------- Comando ----------

/** /banco saldo | ranking | historial | guardar | retirar | transferir | depositar | ajustar | tesoreria. */
export async function handleBankCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const sub = interaction.options.getSubcommand();
  try {
    if (!bankSettings(config).enabled) throw new BankError('El banco está desactivado en este servidor (se activa en el panel).');
    const me = { userId: interaction.user.id, name: displayNameOf(interaction) };
    const banker = isBanker(interaction, config);
    const needBanker = () => {
      if (!banker) throw new BankError('Solo los banqueros pueden hacer esto (rol de banquero o Gestionar servidor).');
    };

    if (sub === 'saldo') {
      const user = interaction.options.getUser('jugador') ?? interaction.user;
      const name = user.id === interaction.user.id ? me.name : await memberName(interaction, user);
      await interaction.reply({ embeds: [balanceEmbed(config, { id: user.id, name, avatarUrl: user.displayAvatarURL() })] });
      return;
    }

    if (sub === 'ranking') {
      const rows = bankRanking(config.guildId);
      const mine = rows.find((r) => r.userId === interaction.user.id);
      const lines = rows.slice(0, RANKING_SIZE).map((r) => `**${ordinal(r.rank)}** <@${r.userId}> · ${silver(r.total)}`);
      if (mine && mine.rank > RANKING_SIZE) lines.push('…', `**${ordinal(mine.rank)}** <@${mine.userId}> · ${silver(mine.total)}`);
      const totals = bankTotals(config.guildId);
      const embed = baseEmbed(config, 'Banco')
        .setTitle('🏦 Ranking del banco')
        .setDescription(lines.length ? lines.join('\n') : 'Nadie tiene saldo todavía.')
        .addFields(
          { name: 'Plata de los miembros', value: silver(totals.cash + totals.bank), inline: true },
          { name: 'Tesorería del gremio', value: silver(totals.treasury), inline: true }
        );
      await interaction.reply({ embeds: [fitEmbed(embed)], allowedMentions: { parse: [] } });
      return;
    }

    if (sub === 'historial') {
      const user = interaction.options.getUser('jugador');
      if (user && user.id !== interaction.user.id) needBanker();
      const target = user ?? interaction.user;
      const pro = getLimits(config).bankPro;
      const list = bankHistory(config.guildId, { userId: target.id, sinceDays: pro ? null : FREE_BANK_HISTORY_DAYS, limit: HISTORY_SIZE });
      const embed = baseEmbed(config, 'Banco')
        .setTitle(`📜 Movimientos de ${target.id === interaction.user.id ? me.name : await memberName(interaction, target)}`)
        .setDescription(list.length ? list.map((t) => txLine(t, target.id)).join('\n') : 'Sin movimientos.');
      if (!pro) embed.setFooter({ text: `Últimos ${FREE_BANK_HISTORY_DAYS} días · el historial completo está disponible ${fromTier('bankPro')}` });
      await interaction.reply({ embeds: [fitEmbed(embed)], ...ephemeral });
      return;
    }

    if (sub === 'guardar') {
      const raw = interaction.options.getString('cantidad', true).trim().toLowerCase();
      const amount = raw === 'todo' || raw === 'all' ? null : amountOption(interaction);
      const tx = storeCash(config, me.userId, me.name, amount);
      await interaction.reply({ content: `🏦 Guardaste **${silver(tx.deltas[0].bank)}** en el banco.`, embeds: [balanceEmbed(config, { id: me.userId, name: me.name, avatarUrl: interaction.user.displayAvatarURL() })], ...ephemeral });
      return;
    }

    if (sub === 'retirar') {
      const amount = amountOption(interaction);
      const key = `bank-wd:${interaction.user.id}`;
      const wait = takeCooldown(key, 10_000);
      if (wait) throw new BankError(`Espera ${wait} s antes de volver a intentarlo.`);
      let r: WithdrawRequest;
      try {
        r = requestWithdrawal(config, me.userId, me.name, amount);
      } catch (err) {
        // Una solicitud rechazada (p. ej. por pedir de más) no cuenta para el enfriamiento.
        releaseCooldown(key);
        throw err;
      }
      await interaction.deferReply(ephemeral);
      const msg = await postWithdrawal(interaction, config, r);
      const cancel = new ButtonBuilder().setCustomId(`bk_cancel:${r.id}`).setLabel('Cancelar retiro').setStyle(ButtonStyle.Secondary);
      await interaction.editReply({
        content: `⏳ Pediste retirar **${silver(r.amount)}**. Queda retenido hasta que un banquero te lo entregue en el juego.${msg ? `\n${msg.url}` : '\n⚠️ No pude publicar la solicitud: avisa a un banquero.'}`,
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(cancel)],
      });
      return;
    }

    if (sub === 'transferir') {
      const user = interaction.options.getUser('jugador', true);
      if (user.bot) throw new BankError('No puedes transferir a un bot.');
      const note = cleanUserText(interaction.options.getString('nota') ?? '', 120);
      const amount = amountOption(interaction);
      transfer(config, me, { userId: user.id, name: await memberName(interaction, user) }, amount, note);
      await interaction.reply({ content: `💸 <@${me.userId}> transfirió **${silver(amount)}** a <@${user.id}>.${note ? `\n> ${escapeMarkdown(note)}` : ''}`, allowedMentions: { users: [user.id] } });
      return;
    }

    if (sub === 'depositar' || sub === 'ajustar') {
      needBanker();
      const user = interaction.options.getUser('jugador', true);
      if (user.bot) throw new BankError('Los bots no tienen cuenta en el banco.');
      const note = cleanUserText(interaction.options.getString('nota') ?? '', 120);
      const name = await memberName(interaction, user);
      let text: string;
      if (sub === 'depositar') {
        const amount = amountOption(interaction);
        deposit(config, user.id, name, amount, me.userId, note);
        text = `🏦 Depósito de **${silver(amount)}** al banco de <@${user.id}>.`;
      } else {
        const amount = parseSignedSilver(interaction.options.getString('cantidad', true));
        if (amount === null || amount === 0) throw new BankError('No entiendo esa cantidad. Usa + o - delante: +500k, -1,5m.');
        adjust(config, user.id, name, amount, me.userId, note);
        text = `✏️ Ajuste de **${amount > 0 ? '+' : ''}${formatSilver(amount)}** a <@${user.id}>.`;
      }
      await interaction.reply({ content: `${text}${note ? `\n> ${escapeMarkdown(note)}` : ''}`, embeds: [balanceEmbed(config, { id: user.id, name, avatarUrl: user.displayAvatarURL() })], allowedMentions: { parse: [] } });
      return;
    }

    if (sub === 'tesoreria') {
      const raw = interaction.options.getString('cantidad');
      if (raw) {
        needBanker();
        const amount = parseSignedSilver(raw);
        if (amount === null || amount === 0) throw new BankError('No entiendo esa cantidad. Usa + para un ingreso y - para un gasto: +5m, -800k.');
        const note = cleanUserText(interaction.options.getString('nota') ?? '', 120);
        treasuryMove(config, amount, me.userId, note);
      }
      const totals = bankTotals(config.guildId);
      const recent = banker ? bankHistory(config.guildId, { limit: 50 }).filter((t) => t.treasury !== 0).slice(0, 5) : [];
      const owed = totals.cash + totals.bank;
      const embed = baseEmbed(config, 'Banco')
        .setTitle('🏛️ Tesorería del gremio')
        .setDescription(
          `${raw ? '💾 Movimiento registrado.\n' : ''}**${silver(totals.treasury)}**\n-# Plata que ingresa al gremio. Con ella se pagan los retiros de los miembros.`
        )
        .addFields(
          { name: 'Saldos de los miembros', value: `${silver(owed)}\n-# efectivo ${formatSilver(totals.cash)} · banco ${formatSilver(totals.bank)}`, inline: true },
          { name: 'Libre', value: `${silver(totals.treasury - owed)}\n-# tesorería menos saldos`, inline: true },
          { name: 'Retiros pendientes', value: totals.pendingCount ? `${totals.pendingCount} · ${silver(totals.pendingAmount)}` : 'Ninguno', inline: true }
        );
      if (recent.length) embed.addFields({ name: 'Últimos movimientos', value: recent.map((t) => txLine(t)).join('\n').slice(0, 1024) });
      await interaction.reply({ embeds: [embed], ...(raw ? {} : ephemeral), allowedMentions: { parse: [] } });
      return;
    }
  } catch (err) {
    await handleError(interaction, err);
  }
}

// ---------- Botones ----------

async function handleError(interaction: ChatInputCommandInteraction | ButtonInteraction | ModalSubmitInteraction, err: unknown) {
  const known = err instanceof BankError;
  if (!known) void reportError('Banco', err);
  const content = `⚠️ ${known ? err.message : 'Algo salió mal. Inténtalo de nuevo en un momento.'}`;
  if (interaction.deferred || interaction.replied) await interaction.followUp({ content, ...ephemeral }).catch(() => null);
  else await interaction.reply({ content, ...ephemeral }).catch(() => null);
}

/** Atiende los botones y formularios con prefijo bk_. */
export async function handleBankInteraction(interaction: ButtonInteraction | ModalSubmitInteraction, config: GuildConfig) {
  const [action, id] = interaction.customId.split(':');
  try {
    const r = getWithdrawal(interaction.guildId!, id);
    if (!r) throw new BankError('Esa solicitud ya no existe.');

    if (interaction.isButton() && action === 'bk_cancel') {
      await settleWithdrawal(interaction.client, interaction.guild!, config, id, 'cancelled', interaction.user.id);
      await interaction.update({ content: `↩️ Cancelaste el retiro de ${silver(r.amount)}.`, components: [] });
      return;
    }

    if (!['bk_paid', 'bk_rej', 'bk_rejm'].includes(action)) return;
    if (!isBanker(interaction, config)) throw new BankError('Solo los banqueros pueden pagar o rechazar retiros.');
    if (interaction.isButton() && action === 'bk_rej') {
      const modal = new ModalBuilder()
        .setCustomId(`bk_rejm:${id}`)
        .setTitle('Rechazar retiro')
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('reason').setLabel('Motivo (lo verá el miembro)').setStyle(TextInputStyle.Short).setMaxLength(200).setRequired(false)
          )
        );
      await interaction.showModal(modal);
      return;
    }
    if (interaction.isModalSubmit() && action === 'bk_rejm') {
      await interaction.deferUpdate();
      const reason = cleanUserText(interaction.fields.getTextInputValue('reason') || '', 200) || undefined;
      await settleWithdrawal(interaction.client, interaction.guild!, config, id, 'rejected', interaction.user.id, reason);
      return;
    }
    if (interaction.isButton() && action === 'bk_paid') {
      await interaction.deferUpdate();
      await settleWithdrawal(interaction.client, interaction.guild!, config, id, 'paid', interaction.user.id);
    }
  } catch (err) {
    await handleError(interaction, err);
  }
}
