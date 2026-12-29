/**
 * Roles que el bot puede repartir (al aceptar un ticket o al vincular un personaje de Albion). Un rol
 * con permisos de administración no se da nunca: quien configura el bot podría dárselo a sí mismo.
 */
import { Guild, GuildMember, PermissionFlagsBits, Role } from 'discord.js';

const DANGEROUS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.ModerateMembers,
];

/** Si el rol da permisos de administración o moderación. */
export function isDangerousRole(role: Pick<Role, 'permissions'>): boolean {
  return DANGEROUS.some((p) => role.permissions.has(p));
}

export const dangerousRoleText = (name: string) => `El rol «${name}» tiene permisos de administración o moderación, así que el bot no lo reparte. Usa un rol sin esos permisos.`;

/** Separa los roles que existen en el servidor en los que se pueden dar y los avisos de los que no. */
export function splitGrantable(guild: Guild, ids: Iterable<string>): { ok: string[]; problems: string[] } {
  const ok: string[] = [];
  const problems: string[] = [];
  for (const id of new Set(ids)) {
    const role = guild.roles.cache.get(id);
    if (!role) continue;
    if (isDangerousRole(role)) problems.push(dangerousRoleText(role.name));
    else ok.push(id);
  }
  return { ok, problems };
}

/**
 * Por qué un miembro no puede configurar que el bot dé (`give`) o quite (`take`) esos roles, o null
 * si puede. Son las reglas de Discord: Gestionar roles y solo los que están por debajo del suyo.
 */
export function roleSetupDenied(guild: Guild, member: GuildMember | null, give: string[], take: string[] = []): string | null {
  const roles = [...new Set([...give, ...take])].map((id) => guild.roles.cache.get(id)).filter((r): r is Role => Boolean(r));
  if (!roles.length) return null;
  const isOwner = member?.id === guild.ownerId;
  if (!isOwner && !member?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return 'Necesitas el permiso Gestionar roles para elegir qué roles da o quita el bot';
  }
  for (const r of roles) {
    if (!isOwner && r.position >= member!.roles.highest.position) return `El rol «${r.name}» está por encima del tuyo o es el tuyo más alto: no puedes hacer que el bot lo reparta`;
  }
  const bad = roles.find((r) => give.includes(r.id) && isDangerousRole(r));
  return bad ? dangerousRoleText(bad.name) : null;
}
