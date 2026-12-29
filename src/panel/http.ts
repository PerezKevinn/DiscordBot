/** Piezas comunes de las rutas del panel: error con código HTTP, validación del cuerpo y errores del dominio como 400. */
import { MembershipError } from '../utils/memberships';
import { PanelSession } from './sessions';
import { firstIssue } from './validation';
import { AlbionError } from '../utils/albion';
import { LinkError } from '../utils/albionLinks';
import { z } from 'zod';

declare module 'fastify' {
  interface FastifyRequest {
    panelSession?: PanelSession;
    /** Detalle del cambio para el registro del panel. */
    auditDetail?: string;
  }
}

/** Error con código HTTP; el manejador de errores devuelve su mensaje al panel tal cual. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Valida el cuerpo de una petición; si no vale, 400 con el primer problema. */
export const parse = <S extends z.ZodType>(schema: S, body: unknown): z.output<S> => {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, firstIssue(r.error));
  return r.data;
};

/** Convierte los MembershipError en 400 con su mensaje. */
export const membershipCall = <T>(fn: () => T): T => {
  try {
    return fn();
  } catch (err) {
    if (err instanceof MembershipError) throw new HttpError(400, err.message);
    throw err;
  }
};

export const albionCall = async <T,>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof LinkError || err instanceof AlbionError) throw new HttpError(400, err.message);
    throw err;
  }
};
