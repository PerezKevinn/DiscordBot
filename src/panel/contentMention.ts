/** A quién avisa el ping de cada contenido. */
import { Guild } from 'discord.js';
import { GuildConfig } from '../types/ping';
import { HttpError } from './http';

/** A quién avisa un contenido: un rol del servidor (no @everyone como rol), 'everyone' o 'here'. */
export function checkMentionTarget(guild: Guild, target: string | null | undefined): void {
  if (!target || target === 'everyone' || target === 'here') return;
  if (!guild.roles.cache.has(target) || target === guild.id) throw new HttpError(400, 'Rol de aviso no válido');
}

/**
 * Guarda a quién avisa un contenido: un rol va a config.pingRoles; 'everyone' o 'here' a
 * config.pingMentions; null quita los dos (se usa el aviso por defecto). No guarda en disco.
 */
export function applyContentMention(guild: Guild, config: GuildConfig, contentId: string, target: string | null): void {
  checkMentionTarget(guild, target);
  delete config.pingRoles[contentId];
  if (config.pingMentions) delete config.pingMentions[contentId];
  if (target === 'everyone' || target === 'here') (config.pingMentions ??= {})[contentId] = target;
  else if (target) config.pingRoles[contentId] = target;
}
