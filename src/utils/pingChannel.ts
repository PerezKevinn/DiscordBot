/**
 * Canal donde se publica el ping de cada contenido. Lo elige un admin en el panel web (editor de
 * contenidos); en Discord el Caller solo elige el contenido y la hora.
 *
 * Orden de respaldo: el canal del contenido → el canal de pings por defecto del servidor → el canal
 * donde se usó /ping (o donde está el panel de Callers). Los servidores que ya tenían un canal por
 * defecto siguen publicando ahí sin tocar nada.
 */
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import type { Guild, GuildBasedChannel, GuildMember } from 'discord.js';
import type { GuildConfig } from '../types/ping';

/** De dónde sale el canal: del contenido, del ajuste por defecto o del canal del comando. */
export type PingChannelSource = 'content' | 'default' | 'here';

/** Permisos que necesita el bot para publicar un ping (banner adjunto y embed). */
export const PING_BOT_PERMISSIONS: Array<{ flag: bigint; name: string }> = [
  { flag: PermissionFlagsBits.ViewChannel, name: 'Ver canal' },
  { flag: PermissionFlagsBits.SendMessages, name: 'Enviar mensajes' },
  { flag: PermissionFlagsBits.EmbedLinks, name: 'Insertar enlaces' },
  { flag: PermissionFlagsBits.AttachFiles, name: 'Adjuntar archivos' },
];

/** Canales candidatos para un contenido, en orden de preferencia (sin repetir). */
export function pingChannelCandidates(
  config: Pick<GuildConfig, 'contentTypes' | 'pingTargetChannelId'>,
  contentTypeId: string,
  hereChannelId?: string | null
): Array<{ channelId: string; source: PingChannelSource }> {
  const content = config.contentTypes.find((c) => c.id === contentTypeId);
  const out: Array<{ channelId: string; source: PingChannelSource }> = [];
  const push = (channelId: string | null | undefined, source: PingChannelSource) => {
    if (channelId && !out.some((x) => x.channelId === channelId)) out.push({ channelId, source });
  };
  push(content?.channelId, 'content');
  push(config.pingTargetChannelId, 'default');
  push(hereChannelId, 'here');
  return out;
}

/** Canal configurado para un contenido (sin contar el canal del comando), para mostrarlo en el asistente. */
export function configuredPingChannel(
  config: Pick<GuildConfig, 'contentTypes' | 'pingTargetChannelId'>,
  contentTypeId: string
): { channelId: string; source: Exclude<PingChannelSource, 'here'> } | null {
  const first = pingChannelCandidates(config, contentTypeId)[0];
  return first ? { channelId: first.channelId, source: first.source as Exclude<PingChannelSource, 'here'> } : null;
}

/** Los pings solo se publican en canales de texto o de anuncios. */
export function isPingChannel(channel: GuildBasedChannel | null | undefined): boolean {
  return Boolean(channel && (channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement));
}

/** Nombres de los permisos que le faltan al bot para publicar en el canal (vacío si no falta ninguno). */
export function missingPingPermissions(channel: GuildBasedChannel, me: GuildMember | null | undefined): string[] {
  const perms = me ? channel.permissionsFor(me) : null;
  return PING_BOT_PERMISSIONS.filter((p) => !perms?.has(p.flag)).map((p) => p.name);
}

/**
 * Canal donde saldría el ping, para enseñarlo en el asistente antes de publicar. Con el servidor a
 * mano salta los canales configurados que ya no existen (como al publicar) e indica cuál se saltó y
 * qué permisos le faltan al bot. Sin servidor, solo lo configurado.
 */
export function previewPingChannel(
  config: Pick<GuildConfig, 'contentTypes' | 'pingTargetChannelId'>,
  contentTypeId: string,
  guild?: Pick<Guild, 'channels' | 'members'> | null
): { channelId?: string; source: PingChannelSource; skipped?: Exclude<PingChannelSource, 'here'>; missing: string[] } {
  if (!guild) {
    const where = configuredPingChannel(config, contentTypeId);
    return where ? { ...where, missing: [] } : { source: 'here', missing: [] };
  }
  let skipped: Exclude<PingChannelSource, 'here'> | undefined;
  for (const c of pingChannelCandidates(config, contentTypeId)) {
    const source = c.source as Exclude<PingChannelSource, 'here'>;
    const ch = guild.channels.cache.get(c.channelId);
    if (ch && isPingChannel(ch)) return { channelId: c.channelId, source, skipped, missing: missingPingPermissions(ch, guild.members.me) };
    skipped ??= source;
  }
  return { source: 'here', skipped, missing: [] };
}
