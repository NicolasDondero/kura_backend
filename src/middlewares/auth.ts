import { eq } from 'drizzle-orm';
import { createMiddleware } from 'hono/factory';
import { clinicas, usuarios, type RolUsuario } from '../db/schema';
import type { AppEnv } from '../types';
import { ApiError } from '../utils/errors';
import { verifyAuthToken } from '../utils/jwt';

/**
 * Exige `Authorization: Bearer <token>`, verifica firma/expiración y confirma
 * en D1 que el usuario y la clínica sigan activos (invalida sesiones al instante
 * ante una baja lógica o cambio de rol).
 */
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const header = c.req.header('authorization');
  if (!header || !header.toLowerCase().startsWith('bearer ')) {
    throw new ApiError(
      401,
      'TOKEN_REQUERIDO',
      'Necesitás iniciar sesión para acceder a este recurso.'
    );
  }

  const token = header.slice(7).trim();
  if (!token) {
    throw new ApiError(
      401,
      'TOKEN_REQUERIDO',
      'Necesitás iniciar sesión para acceder a este recurso.'
    );
  }

  const session = await verifyAuthToken(token, c.env.JWT_SECRET);
  const db = c.get('db');

  const [record] = await db
    .select({
      usuarioId: usuarios.id,
      clinicaId: usuarios.clinicaId,
      rol: usuarios.rol,
      usuarioActivo: usuarios.activo,
      clinicaActiva: clinicas.activa,
    })
    .from(usuarios)
    .innerJoin(clinicas, eq(clinicas.id, usuarios.clinicaId))
    .where(eq(usuarios.id, session.usuarioId))
    .limit(1);

  if (!record || record.clinicaId !== session.clinicaId) {
    throw new ApiError(
      401,
      'TOKEN_INVALIDO',
      'La sesión no corresponde a un usuario válido.'
    );
  }

  if (!record.usuarioActivo) {
    throw new ApiError(
      403,
      'USUARIO_INACTIVO',
      'Tu usuario se encuentra deshabilitado.'
    );
  }

  if (!record.clinicaActiva) {
    throw new ApiError(
      403,
      'CLINICA_INACTIVA',
      'La clínica se encuentra deshabilitada.'
    );
  }

  // Usar el rol actual de DB para reflejar cambios sin esperar expiración del JWT
  c.set('auth', {
    usuarioId: record.usuarioId,
    clinicaId: record.clinicaId,
    rol: record.rol,
  });

  await next();
});

/**
 * Restringe el acceso a los roles indicados. Usar siempre después de `requireAuth`.
 */
export function requireRole(...rolesPermitidos: RolUsuario[]) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const auth = c.get('auth');
    if (!auth) {
      throw new ApiError(
        401,
        'TOKEN_REQUERIDO',
        'Necesitás iniciar sesión para acceder a este recurso.'
      );
    }

    if (!rolesPermitidos.includes(auth.rol)) {
      throw new ApiError(
        403,
        'ACCESO_DENEGADO',
        'No tenés permisos para realizar esta acción.'
      );
    }

    await next();
  });
}
