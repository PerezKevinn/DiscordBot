/**
 * Mando del Caller (privado: al publicar y con /mando): panel de control, cambio de hora
 * (caller_time:*) y acciones En ruta, ¡A voz!, GG y Cancelar (caller_action:*).
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  PermissionFlagsBits,
  MessageFlags,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
} from 'discord.js';
import { ActivePing, GuildConfig } from '../../types/ping';
import { ConfigManager } from '../../utils/configManager';
import { utcTimeSelects } from '../../utils/panelBuilder';
import { cleanupPingChannels, deletePingMessage } from '../../utils/pingSweeper';
import { baseEmbed, fitEmbed } from '../../utils/ui';
import { COOLDOWNS, takeCooldown } from '../../utils/security';
import { displayNameOf } from '../../utils/permissions';
import { formatUtc, nextUtcStartUnix } from '../../utils/pingTime';
import { pointsButton } from '../pointsHandler';
import { lootButton } from '../lootHandler';
import { ggCardButton } from '../ggCardHandler';
import { partyJoined, partyMax } from '../../utils/party';
import { isPingFinished, refreshActivePingMessage } from './shared';
import { Lang, langOf, t } from '../../utils/i18n';

const notCaller = (lang: Lang) => t(lang, '⛔ No eres el Caller de esta salida.', '⛔ Você não é o Caller desta saída.');

// Puede usar el Mando el Caller del ping o un oficial con Gestionar canales.
export function canCommandPing(
  interaction: { user: { id: string }; memberPermissions: Readonly<{ has(p: bigint): boolean }> | null },
  ping: ActivePing
): boolean {
  return interaction.user.id === ping.callerId || Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels));
}

// Botones de una salida terminada: repartir puntos y repartir loot (los que estén activados).
export function finishedButtons(config: GuildConfig, ping: ActivePing): ButtonBuilder[] {
  return [pointsButton(config, ping), lootButton(config, ping)].filter((b): b is ButtonBuilder => b !== null);
}

// Botones que se muestran al terminar: los de reparto y la tarjeta del GG para compartir.
function finishedRowButtons(config: GuildConfig, ping: ActivePing): ButtonBuilder[] {
  const card = ggCardButton(ping, langOf(config));
  return card ? [...finishedButtons(config, ping), card] : finishedButtons(config, ping);
}

// Controles del Caller para un ping (mensaje efímero). `notice` es el resultado de la última acción.
export function callerPanel(config: GuildConfig, ping: ActivePing, notice?: string) {
  const lang = langOf(config);
  const joined = partyJoined(ping);
  const max = partyMax(ping.roles, ping.partySize);

  // Salida terminada: lo único que queda por hacer es repartir los puntos y el loot.
  if (isPingFinished(ping)) {
    const hasSplits = finishedButtons(config, ping).length > 0;
    const btns = finishedRowButtons(config, ping);
    const head = notice ? `${notice}\n` : '';
    return {
      content: hasSplits
        ? t(
            lang,
            `${head}🔒 **${ping.title}** ya terminó (${joined} anotados · ${ping.bench.length} en banca). Reparte o corrige los puntos y el loot:`,
            `${head}🔒 **${ping.title}** já terminou (${joined} inscritos · ${ping.bench.length} na reserva). Distribua ou corrija os pontos e o loot:`
          )
        : t(lang, `${head}🔒 **${ping.title}** ya terminó.`, `${head}🔒 **${ping.title}** já terminou.`),
      embeds: [],
      components: btns.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(btns)] : [],
    };
  }

  const embed = baseEmbed(config, t(lang, 'Mando del Caller', 'Controle do Caller'))
    .setTitle(`👑 ${ping.title}`.slice(0, 256))
    .setDescription(
      (lang === 'pt'
        ? [
            `📍 <#${ping.channelId}> · ${ping.status === 'IN_PROGRESS' ? '⚔️ **A caminho**' : '🟢 Aberto'}`,
            `👥 **${joined}${max ? `/${max}` : ''}** inscritos · ${ping.bench.length} na reserva`,
            `⏰ Saída <t:${ping.startTimeUnix}:R>`,
            '',
            '**A caminho:** marca que já saíram',
            '**Pra voz!:** menciona todos os inscritos no tópico do ping',
            '**Mudar hora:** muda a saída sem fechar o ping',
            '**GG / Cancelar:** fecha o ping e apaga a voz e o tópico',
            '',
            '-# Só você vê isto. Se fechar, abra de novo com `/mando`.',
          ]
        : [
            `📍 <#${ping.channelId}> · ${ping.status === 'IN_PROGRESS' ? '⚔️ **En ruta**' : '🟢 Abierto'}`,
            `👥 **${joined}${max ? `/${max}` : ''}** anotados · ${ping.bench.length} en banca`,
            `⏰ Salida <t:${ping.startTimeUnix}:R>`,
            '',
            '**En ruta:** marca que ya salieron',
            '**¡A voz!:** menciona a todos los anotados en el hilo del ping',
            '**Cambiar hora:** mueve la salida sin cerrar el ping',
            '**GG / Cancelar:** cierra el ping y borra voz e hilo',
            '',
            '-# Solo tú ves esto. Si lo cierras, vuelve a abrirlo con `/mando`.',
          ]
      ).join('\n')
    );
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`caller_action:in_progress:${ping.id}`)
      .setLabel(t(lang, 'En ruta', 'A caminho'))
      .setEmoji('⚔️')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(ping.status === 'IN_PROGRESS'),
    new ButtonBuilder().setCustomId(`caller_action:notify_voice:${ping.id}`).setLabel(t(lang, '¡A voz!', 'Pra voz!')).setEmoji('📢').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`caller_action:close:${ping.id}`).setLabel('GG').setEmoji('🔒').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`caller_action:cancel:${ping.id}`).setLabel(t(lang, 'Cancelar', 'Cancelar')).setEmoji('🗑️').setStyle(ButtonStyle.Danger)
  );
  // Fila aparte: Discord admite como máximo 5 botones por fila
  const timeRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`caller_time:open:${ping.id}`)
      .setLabel(t(lang, 'Cambiar hora', 'Mudar hora'))
      .setEmoji('⏰')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(ping.status !== 'OPEN')
  );
  return { content: notice ?? '', embeds: [fitEmbed(embed)], components: [row, timeRow] };
}

/**
 * Cambio de hora de un ping publicado. La hora elegida viaja en los customId de los menús y
 * del botón de guardar, así que no hace falta guardar estado mientras el Caller decide.
 *   caller_time:open:<ping>              abre el selector con la hora actual
 *   caller_time:h:<ping>:<minuto>        menú de hora (conserva el minuto elegido)
 *   caller_time:m:<ping>:<hora>          menú de minuto (conserva la hora elegida)
 *   caller_time:ok:<ping>:<hora>:<min>   guarda
 *   caller_time:back:<ping>              vuelve al Mando sin cambiar nada
 */
function callerTimePanel(config: GuildConfig, ping: ActivePing, slot: { hour: number; minute: number }) {
  const start = nextUtcStartUnix(slot);
  const lang = langOf(config);
  const embed = baseEmbed(config, t(lang, 'Mando del Caller', 'Controle do Caller'))
    .setTitle(`⏰ ${t(lang, 'Cambiar hora', 'Mudar hora')} · ${ping.title}`.slice(0, 256))
    .setDescription(
      [
        `${t(lang, 'Ahora', 'Agora')}: **${ping.timeLabel || formatUtc(draftSlotFromUnix(ping.startTimeUnix))}** · <t:${ping.startTimeUnix}:t> (<t:${ping.startTimeUnix}:R>)`,
        `${t(lang, 'Nueva', 'Nova')}: **${formatUtc(slot)}** · <t:${start}:t> (<t:${start}:R>)`,
        '',
        t(
          lang,
          '-# Si la hora elegida ya pasó hoy, la salida queda para mañana. Los anotados se mantienen y se avisa en el hilo.',
          '-# Se a hora escolhida já passou hoje, a saída fica para amanhã. Os inscritos continuam e o tópico é avisado.'
        ),
      ].join('\n')
    );
  const [hourRow, minuteRow] = utcTimeSelects(`caller_time:h:${ping.id}:${slot.minute}`, `caller_time:m:${ping.id}:${slot.hour}`, slot, lang);
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`caller_time:ok:${ping.id}:${slot.hour}:${slot.minute}`)
      .setLabel(`${t(lang, 'Guardar', 'Salvar')} ${formatUtc(slot)}`)
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success)
      .setDisabled(start === ping.startTimeUnix),
    new ButtonBuilder().setCustomId(`caller_time:back:${ping.id}`).setLabel(t(lang, 'Volver', 'Voltar')).setStyle(ButtonStyle.Secondary)
  );
  return { content: '', embeds: [fitEmbed(embed)], components: [hourRow, minuteRow, buttons] };
}

/** Hora y minuto UTC de un instante (para preseleccionar la hora actual del ping). */
function draftSlotFromUnix(unix: number) {
  const d = new Date(unix * 1000);
  return { hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}

/** Menús y botones de caller_time:* */
export async function handleCallerTime(interaction: ButtonInteraction | StringSelectMenuInteraction, config: GuildConfig) {
  const [, step, pingId, a, b] = interaction.customId.split(':');
  const ping = ConfigManager.getPing(config.guildId, pingId);
  const lang = langOf(config);
  if (!ping) {
    await interaction.update({ content: t(lang, '⚠️ Esa salida ya no está guardada.', '⚠️ Essa saída não está mais salva.'), embeds: [], components: [] });
    return;
  }
  if (!canCommandPing(interaction, ping)) {
    await interaction.reply({ content: notCaller(lang), flags: MessageFlags.Ephemeral });
    return;
  }
  if (step === 'back') {
    await interaction.update({ ...callerPanel(config, ping), allowedMentions: { parse: [] } });
    return;
  }
  // Solo antes de salir: en ruta o terminada ya no tiene sentido mover la hora
  if (ping.status !== 'OPEN') {
    await interaction.update({ ...callerPanel(config, ping, t(lang, '⚠️ La hora solo se puede cambiar mientras el ping está abierto.', '⚠️ A hora só pode ser mudada enquanto o ping está aberto.')), allowedMentions: { parse: [] } });
    return;
  }

  const num = (v: string | undefined, max: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
  };
  const current = draftSlotFromUnix(ping.startTimeUnix);
  let slot = current;
  if (step === 'h' && interaction.isStringSelectMenu()) slot = { hour: num(interaction.values[0], 23) ?? current.hour, minute: num(a, 59) ?? current.minute };
  if (step === 'm' && interaction.isStringSelectMenu()) slot = { hour: num(a, 23) ?? current.hour, minute: num(interaction.values[0], 59) ?? current.minute };

  if (step !== 'ok') {
    await interaction.update({ ...callerTimePanel(config, ping, slot), allowedMentions: { parse: [] } });
    return;
  }

  const hour = num(a, 23);
  const minute = num(b, 59);
  if (hour === null || minute === null) {
    await interaction.update({ ...callerTimePanel(config, ping, current), allowedMentions: { parse: [] } });
    return;
  }
  const before = ping.startTimeUnix;
  ping.startTimeUnix = nextUtcStartUnix({ hour, minute });
  ping.timeLabel = formatUtc({ hour, minute });
  ConfigManager.savePing(config.guildId, ping);
  console.log(`⏰ [${config.guildId}] Ping ${ping.id} "${ping.title}": hora cambiada a ${ping.timeLabel} por ${displayNameOf(interaction)}`);

  // Primero se responde (Discord da 3 s) y después se rehace el mensaje del ping, que tarda más
  await interaction.update({
    ...callerPanel(config, ping, t(lang, `✅ Salida movida a **${ping.timeLabel}** (<t:${ping.startTimeUnix}:R>).`, `✅ Saída mudada para **${ping.timeLabel}** (<t:${ping.startTimeUnix}:R>).`)),
    allowedMentions: { parse: [] },
  });
  await refreshActivePingMessage(interaction, config, ping);

  // Aviso en el hilo, sin mencionar a nadie: quien sigue el hilo ya recibe la notificación
  if (ping.threadId) {
    const thread = await interaction.guild?.channels.fetch(ping.threadId).catch(() => null);
    if (thread?.isThread()) {
      if (thread.archived) await thread.setArchived(false).catch(() => null);
      await thread
        .send({
          content: t(
            lang,
            `⏰ El Caller cambió la hora de salida: **${ping.timeLabel}** · <t:${ping.startTimeUnix}:t> (<t:${ping.startTimeUnix}:R>). Antes era <t:${before}:t>.`,
            `⏰ O Caller mudou a hora de saída: **${ping.timeLabel}** · <t:${ping.startTimeUnix}:t> (<t:${ping.startTimeUnix}:R>). Antes era <t:${before}:t>.`
          ),
          allowedMentions: { parse: [] },
        })
        .catch(() => null);
    }
  }
}

// Pings que creó este usuario: abiertos, o terminados con puntos por repartir. Solo los suyos,
// aunque sea oficial: los oficiales gestionan los de otros desde el panel web.
function commandablePings(interaction: ChatInputCommandInteraction, config: GuildConfig): ActivePing[] {
  return Object.values(ConfigManager.getActivePings(config.guildId))
    .filter((p) => p.status === 'OPEN' || p.status === 'IN_PROGRESS' || (p.status === 'CLOSED' && finishedButtons(config, p).length > 0))
    .filter((p) => p.callerId === interaction.user.id)
    .sort((a, b) => Number(isPingFinished(a)) - Number(isPingFinished(b)) || b.createdAt - a.createdAt)
    .slice(0, 25);
}

// /mando: abre el Mando del Caller, o un selector si tiene varios pings.
export async function handleMandoCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const pings = commandablePings(interaction, config);
  const lang = langOf(config);
  if (pings.length === 0) {
    await interaction.reply({ content: t(lang, 'No tienes pings abiertos ni puntos o loot por repartir.', 'Você não tem pings abertos nem pontos ou loot para distribuir.'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (pings.length === 1) {
    await interaction.reply({ ...callerPanel(config, pings[0]), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return;
  }
  const status = (p: ActivePing) =>
    p.status === 'CLOSED' ? t(lang, 'Terminado · puntos', 'Encerrado · pontos') : p.status === 'IN_PROGRESS' ? t(lang, 'En ruta', 'A caminho') : t(lang, 'Abierto', 'Aberto');
  const select = new StringSelectMenuBuilder()
    .setCustomId('mando_select')
    .setPlaceholder(t(lang, 'Elige la salida', 'Escolha a saída'))
    .addOptions(
      pings.map((p) => ({
        label: p.title.slice(0, 100),
        value: p.id,
        description: `${status(p)} · ${p.contentName}${p.timeLabel ? ` · ${p.timeLabel}` : ''}`.slice(0, 100),
      }))
    );
  await interaction.reply({
    content: t(lang, '👑 ¿Qué salida quieres mandar?', '👑 Qual saída você quer comandar?'),
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select)],
    flags: MessageFlags.Ephemeral,
  });
}

// Acciones del Mando: En ruta, ¡A voz!, GG y Cancelar.
export async function handleCallerStatusAction(interaction: ButtonInteraction, config: GuildConfig) {
  const [, subAction, pingId] = interaction.customId.split(':');
  const ping = ConfigManager.getPing(config.guildId, pingId);
  const lang = langOf(config);

  if (!ping) {
    await interaction.update({ content: t(lang, '⚠️ Ping no encontrado.', '⚠️ Ping não encontrado.'), components: [] });
    return;
  }

  // Se vuelven a comprobar los permisos: el customId del Mando no es secreto.
  const isCaller = interaction.user.id === ping.callerId;
  const isOfficer = interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels);
  if (!isCaller && !isOfficer) {
    await interaction.reply({ content: notCaller(lang), flags: MessageFlags.Ephemeral });
    return;
  }

  if (subAction === 'notify_voice') {
    if (isPingFinished(ping)) {
      await interaction.update({ ...callerPanel(config, ping), allowedMentions: { parse: [] } });
      return;
    }
    const wait = takeCooldown(`notify:${ping.id}`, COOLDOWNS.notifyVoice);
    if (wait > 0) {
      await interaction.update({ ...callerPanel(config, ping, t(lang, `⏳ Ya llamaste a voz hace poco. Espera ${wait} s.`, `⏳ Você já chamou pra voz há pouco. Espere ${wait} s.`)), allowedMentions: { parse: [] } });
      return;
    }
    const allUserIds = new Set<string>();
    for (const list of Object.values(ping.roster)) for (const u of list) allUserIds.add(u.userId);
    for (const u of ping.bench) allUserIds.add(u.userId);

    if (allUserIds.size === 0) {
      await interaction.update({ ...callerPanel(config, ping, t(lang, '⚠️ Todavía no se anotó nadie para taggear.', '⚠️ Ninguém se inscreveu ainda para marcar.')), allowedMentions: { parse: [] } });
      return;
    }

    // Buscar el hilo, reabrirlo y escribir puede pasar de los 3 s que da Discord para responder:
    // se confirma ya la interacción y el resultado se pone después con editReply.
    await interaction.deferUpdate();

    // En el hilo del ping para no saturar el canal; si no hay hilo o falla, en el canal del ping.
    // Nunca en interaction.channel: el Mando es privado y puede estar abierto en otro canal (/mando).
    const ids = Array.from(allUserIds);
    const voiceText = ping.voiceChannelId ? t(lang, ` al canal de voz <#${ping.voiceChannelId}>`, ` no canal de voz <#${ping.voiceChannelId}>`) : t(lang, ' a voz', ' na voz');
    const message = {
      content: t(
        lang,
        `🎺 **¡A VOZ TODO EL MUNDO — ${ping.title.toUpperCase()}!**\nEl Caller <@${ping.callerId}> los quiere YA en${voiceText} y montados en \`${ping.departureLocation}\`:\n${ids.map((id) => `<@${id}>`).join(' ')}`,
        `🎺 **TODO MUNDO PRA VOZ — ${ping.title.toUpperCase()}!**\nO Caller <@${ping.callerId}> quer vocês JÁ${voiceText} e montados em \`${ping.departureLocation}\`:\n${ids.map((id) => `<@${id}>`).join(' ')}`
      ),
      allowedMentions: { users: ids.slice(0, 100) },
    };
    const sendTo = async (channelId: string | undefined) => {
      if (!channelId) return false;
      const ch = await interaction.guild?.channels.fetch(channelId).catch(() => null);
      if (!ch || !ch.isTextBased() || !('send' in ch)) return false;
      // Un hilo archivado se reabre al escribir, salvo que esté bloqueado.
      if (ch.isThread() && ch.archived) await ch.setArchived(false).catch(() => null);
      return ch
        .send(message)
        .then(() => true)
        .catch(() => false);
    };
    const where = (await sendTo(ping.threadId)) ? ping.threadId : (await sendTo(ping.channelId)) ? ping.channelId : null;
    await interaction.editReply({
      ...callerPanel(
        config,
        ping,
        where
          ? t(lang, `✅ Taggeé a toda la party en <#${where}> para que entren a voz.`, `✅ Marquei a party toda em <#${where}> para entrarem na voz.`)
          : t(lang, `❌ No pude escribir en <#${ping.channelId}>.`, `❌ Não consegui escrever em <#${ping.channelId}>.`)
      ),
      allowedMentions: { parse: [] },
    });
    return;
  }

  if (subAction === 'in_progress') {
    if (!isPingFinished(ping)) {
      ping.status = 'IN_PROGRESS';
      ConfigManager.savePing(config.guildId, ping);
    }
    await interaction.update({ ...callerPanel(config, ping, isPingFinished(ping) ? undefined : t(lang, '⚔️ Party marcada como **EN RUTA**.', '⚔️ Party marcada como **A CAMINHO**.')), allowedMentions: { parse: [] } });
    await refreshActivePingMessage(interaction, config, ping);
    return;
  }

  if (subAction === 'close' || subAction === 'cancel') {
    // Se pulsó un Mando antiguo y la salida ya está cerrada.
    if (isPingFinished(ping)) {
      await interaction.update({ ...callerPanel(config, ping), allowedMentions: { parse: [] } });
      return;
    }
    ping.status = subAction === 'close' ? 'CLOSED' : 'CANCELLED';
    ping.closedAt = Date.now();
    // Quién lo cerró queda en el ping, en el registro de auditoría de Discord y en los logs.
    const who = displayNameOf(interaction);
    const role = interaction.user.id === ping.callerId ? 'Caller' : 'oficial';
    ping.closedBy = interaction.user.id;
    ping.closedByName = who;
    ping.closedVia = 'discord';
    const action = subAction === 'close' ? 'GG' : 'Salida cancelada';
    const reason = `${action} por ${who} (${role}, ${interaction.user.id})`.slice(0, 500);

    ConfigManager.savePing(config.guildId, ping);
    console.log(`🔒 [${config.guildId}] Ping ${ping.id} "${ping.title}": ${reason}`);
    const hasSplits = finishedButtons(config, ping).length > 0;
    const btns = finishedRowButtons(config, ping);
    // Se responde antes de borrar la voz y el hilo: si el Mando se abrió dentro de alguno de los
    // dos, su mensaje desaparece con él y editarlo después daría "Unknown Message".
    await interaction.update({
      content:
        subAction === 'close'
          ? t(
              lang,
              `🔒 **¡GG!** Salida terminada; borré la voz y el hilo.${hasSplits ? '\nAhora reparte los puntos y el loot de los que fueron, y comparte la tarjeta del GG:' : '\nComparte la tarjeta del GG con tu gremio:'}`,
              `🔒 **GG!** Saída encerrada; apaguei a voz e o tópico.${hasSplits ? '\nAgora distribua os pontos e o loot de quem foi, e compartilhe o card do GG:' : '\nCompartilhe o card do GG com sua guilda:'}`
            )
          : t(lang, '🔴 Salida cancelada (F); borré el ping, la voz y el hilo.', '🔴 Saída cancelada (F); apaguei o ping, a voz e o tópico.'),
      embeds: [],
      components: btns.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(btns)] : [],
    });
    if (interaction.guild) await cleanupPingChannels(interaction.guild, ping, reason);
    // cleanupPingChannels puede cambiar el ping (p. ej. quitar los ids borrados): se guarda otra vez.
    ConfigManager.savePing(config.guildId, ping);
    // Cancelada: no hay puntos que repartir y el mensaje se borra ya.
    if (subAction === 'cancel' && interaction.guild) await deletePingMessage(interaction.guild, ping);
    else await refreshActivePingMessage(interaction, config, ping);
  }
}
