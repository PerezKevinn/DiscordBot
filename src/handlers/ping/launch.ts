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
import { mentionChoices, resolvePingRoleId, defaultMentionFor } from '../../utils/panelBuilder';
import { buildPingMessagePayload } from '../../utils/pingBuilder';
import { generateBuildCard } from '../../utils/buildCard';
import { isPingChannel, missingPingPermissions, pingChannelCandidates, type PingChannelSource } from '../../utils/pingChannel';
import { getLimits, PREMIUM_UPSELL } from '../../utils/plans';
import { baseEmbed, hexToInt, UI_COLORS } from '../../utils/ui';
import { clearCooldown, COOLDOWNS, takeCooldown } from '../../utils/security';
import { canMentionEveryone } from '../../utils/permissions';
import { draftSlot, formatUtc, nextUtcStartUnix } from '../../utils/pingTime';
import { cleanPartySize, voiceUserLimit } from '../../utils/party';
import { getOrInitDraft } from './shared';
import { callerPanel } from './mando';

// Texto de la mención y allowedMentions correspondiente, para que Discord no notifique a nadie más.
function buildMention(
  draft: DraftPingSession,
  config: GuildConfig,
  title: string,
  callerCanMentionEveryone: boolean
): { content: string; allowedMentions: MessageMentionOptions } {
  const upperTitle = title.toUpperCase();
  const roleId = resolvePingRoleId(config, draft.contentTypeId);
  // @everyone y @here: si el Caller tiene el permiso o si un admin lo eligió para este contenido en el panel.
  const fixed = config.pingMentions?.[draft.contentTypeId];
  const may = (m: 'everyone' | 'here') => callerCanMentionEveryone || fixed === m;

  if (draft.mentionType === 'ROLE' && roleId) {
    return {
      content: `<@&${roleId}> — **¡SALE ${upperTitle}! ANÓTENSE ABAJO Y VAYAN EQUIPÁNDOSE**`,
      allowedMentions: { roles: [roleId] },
    };
  }
  if (draft.mentionType === 'HERE' && may('here')) {
    return {
      content: `🔔 @here — **¡SALE ${upperTitle}! ANÓTENSE ABAJO Y VAYAN EQUIPÁNDOSE**`,
      allowedMentions: { parse: ['everyone'] },
    };
  }
  if (draft.mentionType === 'EVERYONE' && may('everyone')) {
    return {
      content: `📢 @everyone — **¡MASS UP: ${upperTitle}!**`,
      allowedMentions: { parse: ['everyone'] },
    };
  }
  return { content: `⚔️ **¡ARMANDO PARTY: ${upperTitle}!** ⚔️`, allowedMentions: { parse: [] } };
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
  if (ConfigManager.countOpenPings(config.guildId) >= limits.maxActivePings) {
    await interaction.reply({
      content: `⚠️ Ya hay **${limits.maxActivePings} pings abiertos** en este servidor (límite de tu plan). Cierra alguno con \`/mando\` → **GG** antes de tirar otro.\n${PREMIUM_UPSELL}`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const wait = takeCooldown(`publish:${config.guildId}:${interaction.user.id}`, COOLDOWNS.publishPing);
  if (wait > 0) {
    await interaction.reply({ content: `⏳ Espera **${wait} s** antes de publicar otro ping.`, flags: MessageFlags.Ephemeral });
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
  if (!mentionChoices(config, contentConfig.id, true).includes(draft.mentionType)) draft.mentionType = defaultMentionFor(config, contentConfig.id);
  draft.createVoice = contentConfig.createVoice !== false;
  draft.createThread = contentConfig.createThread !== false;

  const pingId = `${Date.now().toString(36).toUpperCase()}`;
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
    await fail('❌ Los pings solo se pueden publicar dentro de un servidor.');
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
          ? `⚠️ El canal configurado para **${contentConfig.name}** ya no existe o no es de texto. Pide a un admin que elija otro en el panel web (Contenidos).`
          : '⚠️ El canal de pings por defecto ya no existe o no es de texto. Pide a un admin que elija otro en el panel web (Ajustes).';
    }
  }
  if (!targetChannel) {
    await fail('❌ No hay un canal válido para este ping. Usa `/ping` en un canal de texto o pide a un admin que elija el canal del contenido en el panel web.');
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
        ? `⛔ No tienes permiso para escribir en <#${targetChannel.id}>, así que no puedo publicar ahí por ti.`
        : `⛔ No puedes ver <#${targetChannel.id}>, el canal de pings de este contenido.`
    );
    return;
  }
  const me = interaction.guild.members.me;
  const botPerms = me ? targetChannel.permissionsFor(me) : null;
  const missing = missingPingPermissions(targetChannel, me);
  if (missing.length) {
    await fail(`❌ Me faltan permisos en <#${targetChannel.id}>: ${missing.join(', ')}. Pide a un admin que me los dé o que cambie el canal en el panel web.`);
    return;
  }

  // 2. Canal de voz temporal. Si no se puede crear, el ping sale igual y se avisa al Caller.
  let voiceWarning = '';
  if (draft.createVoice && interaction.guild) {
    const parentId = await pickVoiceParent(interaction.guild, config.voiceCategoryId, targetChannel.parentId);
    if (parentId === undefined) {
      voiceWarning = config.voiceCategoryId
        ? '⚠️ No pude crear la voz temporal: me falta **Gestionar canales** en la categoría de voz elegida en el panel.'
        : '⚠️ No pude crear la voz temporal: elige en el panel una **categoría de voz** donde tenga **Gestionar canales**.';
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
      } catch (err) {
        voiceWarning = '⚠️ No pude crear la voz temporal. Revisa mis permisos en la categoría de voz del panel.';
        console.warn(`[${config.guildId}] No se pudo crear la voz temporal:`, (err as Error).message);
      }
    }
  }

  // 3. Mensaje del ping.
  const messagePayload = await buildPingMessagePayload(newPing, contentConfig, config);
  const mention = buildMention(draft, config, newPing.title, canMentionEveryone(interaction));
  // Sin "Mencionar @everyone" en el canal, Discord muestra el texto pero no avisa a nadie.
  const mentionWarning =
    mention.allowedMentions.parse?.includes('everyone') && !botPerms?.has(PermissionFlagsBits.MentionEveryone)
      ? `⚠️ El ping salió, pero no tengo el permiso **Mencionar @everyone, @here y todos los roles** en <#${targetChannel.id}>: Discord no avisó a nadie.`
      : '';

  const sentMsg = await targetChannel.send({
    content: mention.content,
    allowedMentions: mention.allowedMentions,
    ...messagePayload,
  });
  newPing.messageId = sentMsg.id;

  // 4. Hilo de builds y swaps.
  if (draft.createThread) {
    try {
      const thread = await sentMsg.startThread({
        name: `⚔️ ${newPing.title.slice(0, 50)} — ${callerDisplayName}`.slice(0, 100),
        autoArchiveDuration: 60,
        reason: 'Hilo de builds, swaps y coordinación de la party',
      });
      newPing.threadId = thread.id;

      const buildCard = await generateBuildCard(newPing.title, newPing.roles).catch(() => null);
      await thread.send({
        files: buildCard ? [new AttachmentBuilder(buildCard, { name: 'builds.png' })] : [],
        embeds: [
          baseEmbed(config, 'Hilo de la party')
            .setColor(hexToInt(contentConfig.accentColor))
            .setTitle(`💬 Builds y swaps · ${newPing.title}`.slice(0, 256))
            .setDescription(
              [
                `👑 Caller: <@${newPing.callerId}>`,
                `📍 Masa en **${newPing.departureLocation}** · <t:${newPing.startTimeUnix}:R>`,
                newPing.voiceChannelId ? `🔊 Voz: <#${newPing.voiceChannelId}>` : '',
                '',
                'Pasa tu build si tienes dudas, avisa qué swaps llevas y coordina con el Caller.',
                '-# Este hilo se borra solo cuando termina la actividad.',
              ]
                .filter((l) => l !== null)
                .join('\n')
                .replace(/\n{3,}/g, '\n\n')
            ),
        ],
        allowedMentions: { parse: [] },
      });

      await sentMsg.edit(await buildPingMessagePayload(newPing, contentConfig, config));
    } catch (err) {
      console.warn(`[${config.guildId}] No se pudo crear el hilo:`, (err as Error).message);
    }
  }

  ConfigManager.savePing(config.guildId, newPing);
  ConfigManager.clearDraft(config.guildId, interaction.user.id);

  // El Mando del Caller se envía en privado: en el ping público lo verían todos.
  const panel = callerPanel(config, newPing);
  await interaction.editReply({
    content: '',
    embeds: [
      baseEmbed(config, 'Nuevo ping')
        .setColor(UI_COLORS.success)
        .setTitle('✅ Ping publicado')
        .setDescription(
          `${contentConfig.emoji} **${newPing.title}** en <#${newPing.channelId}>\n[Ir al ping](${sentMsg.url})` +
            (channelWarning ? `\n\n${channelWarning}` : '') +
            (voiceWarning ? `\n\n${voiceWarning}` : '') +
            (mentionWarning ? `\n\n${mentionWarning}` : '')
        ),
      ...panel.embeds,
    ],
    components: panel.components,
  });
}
