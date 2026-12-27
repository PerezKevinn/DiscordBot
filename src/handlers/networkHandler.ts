/**
 * /red: la red de gremios MassUp (ver utils/network.ts).
 *
 *   /red publicar tipo mensaje [hora] [ip_minima] [plazas] [pago]   publica un anuncio (24 h)
 *   /red cerrar anuncio                                             cierra un anuncio propio antes de tiempo
 *   /red configurar [canal] [desactivar]                            canal y tipos que se reciben (Gestionar servidor)
 *   /red-admin vetar|permitir|quitar                                solo el dueño del bot
 *
 * Cada anuncio sale en el canal de la red de los servidores del mismo servidor de Albion con
 * los botones «Me interesa» (avisa por privado a quien publicó) y «Reportar». Al cerrarse, caducar
 * o quitarse, el bot edita todas las copias para quitar los botones.
 */
import {
  ActionRowBuilder,
  AutocompleteInteraction,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  GuildMember,
  MessageFlags,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
} from 'discord.js';
import { GuildConfig } from '../types/ping';
import { SERVER_LABEL } from '../utils/albion';
import { albionSettings } from '../utils/albionLinks';
import { reportError, reportInfo } from '../utils/alerts';
import { ConfigManager } from '../utils/configManager';
import {
  addDelivery,
  addInterest,
  addReport,
  cleanPostText,
  createPost,
  deliveriesOf,
  getPost,
  isBanned,
  KIND_INFO,
  NETWORK_KINDS,
  NETWORK_POST_LIMITS,
  NetworkKind,
  NetworkPost,
  openPostsOf,
  pruneOldPosts,
  receivedKinds,
  REPORTS_TO_HIDE,
  setBanned,
  setPostStatus,
  shouldReceive,
  takeExpired,
} from '../utils/network';
import { getEffectiveTier, tierLabel } from '../utils/plans';
import { takeCooldown } from '../utils/security';
import { UI_COLORS } from '../utils/ui';

export const NETWORK_PREFIX = 'net_';
const INTEREST = `${NETWORK_PREFIX}int`;
const REPORT = `${NETWORK_PREFIX}rep`;
const KINDS_MENU = `${NETWORK_PREFIX}kinds`;
/** Tiempo mínimo entre dos anuncios del mismo servidor. */
const PUBLISH_COOLDOWN_MS = 10 * 60 * 1000;
const SWEEP_EVERY_MS = 5 * 60 * 1000;

const KIND_COLORS: Record<NetworkKind, number> = {
  mercs_wanted: 0xe76f51,
  mercs_offer: 0x2a9d8f,
  alliance: 0x9d4edd,
  recruit: 0xd4af37,
};

const STATUS_LABEL = { closed: 'Cerrado', expired: 'Caducado', removed: 'Retirado' } as const;

const ephemeral = (content: string) => ({ content, flags: MessageFlags.Ephemeral as const, allowedMentions: { parse: [] as [] } });

// ---------- Mensaje del anuncio ----------

/** Embed de un anuncio. Si no está abierto, sale en gris y marcado como cerrado. */
export function buildPostEmbed(post: NetworkPost): EmbedBuilder {
  const info = KIND_INFO[post.kind];
  const open = post.status === 'open';
  const lines = [post.message];
  lines.push('', open ? `-# Caduca <t:${Math.floor(post.expiresAt / 1000)}:R>` : `-# Este anuncio ya no está activo.`);
  const embed = new EmbedBuilder()
    .setColor(open ? KIND_COLORS[post.kind] : UI_COLORS.muted)
    .setAuthor({ name: post.guildName.slice(0, 256), iconURL: post.guildIcon })
    .setTitle(`${info.emoji} ${info.label}${open ? '' : ` · ${STATUS_LABEL[post.status as keyof typeof STATUS_LABEL]}`}`)
    .setDescription(lines.join('\n').slice(0, 4000))
    .setFooter({ text: `Red de gremios MassUp · ${post.id}` })
    .setTimestamp(post.createdAt);
  const fields: Array<{ name: string; value: string; inline: boolean }> = [];
  fields.push({ name: '🌍 Servidor', value: SERVER_LABEL[post.server], inline: true });
  if (post.when) fields.push({ name: '🕒 Cuándo', value: post.when, inline: true });
  if (post.minIp) fields.push({ name: '⚔️ IP mínima', value: String(post.minIp), inline: true });
  if (post.slots) fields.push({ name: '👥 Plazas', value: String(post.slots), inline: true });
  if (post.pay) fields.push({ name: '💰 Pago', value: post.pay, inline: true });
  return embed.addFields(fields);
}

function postButtons(post: NetworkPost) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${INTEREST}:${post.id}`).setLabel('Me interesa').setEmoji('📨').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`${REPORT}:${post.id}`).setLabel('Reportar').setEmoji('🚩').setStyle(ButtonStyle.Secondary)
  );
}

/** Publica un anuncio en el canal de la red de cada servidor que lo recibe. Devuelve en cuántos salió. */
export async function deliverPost(client: Client, post: NetworkPost): Promise<number> {
  let sent = 0;
  for (const guildId of client.guilds.cache.keys()) {
    const config = ConfigManager.peekConfig(guildId);
    if (!config) continue;
    const target = { guildId, server: albionSettings(config).server, settings: config.network, banned: isBanned(guildId) };
    if (!shouldReceive(post, target)) continue;
    try {
      const channel = await client.channels.fetch(config.network!.channelId!);
      if (!channel?.isSendable()) continue;
      const msg = await channel.send({ embeds: [buildPostEmbed(post)], components: [postButtons(post)], allowedMentions: { parse: [] } });
      addDelivery({ postId: post.id, guildId, channelId: channel.id, messageId: msg.id });
      sent++;
    } catch (err) {
      console.warn(`[red] No se pudo publicar ${post.id} en ${guildId}:`, (err as Error).message);
    }
  }
  return sent;
}

/** Edita todas las copias de un anuncio que ya no está abierto: sin botones y en gris. */
export async function refreshDeliveries(client: Client, post: NetworkPost): Promise<void> {
  for (const d of deliveriesOf(post.id)) {
    if (!client.guilds.cache.has(d.guildId)) continue;
    try {
      const channel = await client.channels.fetch(d.channelId);
      if (!channel?.isTextBased()) continue;
      await channel.messages.edit(d.messageId, { embeds: [buildPostEmbed(post)], components: [] });
    } catch {
      // Mensaje o canal borrados: no hay nada que editar.
    }
  }
}

/** Cada pocos minutos: cierra los anuncios caducados y borra los viejos. */
export function startNetwork(client: Client) {
  const run = async () => {
    try {
      for (const post of takeExpired()) await refreshDeliveries(client, post);
      pruneOldPosts();
    } catch (err) {
      void reportError('red de gremios', err);
    }
  };
  setInterval(() => void run(), SWEEP_EVERY_MS).unref();
  void run();
}

// ---------- Comandos ----------

function canPublish(interaction: ChatInputCommandInteraction, config: GuildConfig): boolean {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  if (!config.callerRoleId) return false;
  const member = interaction.member;
  if (member instanceof GuildMember) return member.roles.cache.has(config.callerRoleId);
  return Array.isArray(member?.roles) && member.roles.includes(config.callerRoleId);
}

function kindsMenu(selected: NetworkKind[]) {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(KINDS_MENU)
      .setPlaceholder('Qué anuncios quieres recibir')
      .setMinValues(1)
      .setMaxValues(NETWORK_KINDS.length)
      .addOptions(NETWORK_KINDS.map((k) => ({ label: KIND_INFO[k].label, value: k, emoji: KIND_INFO[k].emoji, default: selected.includes(k) })))
  );
}

function statusText(config: GuildConfig): string {
  const s = config.network;
  const server = albionSettings(config).server;
  const limit = NETWORK_POST_LIMITS[getEffectiveTier(config)];
  return [
    `🌐 **Red de gremios MassUp**`,
    `• Canal: ${s?.channelId ? `<#${s.channelId}>` : 'ninguno (no recibes anuncios ni puedes publicar)'}`,
    `• Recibes: ${receivedKinds(s).map((k) => `${KIND_INFO[k].emoji} ${KIND_INFO[k].label}`).join(', ')}`,
    `• Servidor de Albion: ${SERVER_LABEL[server]} (el de los vínculos de Albion; solo ves anuncios de ese servidor)`,
    `• Anuncios abiertos a la vez: ${limit} con ${tierLabel(getEffectiveTier(config))}`,
  ].join('\n');
}

export async function handleNetworkCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const sub = interaction.options.getSubcommand();

  if (sub === 'configurar') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply(ephemeral('⛔ Necesitas el permiso **Gestionar servidor**.'));
    const channel = interaction.options.getChannel('canal');
    const off = interaction.options.getBoolean('desactivar');
    if (off) {
      config.network = { ...config.network, channelId: undefined };
      ConfigManager.saveConfig(config);
      return interaction.reply(ephemeral('✅ Este servidor ya no recibe anuncios de la red. Tus anuncios abiertos siguen hasta que caduquen.'));
    }
    if (channel) {
      config.network = { ...config.network, channelId: channel.id };
      ConfigManager.saveConfig(config);
    }
    return interaction.reply({
      content: `${channel ? '✅ Guardado.\n' : ''}${statusText(config)}\n-# Elige abajo qué tipos de anuncio quieres recibir. El bot necesita ver, escribir e insertar enlaces en el canal.`,
      components: [kindsMenu(receivedKinds(config.network))],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  }

  if (sub === 'cerrar') {
    const id = interaction.options.getString('anuncio', true).trim().toUpperCase();
    const post = getPost(id);
    if (!post || post.guildId !== config.guildId) return interaction.reply(ephemeral('No encuentro ese anuncio entre los de este servidor.'));
    if (post.authorId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply(ephemeral('⛔ Solo quien lo publicó o alguien con **Gestionar servidor** puede cerrarlo.'));
    }
    if (!setPostStatus(post.id, 'closed')) return interaction.reply(ephemeral('Ese anuncio ya estaba cerrado.'));
    await interaction.reply(ephemeral(`✅ Anuncio **${post.id}** cerrado. Quito los botones de todas sus copias.`));
    await refreshDeliveries(interaction.client, { ...post, status: 'closed' });
    return;
  }

  if (sub === 'publicar') {
    if (!canPublish(interaction, config)) return interaction.reply(ephemeral('⛔ Publican en la red quienes tienen **Gestionar servidor** o el rol de Caller.'));
    if (!config.network?.channelId) {
      return interaction.reply(ephemeral('Para publicar, tu servidor también tiene que recibir anuncios: un admin puede elegir el canal con `/red configurar canal`.'));
    }
    if (isBanned(config.guildId)) return interaction.reply(ephemeral('⛔ Este servidor no puede publicar en la red de gremios. Si crees que es un error, escribe al soporte.'));
    const tier = getEffectiveTier(config);
    const limit = NETWORK_POST_LIMITS[tier];
    if (openPostsOf(config.guildId).length >= limit) {
      return interaction.reply(ephemeral(`Ya tienes ${limit === 1 ? 'un anuncio abierto' : `${limit} anuncios abiertos`}, el máximo con ${tierLabel(tier)}. Cierra uno con \`/red cerrar\` o espera a que caduque.`));
    }
    const message = cleanPostText(interaction.options.getString('mensaje', true), 1000);
    if (message.length < 10) return interaction.reply(ephemeral('Cuenta un poco más en el mensaje (al menos 10 letras).'));
    const wait = takeCooldown(`net:pub:${config.guildId}`, PUBLISH_COOLDOWN_MS);
    if (wait) return interaction.reply(ephemeral(`Tu servidor publicó hace poco. Podrás publicar otro en ${Math.ceil(wait / 60)} min.`));

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const tag = config.guildTag ? ` ${config.guildTag}` : '';
    const post = createPost({
      guildId: config.guildId,
      guildName: `${config.guildName || interaction.guild?.name || 'Gremio'}${tag}`,
      guildIcon: interaction.guild?.iconURL({ extension: 'png', size: 128 }) ?? undefined,
      authorId: interaction.user.id,
      authorTag: interaction.user.username,
      kind: interaction.options.getString('tipo', true) as NetworkKind,
      server: albionSettings(config).server,
      message,
      when: cleanPostText(interaction.options.getString('hora') ?? '', 60) || undefined,
      minIp: interaction.options.getInteger('ip_minima') ?? undefined,
      slots: interaction.options.getInteger('plazas') ?? undefined,
      pay: cleanPostText(interaction.options.getString('pago') ?? '', 60) || undefined,
    });
    const sent = await deliverPost(interaction.client, post);
    const others = Math.max(0, sent - (deliveriesOf(post.id).some((d) => d.guildId === config.guildId) ? 1 : 0));
    await interaction.editReply(
      `✅ Anuncio **${post.id}** publicado. Llegó a **${others}** ${others === 1 ? 'servidor' : 'servidores'} más de ${SERVER_LABEL[post.server]}.\n` +
        `Cuando alguien pulse *Me interesa*, te aviso por privado. Caduca en 24 h; ciérralo antes con \`/red cerrar\`.`
    );
    return;
  }
}

/** Autocompletado de /red cerrar: los anuncios abiertos del servidor. */
export async function handleNetworkAutocomplete(interaction: AutocompleteInteraction) {
  const q = interaction.options.getFocused().toLowerCase();
  const posts = openPostsOf(interaction.guildId!).filter((p) => !q || p.id.toLowerCase().includes(q) || p.message.toLowerCase().includes(q));
  await interaction.respond(
    posts.slice(0, 25).map((p) => ({ name: `${p.id} · ${KIND_INFO[p.kind].label} · ${p.message.replace(/\s+/g, ' ')}`.slice(0, 100), value: p.id }))
  );
}

// ---------- Botones y menú ----------

export async function handleNetworkInteraction(interaction: ButtonInteraction | StringSelectMenuInteraction, config: GuildConfig) {
  if (interaction.isStringSelectMenu() && interaction.customId === KINDS_MENU) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply(ephemeral('⛔ Necesitas el permiso **Gestionar servidor**.'));
    const kinds = interaction.values.filter((v): v is NetworkKind => NETWORK_KINDS.includes(v as NetworkKind));
    config.network = { ...config.network, kinds: kinds.length === NETWORK_KINDS.length ? undefined : kinds };
    ConfigManager.saveConfig(config);
    return interaction.update({ content: `✅ Guardado.\n${statusText(config)}`, components: [kindsMenu(receivedKinds(config.network))], allowedMentions: { parse: [] } });
  }
  if (!interaction.isButton()) return;

  const [action, postId] = interaction.customId.split(':');
  const post = postId ? getPost(postId) : null;
  if (!post || post.status !== 'open' || post.expiresAt <= Date.now()) {
    return interaction.reply(ephemeral('Este anuncio ya no está activo.'));
  }

  if (action === INTEREST) {
    if (interaction.guildId === post.guildId) return interaction.reply(ephemeral('Es un anuncio de tu propio servidor.'));
    if (takeCooldown(`net:int:${interaction.user.id}`, 5_000)) return interaction.reply(ephemeral('Espera unos segundos.'));
    if (!addInterest(post.id, interaction.user.id, interaction.guildId!)) {
      return interaction.reply(ephemeral(`Ya le avisaste a **${post.authorTag}**. Si no te ha escrito, búscalo en Discord: \`${post.authorTag}\`.`));
    }
    const from = interaction.guild?.name ?? 'otro servidor';
    let dm = true;
    try {
      const author = await interaction.client.users.fetch(post.authorId);
      await author.send({
        content:
          `📨 **${interaction.user.username}** (<@${interaction.user.id}>), del servidor **${from}**, está interesado en tu anuncio ` +
          `**${KIND_INFO[post.kind].label} · ${post.id}** de la red de gremios MassUp.\n` +
          `Escríbele por privado; si no te deja, búscalo en Discord como \`${interaction.user.username}\`.`,
        allowedMentions: { parse: [] },
      });
    } catch {
      dm = false;
    }
    return interaction.reply(
      ephemeral(
        dm
          ? `✅ Le avisé a **${post.authorTag}** por privado de que te interesa. Te escribirá, o escríbele tú: \`${post.authorTag}\`.`
          : `No pude escribirle a **${post.authorTag}** (tiene los privados cerrados). Búscalo en Discord como \`${post.authorTag}\` y escríbele tú.`
      )
    );
  }

  if (action === REPORT) {
    if (interaction.guildId === post.guildId) return interaction.reply(ephemeral('Es un anuncio de tu propio servidor: ciérralo con `/red cerrar`.'));
    const servers = addReport(post.id, interaction.guildId!, interaction.user.id);
    if (servers === null) return interaction.reply(ephemeral('Ya habías reportado este anuncio. Gracias.'));
    void reportInfo(`🚩 Red de gremios: ${post.id} (servidor ${post.guildId}, ${post.guildName}) reportado desde ${interaction.guildId} por ${interaction.user.id}. Servidores que lo reportan: ${servers}.`);
    if (servers >= REPORTS_TO_HIDE && setPostStatus(post.id, 'removed')) {
      await interaction.reply(ephemeral('🚩 Gracias. Varios servidores lo han reportado, así que lo he retirado de la red.'));
      await refreshDeliveries(interaction.client, { ...post, status: 'removed' });
      return;
    }
    return interaction.reply(ephemeral('🚩 Gracias, el reporte le llegó al equipo de MassUp.'));
  }
}

// ---------- Dueño del bot ----------

export async function handleNetworkAdminCommand(interaction: ChatInputCommandInteraction) {
  const ownerId = process.env.BOT_OWNER_ID;
  if (!ownerId || interaction.user.id !== ownerId) return interaction.reply(ephemeral('⛔ Solo el dueño del bot puede usar esto.'));
  const sub = interaction.options.getSubcommand();

  if (sub === 'quitar') {
    const post = getPost(interaction.options.getString('anuncio', true).trim().toUpperCase());
    if (!post) return interaction.reply(ephemeral('No existe ese anuncio.'));
    if (!setPostStatus(post.id, 'removed')) return interaction.reply(ephemeral('Ese anuncio ya no estaba abierto.'));
    await interaction.reply(ephemeral(`✅ ${post.id} retirado de la red.`));
    await refreshDeliveries(interaction.client, { ...post, status: 'removed' });
    return;
  }

  const guildId = interaction.options.getString('servidor', true).trim();
  if (!/^\d{5,25}$/.test(guildId)) return interaction.reply(ephemeral('❌ ID de servidor inválido.'));
  if (sub === 'permitir') {
    setBanned(guildId, false);
    return interaction.reply(ephemeral(`✅ ${guildId} puede volver a usar la red.`));
  }
  // vetar: además retira sus anuncios abiertos.
  setBanned(guildId, true, interaction.options.getString('motivo') ?? '');
  const open = openPostsOf(guildId);
  await interaction.reply(ephemeral(`✅ ${guildId} vetado de la red${open.length ? `; retiro sus ${open.length} anuncios abiertos` : ''}.`));
  for (const p of open) if (setPostStatus(p.id, 'removed')) await refreshDeliveries(interaction.client, { ...p, status: 'removed' });
}
