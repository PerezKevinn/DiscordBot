/** Lo que el servidor del panel comparte con cada archivo de rutas. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Client, Guild } from 'discord.js';
import type { GuildConfig } from '../types/ping';
import type { PanelEnv } from './discordOAuth';
import type { PanelSession } from './sessions';

export interface PanelContext {
  app: FastifyInstance;
  client: Client;
  env: PanelEnv;
  panelUrl: string;
  secureCookies: boolean;
  /** Enlace para añadir el bot a un servidor. */
  invite: string;
  /** Sesión del usuario, o 401. */
  requireSession(req: FastifyRequest): PanelSession;
  /** Servidor de la ruta, si el usuario puede gestionarlo y el bot está dentro. */
  requireGuild(req: FastifyRequest): Promise<{ guild: Guild; config: GuildConfig; session: PanelSession }>;
  /** 403 si el usuario no podría dar o quitar a mano esos roles. */
  requireRoleSetup(guild: Guild, userId: string, give: string[], take?: string[]): Promise<void>;
  /** Nombres de roles para el registro de cambios. */
  roleNames(guild: Guild, ids: Iterable<string>): string;
}
