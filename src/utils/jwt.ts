import { sign, verify } from 'hono/jwt';
import { ROLES_USUARIO, type RolUsuario } from '../db/schema';
import type { AuthContext } from '../types';
import { ApiError } from './errors';

export const JWT_EXPIRES_IN_SECONDS = 60 * 60 * 2; // 2 horas

type JwtPayload = {
  sub: string;
  clinicaId: string;
  rol: RolUsuario;
  iat: number;
  exp: number;
};

export function getJwtSecret(secret: string | undefined): string {
  if (!secret || secret.trim().length < 16) {
    throw new ApiError(
      500,
      'CONFIG_ERROR',
      'Falta configurar el secreto JWT_SECRET en el entorno.'
    );
  }
  return secret;
}

export async function signAuthToken(
  auth: AuthContext,
  secret: string | undefined
): Promise<{ token: string; expiresIn: number }> {
  const validSecret = getJwtSecret(secret);
  const now = Math.floor(Date.now() / 1000);
  const payload: JwtPayload = {
    sub: auth.usuarioId,
    clinicaId: auth.clinicaId,
    rol: auth.rol,
    iat: now,
    exp: now + JWT_EXPIRES_IN_SECONDS,
  };

  const token = await sign(payload, validSecret, 'HS256');
  return { token, expiresIn: JWT_EXPIRES_IN_SECONDS };
}

function isRolUsuario(value: unknown): value is RolUsuario {
  return (
    typeof value === 'string' &&
    (ROLES_USUARIO as readonly string[]).includes(value)
  );
}

export async function verifyAuthToken(
  token: string,
  secret: string | undefined
): Promise<AuthContext> {
  const validSecret = getJwtSecret(secret);

  let raw: Record<string, unknown>;
  try {
    raw = (await verify(token, validSecret, 'HS256')) as Record<string, unknown>;
  } catch {
    throw new ApiError(
      401,
      'TOKEN_INVALIDO',
      'La sesión expiró o el token no es válido.'
    );
  }

  const usuarioId = raw.sub;
  const clinicaId = raw.clinicaId;
  const rol = raw.rol;

  if (
    typeof usuarioId !== 'string' ||
    typeof clinicaId !== 'string' ||
    !isRolUsuario(rol)
  ) {
    throw new ApiError(
      401,
      'TOKEN_INVALIDO',
      'El token no contiene una sesión válida.'
    );
  }

  return { usuarioId, clinicaId, rol };
}
