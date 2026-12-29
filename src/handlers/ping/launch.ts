/**
 * Publicación de un ping desde el asistente: canal de destino, voz temporal, mención, mensaje,
 * hilo de builds y Mando del Caller.
 */
import {
  AttachmentBuilder,
  ButtonInteraction,
  ChannelType,
  Guild,
  MessageMentionOptions,
  PermissionFlagsBits,
  TextChannel,
  MessageFlags,
} from 'discord.js';
import { ActivePing, DraftPingSession, GuildConfig, RoleTemplate } from '../../types/ping';
import { ConfigManager } from '../../utils/configManager';
import { buildWizardStepMessage, mentionChoices, resolvePingRoleId, defaultMentionFor, trustedMention } from '../../utils/panelBuilder';
import { buildPingMessagePayload } from '../../utils/pingBuilder';
import { cleanupPingChannels } from '../../utils/pingSweeper';
import { coalesceRedraw } from '../../utils/redrawQueue';
import { generateBuildCard } from '../../utils/buildCard';
import { isPingChannel, missingPingPermissions, pingChannelCandidates, type PingChannelSource } from '../../utils/pingChannel';
import { CONTENT_LOCKED, getLimits, isContentLocked, PREMIUM_UPSELL } from '../../utils/plans';
import { baseEmbed, hexToInt, UI_COLORS } from '../../utils/ui';
import { clearCooldown, COOLDOWNS, takeCooldown } from '../../utils/security';
import { canMentionEveryone } from '../../utils/permissions';
import { draftSlot, formatUtc, nextUtcStartUnix } from '../../utils/pingTime';
import { cleanPartySize, voiceUserLimit } from '../../utils/party';
import { getOrInitDraft } from './shared';
import { langOf, t } from '../../utils/i18n';
import { callerPanel } from './mando';

// Texto de la mención y allowedMentions correspondiente, para que Discord no notifique a nadie más.
export function buildMention(
  draft: DraftPingSession,
  config: GuildConfig,
  title: string,
  callerCanMentionEveryone: boolean
): { content: string; allowedMentions: MessageMentionOptions } {
  const upperTitle = title.toUpperCase();
  const roleId = resolvePingRoleId(config, draft.contentTypeId);
  // @everyone y @here: si el Caller tiene el permiso o si un admin lo eligió para este contenido en el panel (y hay rol de Caller).
  const fixed = trustedMention(config, draft.contentTypeId);
  const may = (m: 'everyone' | 'here') => callerCanMentionEveryone || fixed === m;
  const lang = langOf(config);
  const call = t(lang, `¡SALE ${upperTitle}! ANÓTENSE ABAJO Y VAYAN EQUIPÁNDOSE`, `VAI SAIR ${upperTitle}! ENTREM ABAIXO E JÁ VÃO SE EQUIPANDO`);

  if (draft.mentionType === 'ROLE' && roleId) {
    return {
      content: `<@&${roleId}> — **${call}**`,
      allowedMentions: { roles: [roleId] },
    };
  }
  if (draft.mentionType === 'HERE' && may('here')) {
    return {
      content: `🔔 @here — **${call}**`,
      allowedMentions: { parse: ['everyone'] },
    };
  }
  if (draft.mentionType === 'EVERYONE' && may('everyone')) {
    return {
      content: `📢 @everyone — **¡MASS UP: ${upperTitle}!**`,
      allowedMentions: { parse: ['everyone'] },
    };
  }
  return { content: `⚔️ **${t(lang, `¡ARMANDO PARTY: ${upperTitle}!`, `MONTANDO PARTY: ${upperTitle}!`)}** ⚔️`, allowedMentions: { parse: [] } };
}

// Publica el ping: mensaje con banner y embed, voz temporal, hilo de builds y Mando del Caller.
/**
 * Dónde crear la voz temporal: la categoría del panel; si no hay, la del canal del ping; si
 * tampoco, la raíz del servidor. Solo vale un sitio donde el bot tenga Gestionar canales (así no
 * hace falta dárselo en todo el servidor). Devuelve el id de la categoría, null para la raíz, o
 * undefined si no tiene permiso en ninguno de los sitios posibles.
 */
async function pickVoiceParent(
  guild: Guild,
  configuredCategoryId: string | undefined,
  pingCategoryId: string | null
): Promise<string | null | undefined> {
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (!me) return undefined;
  const canCreateIn = async (categoryId: string) => {
    const cat = await guild.channels.fetch(categoryId).catch(() => null);
    return cat?.type === ChannelType.GuildCategory && cat.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels]);
  };
  // Si hay categoría configurada, se respeta: no se crea en otro sitio a espaldas del admin.
  if (configuredCategoryId) return (await canCreateIn(configuredCategoryId)) ? configuredCategoryId : undefined;
  if (pingCategoryId && (await canCreateIn(pingCategoryId))) return pingCategoryId;
  return me.permissions.has(PermissionFlagsBits.ManageChannels) ? null : undefined;
}

export async function launchOfficialPing(interaction: ButtonInteraction, config: GuildConfig, callerDisplayName: string) {
  const limits = getLimits(config);
  const lang = langOf(config);
  const full = () => ConfigManager.countOpenPings(config.guildId) >= limits.maxActivePings;
  const fullText = t(
    lang,
    `⚠️ Ya hay **${limits.maxActivePings} pings abiertos** en este servidor (límite de tu plan). Cierra alguno con \`/mando\` → **GG** antes de tirar otro.\n${PREMIUM_UPSELL}`,
    `⚠️ Já há **${limits.maxActivePings} pings abertos** neste servidor (limite do seu plano). Feche algum com \`/mando\` → **GG** antes de soltar outro.\n${PREMIUM_UPSELL}`
  );
  if (full()) {
    await interaction.reply({ content: fullText, flags: MessageFlags.Ephemeral });
    return;
  }

  // El plan venció con el asistente abierto: no se publica otro contenido sin que el Caller lo vea.
  const chosen = ConfigManager.getDraft(config.guildId, interaction.user.id)?.contentTypeId;
  if (chosen && isContentLocked(config, chosen)) {
    await interaction.update(buildWizardStepMessage(getOrInitDraft(config, interaction.user.id, callerDisplayName), config, interaction.guild));
    await interaction.followUp({
      content: `🔒 ${t(lang, CONTENT_LOCKED, 'Este conteúdo está bloqueado pelo limite do seu plano. Melhore o plano ou apague outro para usá-lo.')}\n${PREMIUM_UPSELL}`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const wait = takeCooldown(`publish:${config.guildId}:${interaction.user.id}`, COOLDOWNS.publishPing);
  if (wait > 0) {
    await interaction.reply({ content: t(lang, `⏳ Espera **${wait} s** antes de publicar otro ping.`, `⏳ Espere **${wait} s** antes de publicar outro ping.`), flags: MessageFlags.Ephemeral });
    return;
  }

  await interaction.deferUpdate();

  const draft = getOrInitDraft(config, interaction.user.id, callerDisplayName);
  const contentConfig = ConfigManager.getContentType(config.guildId, draft.contentTypeId) || config.contentTypes[0];

  // El ping usa siempre lo configurado en el panel para ese contenido.
  draft.title = contentConfig.name;
  draft.departureLocation = contentConfig.defaultZone;
  draft.gearTier = contentConfig.defaultGearTier;
  draft.mountRequired = contentConfig.defaultMount;
  draft.notes = '';
  // El aviso sí lo elige el Caller con el botón 🔔; si no vale para este contenido, el de por defecto.
  const choices = mentionChoices(config, contentConfig.id, canMentionEveryone(interaction));
  const wanted = mentionChoices(config, contentConfig.id, true).includes(draft.mentionType) ? draft.mentionType : defaultMentionFor(config, contentConfig.id);
  const mentionBlocked = !choices.includes(wanted);
  draft.mentionType = !mentionBlocked ? wanted : choices.includes('ROLE') ? 'ROLE' : 'NONE';
  draft.createVoice = contentConfig.createVoice !== false;
  draft.createThread = contentConfig.createThread !== false;

  // Dos Callers pueden publicar en el mismo milisegundo: el id no puede ser el de otro ping.
  let stamp = Date.now();
  while (ConfigManager.getPing(config.guildId, stamp.toString(36).toUpperCase())) stamp++;
  const pingId = stamp.toString(36).toUpperCase();
  const rolesToUse: RoleTemplate[] = JSON.parse(JSON.stringify(contentConfig.roles));
  const initialRoster: ActivePing['roster'] = {};
  for (const r of rolesToUse) initialRoster[r.id] = [];

  // Se recalcula al publicar: si la hora elegida ya pasó, sale al día siguiente.
  const slot = draftSlot(draft);
  const startTimeUnix = nextUtcStartUnix(slot);

  const newPing: ActivePing = {
    id: pingId,
    guildId: config.guildId,
    messageId: '',
    channelId: '',
    callerId: interaction.user.id,
    callerName: callerDisplayName,
    callerAvatarUrl: interaction.user.displayAvatarURL(),
    contentTypeId: contentConfig.id,
    contentName: contentConfig.name,
    title: draft.title || contentConfig.name,
    departureLocation: draft.departureLocation || contentConfig.defaultZone,
    gearTier: draft.gearTier || contentConfig.defaultGearTier,
    mountRequired: draft.mountRequired || contentConfig.defaultMount,
    startTimeUnix,
    timeLabel: formatUtc(slot),
    notes: draft.notes || '',
    roles: rolesToUse,
    ...(cleanPartySize(contentConfig.partySize) ? { partySize: contentConfig.partySize } : {}),
    roster: initialRoster,
    bench: [],
    absent: [],
    status: 'OPEN',
    createdAt: Date.now(),
  };

  // 1. Canal de texto de destino: el del contenido, si no el de pings por defecto y, si tampoco hay,
  // donde se usó /ping. Si un canal configurado ya no existe (o no es de texto) se pasa al siguiente
  // y se avisa al Caller para que un admin lo arregle en el panel.
  const fail = async (content: string) => {
    // No se consume el cooldown si no se llegó a publicar.
    clearCooldown(`publish:${config.guildId}:${interaction.user.id}`);
    await interaction.editReply({ content, embeds: [], components: [] });
  };
  if (!interaction.guild) {
    await fail(t(lang, '❌ Los pings solo se pueden publicar dentro de un servidor.', '❌ Os pings só podem ser publicados dentro de um servidor.'));
    return;
  }
  let targetChannel: TextChannel | null = null;
  let source: PingChannelSource = 'here';
  let channelWarning = '';
  for (const candidate of pingChannelCandidates(config, contentConfig.id, interaction.channelId)) {
    const ch = await interaction.guild.channels.fetch(candidate.channelId).catch(() => null);
    if (ch && isPingChannel(ch)) {
      targetChannel = ch as TextChannel;
      source = candidate.source;
      break;
    }
    if (candidate.source !== 'here' && !channelWarning) {
      channelWarning =
        candidate.source === 'content'
          ? t(
              lang,
              `⚠️ El canal configurado para **${contentConfig.name}** ya no existe o no es de texto. Pide a un admin que elija otro en el panel web (Contenidos).`,
              `⚠️ O canal configurado para **${contentConfig.name}** não existe mais ou não é de texto. Peça a um admin para escolher outro no painel web (Conteúdos).`
            )
          : t(
              lang,
              '⚠️ El canal de pings por defecto ya no existe o no es de texto. Pide a un admin que elija otro en el panel web (Ajustes).',
              '⚠️ O canal de pings padrão não existe mais ou não é de texto. Peça a um admin para escolher outro no painel web (Ajustes).'
            );
    }
  }
  if (!targetChannel) {
    await fail(
      t(
        lang,
        '❌ No hay un canal válido para este ping. Usa `/ping` en un canal de texto o pide a un admin que elija el canal del contenido en el panel web.',
        '❌ Não há um canal válido para este ping. Use `/ping` em um canal de texto ou peça a um admin para escolher o canal do conteúdo no painel web.'
      )
    );
    return;
  }
  newPing.channelId = targetChannel.id;

  // Si el canal lo eligió un admin en el panel basta con que el Caller lo vea (puede ser un canal de
  // solo lectura para los jugadores). Si es el canal del comando, el Caller tiene que poder escribir
  // ahí: si no, el bot publicaría por él donde no tiene permiso.
  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  const callerPerms = member ? targetChannel.permissionsFor(member) : null;
  const callerNeeds = source === 'here' ? [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] : [PermissionFlagsBits.ViewChannel];
  if (!callerPerms?.has(callerNeeds)) {
    await fail(
      source === 'here'
        ? t(lang, `⛔ No tienes permiso para escribir en <#${targetChannel.id}>, así que no puedo publicar ahí por ti.`, `⛔ Você não tem permissão para escrever em <#${targetChannel.id}>, então não posso publicar lá por você.`)
        : t(lang, `⛔ No puedes ver <#${targetChannel.id}>, el canal de pings de este contenido.`, `⛔ Você não pode ver <#${targetChannel.id}>, o canal de pings deste conteúdo.`)
    );
    return;
  }
  const me = interaction.guild.members.me;
  const botPerms = me ? targetChannel.permissionsFor(me) : null;
  const missing = missingPingPermissions(targetChannel, me);
  if (missing.length) {
    await fail(
      t(
        lang,
        `❌ Me faltan permisos en <#${targetChannel.id}>: ${missing.join(', ')}. Pide a un admin que me los dé o que cambie el canal en el panel web.`,
        `❌ Me faltam permissões em <#${targetChannel.id}>: ${missing.join(', ')}. Peça a um admin para dá-las ou mudar o canal no painel web.`
      )
    );
    return;
  }

  // Se guarda antes de crear nada en Discord: así ocupa su plaza del límite aunque otro Caller publique
  // a la vez, y si el bot se reinicia a medias la limpieza automática sabe qué voz borrar.
  if (full()) {
    await fail(fullText);
    return;
  }
  ConfigManager.savePing(config.guildId, newPing);

  // 2. Canal de voz temporal. Si no se puede crear, el ping sale igual y se avisa al Caller.
  let voiceWarning = '';
  if (draft.createVoice && interaction.guild) {
    const parentId = await pickVoiceParent(interaction.guild, config.voiceCategoryId, targetChannel.parentId);
    if (parentId === undefined) {
      voiceWarning = config.voiceCategoryId
        ? t(lang, '⚠️ No pude crear la voz temporal: me falta **Gestionar canales** en la categoría de voz elegida en el panel.', '⚠️ Não consegui criar a voz temporária: me falta **Gerenciar canais** na categoria de voz escolhida no painel.')
        : t(lang, '⚠️ No pude crear la voz temporal: elige en el panel una **categoría de voz** donde tenga **Gestionar canales**.', '⚠️ Não consegui criar a voz temporária: escolha no painel uma **categoria de voz** onde eu tenha **Gerenciar canais**.');
    } else {
      try {
        const voiceChannel = await interaction.guild.channels.create({
          name: `${contentConfig.emoji}︱${newPing.title.slice(0, 22)} (${callerDisplayName.slice(0, 12)})`,
          type: ChannelType.GuildVoice,
          parent: parentId ?? undefined,
          // 0 = sin límite. Quien tiene Mover miembros (staff) puede entrar aunque esté lleno.
          userLimit: voiceUserLimit(contentConfig.voiceLimit, newPing.roles, newPing.partySize),
          reason: `Voz temporal para el ping ${newPing.title} de ${callerDisplayName}`,
        });
        newPing.voiceChannelId = voiceChannel.id;
        ConfigManager.savePing(config.guildId, newPing);
      } catch (err) {
        voiceWarning = t(lang, '⚠️ No pude crear la voz temporal. Revisa mis permisos en la categoría de voz del panel.', '⚠️ Não consegui criar a voz temporária. Confira minhas permissões na categoria de voz do painel.');
        console.warn(`[${config.guildId}] No se pudo crear la voz temporal:`, (err as Error).message);
      }
    }
  }

  // 3. Mensaje del ping.
  const mention = buildMention(draft, config, newPing.title, canMentionEveryone(interaction));
  // Sin "Mencionar @everyone" en el canal, Discord muestra el texto pero no avisa a nadie.
  const mentionWarning =
    mention.allowedMentions.parse?.includes('everyone') && !botPerms?.has(PermissionFlagsBits.MentionEveryone)
      ? t(
          lang,
          `⚠️ El ping salió, pero no tengo el permiso **Mencionar @everyone, @here y todos los roles** en <#${targetChannel.id}>: Discord no avisó a nadie.`,
          `⚠️ O ping saiu, mas não tenho a permissão **Mencionar @everyone, @here e todos os cargos** em <#${targetChannel.id}>: o Discord não avisou ninguém.`
        )
      : mentionBlocked
        ? t(
            lang,
            '⚠️ No avisé con @everyone o @here: sin un **rol de Caller** en el panel (Ajustes), hace falta tener ese permiso en Discord.',
            '⚠️ Não avisei com @everyone ou @here: sem um **cargo de Caller** no painel (Ajustes), é preciso ter essa permissão no Discord.'
          )
        : '';

  const sentMsg = await (async () => {
    try {
      return await targetChannel.send({
        content: mention.content,
        allowedMentions: mention.allowedMentions,
        ...(await buildPingMessagePayload(newPing, contentConfig, config)),
      });
    } catch (err) {
      // No salió: se deshace todo para no dejar una voz huérfana ni una plaza ocupada.
      await cleanupPingChannels(interaction.guild!, newPing, 'El ping no se pudo publicar');
      ConfigManager.deletePing(config.guildId, newPing.id);
      clearCooldown(`publish:${config.guildId}:${interaction.user.id}`);
      throw err;
    }
  })();
  newPing.messageId = sentMsg.id;
  ConfigManager.savePing(config.guildId, newPing);

  // 4. Hilo de builds y swaps.
  if (draft.createThread) {
    try {
      const thread = await sentMsg.startThread({
        name: `⚔️ ${newPing.title.slice(0, 50)} — ${callerDisplayName}`.slice(0, 100),
        autoArchiveDuration: 60,
        reason: 'Hilo de builds, swaps y coordinación de la party',
      });
      newPing.threadId = thread.id;
      ConfigManager.savePing(config.guildId, newPing);

      const buildCard = await generateBuildCard(newPing.title, newPing.roles, lang).catch(() => null);
      await thread.send({
        files: buildCard ? [new AttachmentBuilder(buildCard, { name: 'builds.png' })] : [],
        embeds: [
          baseEmbed(config, t(lang, 'Hilo de la party', 'Tópico da party'))
            .setColor(hexToInt(contentConfig.accentColor))
            .setTitle(`💬 ${t(lang, 'Builds y swaps', 'Builds e swaps')} · ${newPing.title}`.slice(0, 256))
            .setDescription(
              [
                `👑 Caller: <@${newPing.callerId}>`,
                `📍 ${t(lang, 'Maseo en', 'Mass em')} **${newPing.departureLocation}** · <t:${newPing.startTimeUnix}:R>`,
                newPing.voiceChannelId ? `🔊 ${t(lang, 'Voz', 'Voz')}: <#${newPing.voiceChannelId}>` : '',
                '',
                t(lang, 'Pasa tu build si tienes dudas, avisa qué swaps llevas y coordina con el Caller.', 'Mande sua build se tiver dúvidas, avise quais swaps leva e combine com o Caller.'),
                t(lang, '-# Este hilo se borra solo cuando termina la actividad.', '-# Este tópico se apaga sozinho quando a atividade termina.'),
              ]
                .filter((l) => l !== null)
                .join('\n')
                .replace(/\n{3,}/g, '\n\n')
            ),
        ],
        allowedMentions: { parse: [] },
      });

      // Por la cola: ya se puede anotar gente mientras se crea el hilo.
      await coalesceRedraw(newPing.id, async () => void (await sentMsg.edit(await buildPingMessagePayload(newPing, contentConfig, config))));
    } catch (err) {
      console.warn(`[${config.guildId}] No se pudo crear el hilo:`, (err as Error).message);
    }
  }

  ConfigManager.clearDraft(config.guildId, interaction.user.id);

  // El Mando del Caller se envía en privado: en el ping público lo verían todos.
  const panel = callerPanel(config, newPing);
  await interaction.editReply({
    content: '',
    embeds: [
      baseEmbed(config, t(lang, 'Nuevo ping', 'Novo ping'))
        .setColor(UI_COLORS.success)
        .setTitle(t(lang, '✅ Ping publicado', '✅ Ping publicado'))
        .setDescription(
          `${contentConfig.emoji} **${newPing.title}** ${t(lang, 'en', 'em')} <#${newPing.channelId}>\n[${t(lang, 'Ir al ping', 'Ir para o ping')}](${sentMsg.url})` +
            (channelWarning ? `\n\n${channelWarning}` : '') +
            (voiceWarning ? `\n\n${voiceWarning}` : '') +
            (mentionWarning ? `\n\n${mentionWarning}` : '')
        ),
      ...panel.embeds,
    ],
    components: panel.components,
  });
}
