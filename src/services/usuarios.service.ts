import { and, asc, count, eq, like, or, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '../db';
import { usuarios, type RolUsuario } from '../db/schema';
import type { AuthContext } from '../types';
import { ApiError, isUniqueConstraintError } from '../utils/errors';
import { hashPassword } from '../utils/password';

export type ListarUsuariosInput = {
  q?: string;
  rol?: RolUsuario;
  activo?: boolean;
  pagina: number;
  porPagina: number;
};

export type CrearUsuarioInput = {
  nombre: string;
  email: string;
  password: string;
  rol: RolUsuario;
  especialidad?: string | null;
};

export type ActualizarUsuarioInput = {
  nombre?: string;
  email?: string;
  rol?: RolUsuario;
  especialidad?: string | null;
};

const publicColumns = {
  id: usuarios.id,
  clinicaId: usuarios.clinicaId,
  nombre: usuarios.nombre,
  email: usuarios.email,
  rol: usuarios.rol,
  especialidad: usuarios.especialidad,
  activo: usuarios.activo,
  createdAt: usuarios.createdAt,
  updatedAt: usuarios.updatedAt,
};

function sanitize(row: {
  id: string;
  clinicaId: string;
  nombre: string;
  email: string;
  rol: RolUsuario;
  especialidad: string | null;
  activo: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    clinicaId: row.clinicaId,
    nombre: row.nombre,
    email: row.email,
    rol: row.rol,
    especialidad: row.especialidad,
    activo: row.activo,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function contarAdminsActivos(db: AppDatabase, clinicaId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(usuarios)
    .where(
      and(
        eq(usuarios.clinicaId, clinicaId),
        eq(usuarios.rol, 'admin'),
        eq(usuarios.activo, true)
      )
    );
  return row?.total ?? 0;
}

export async function listarUsuarios(
  db: AppDatabase,
  clinicaId: string,
  input: ListarUsuariosInput
) {
  const conditions: SQL[] = [eq(usuarios.clinicaId, clinicaId)];

  if (input.rol) {
    conditions.push(eq(usuarios.rol, input.rol));
  }

  if (input.activo !== undefined) {
    conditions.push(eq(usuarios.activo, input.activo));
  }

  const term = input.q?.trim();
  if (term) {
    const pattern = `%${term}%`;
    const searchCond = or(
      like(usuarios.nombre, pattern),
      like(usuarios.email, pattern)
    );
    if (searchCond) conditions.push(searchCond);
  }

  const whereClause = and(...conditions);
  const offset = (input.pagina - 1) * input.porPagina;

  const [countRow] = await db
    .select({ total: count() })
    .from(usuarios)
    .where(whereClause);

  const total = countRow?.total ?? 0;
  const rows = await db
    .select(publicColumns)
    .from(usuarios)
    .where(whereClause)
    .orderBy(asc(usuarios.nombre), asc(usuarios.email))
    .limit(input.porPagina)
    .offset(offset);

  return {
    usuarios: rows.map(sanitize),
    paginacion: {
      pagina: input.pagina,
      porPagina: input.porPagina,
      total,
      totalPaginas: Math.max(1, Math.ceil(total / input.porPagina)),
    },
  };
}

export async function obtenerUsuario(
  db: AppDatabase,
  clinicaId: string,
  usuarioId: string
) {
  const [row] = await db
    .select(publicColumns)
    .from(usuarios)
    .where(and(eq(usuarios.id, usuarioId), eq(usuarios.clinicaId, clinicaId)))
    .limit(1);

  if (!row) {
    throw new ApiError(404, 'USUARIO_NO_ENCONTRADO', 'Usuario no encontrado.');
  }

  return sanitize(row);
}

export async function crearUsuario(
  db: AppDatabase,
  clinicaId: string,
  input: CrearUsuarioInput
) {
  const email = input.email.trim().toLowerCase();

  const [existing] = await db
    .select({ id: usuarios.id })
    .from(usuarios)
    .where(eq(usuarios.email, email))
    .limit(1);

  if (existing) {
    throw new ApiError(
      409,
      'EMAIL_DUPLICADO',
      'Ya existe un usuario registrado con ese email.'
    );
  }

  const id = crypto.randomUUID();
  const now = new Date();
  const passwordHash = await hashPassword(input.password);
  const especialidad = input.especialidad?.trim() || null;

  try {
    await db.insert(usuarios).values({
      id,
      clinicaId,
      nombre: input.nombre.trim(),
      email,
      passwordHash,
      rol: input.rol,
      especialidad,
      activo: true,
      createdAt: now,
      updatedAt: now,
    });
  } catch (err) {
    if (isUniqueConstraintError(err, 'usuarios.email')) {
      throw new ApiError(
        409,
        'EMAIL_DUPLICADO',
        'Ya existe un usuario registrado con ese email.'
      );
    }
    throw err;
  }

  return sanitize({
    id,
    clinicaId,
    nombre: input.nombre.trim(),
    email,
    rol: input.rol,
    especialidad,
    activo: true,
    createdAt: now,
    updatedAt: now,
  });
}

export async function actualizarUsuario(
  db: AppDatabase,
  auth: AuthContext,
  usuarioId: string,
  input: ActualizarUsuarioInput
) {
  const [actual] = await db
    .select(publicColumns)
    .from(usuarios)
    .where(
      and(eq(usuarios.id, usuarioId), eq(usuarios.clinicaId, auth.clinicaId))
    )
    .limit(1);

  if (!actual) {
    throw new ApiError(404, 'USUARIO_NO_ENCONTRADO', 'Usuario no encontrado.');
  }

  const changes: Partial<typeof usuarios.$inferInsert> = {};

  if (input.nombre !== undefined) {
    changes.nombre = input.nombre.trim();
  }

  if (input.email !== undefined) {
    const email = input.email.trim().toLowerCase();
    if (email !== actual.email) {
      const [dup] = await db
        .select({ id: usuarios.id })
        .from(usuarios)
        .where(eq(usuarios.email, email))
        .limit(1);
      if (dup) {
        throw new ApiError(
          409,
          'EMAIL_DUPLICADO',
          'Ya existe un usuario registrado con ese email.'
        );
      }
      changes.email = email;
    }
  }

  if (input.especialidad !== undefined) {
    changes.especialidad =
      input.especialidad === null ? null : input.especialidad.trim() || null;
  }

  if (input.rol !== undefined && input.rol !== actual.rol) {
    if (actual.rol === 'admin' && actual.activo && input.rol !== 'admin') {
      const adminsActivos = await contarAdminsActivos(db, auth.clinicaId);
      if (adminsActivos <= 1) {
        throw new ApiError(
          409,
          'ULTIMO_ADMINISTRADOR',
          'No se puede quitar el rol de administrador al único admin activo de la clínica.'
        );
      }
    }
    changes.rol = input.rol;
  }

  if (Object.keys(changes).length === 0) {
    throw new ApiError(
      400,
      'SIN_CAMBIOS',
      'No se enviaron cambios para actualizar el usuario.'
    );
  }

  const now = new Date();
  changes.updatedAt = now;

  try {
    const [updated] = await db
      .update(usuarios)
      .set(changes)
      .where(
        and(eq(usuarios.id, usuarioId), eq(usuarios.clinicaId, auth.clinicaId))
      )
      .returning(publicColumns);

    if (!updated) {
      throw new ApiError(404, 'USUARIO_NO_ENCONTRADO', 'Usuario no encontrado.');
    }

    return sanitize(updated);
  } catch (err) {
    if (isUniqueConstraintError(err, 'usuarios.email')) {
      throw new ApiError(
        409,
        'EMAIL_DUPLICADO',
        'Ya existe un usuario registrado con ese email.'
      );
    }
    throw err;
  }
}

export async function cambiarPasswordUsuario(
  db: AppDatabase,
  clinicaId: string,
  usuarioId: string,
  nuevaPassword: string
) {
  const [actual] = await db
    .select({ id: usuarios.id })
    .from(usuarios)
    .where(and(eq(usuarios.id, usuarioId), eq(usuarios.clinicaId, clinicaId)))
    .limit(1);

  if (!actual) {
    throw new ApiError(404, 'USUARIO_NO_ENCONTRADO', 'Usuario no encontrado.');
  }

  const passwordHash = await hashPassword(nuevaPassword);
  await db
    .update(usuarios)
    .set({ passwordHash, updatedAt: new Date() })
    .where(and(eq(usuarios.id, usuarioId), eq(usuarios.clinicaId, clinicaId)));

  return { id: usuarioId, passwordActualizada: true as const };
}

export async function cambiarEstadoUsuario(
  db: AppDatabase,
  auth: AuthContext,
  usuarioId: string,
  activo: boolean
) {
  const [actual] = await db
    .select(publicColumns)
    .from(usuarios)
    .where(
      and(eq(usuarios.id, usuarioId), eq(usuarios.clinicaId, auth.clinicaId))
    )
    .limit(1);

  if (!actual) {
    throw new ApiError(404, 'USUARIO_NO_ENCONTRADO', 'Usuario no encontrado.');
  }

  if (!activo) {
    if (usuarioId === auth.usuarioId) {
      throw new ApiError(
        409,
        'USUARIO_ES_PROPIO',
        'No podés deshabilitar tu propio usuario.'
      );
    }

    if (actual.rol === 'admin' && actual.activo) {
      const adminsActivos = await contarAdminsActivos(db, auth.clinicaId);
      if (adminsActivos <= 1) {
        throw new ApiError(
          409,
          'ULTIMO_ADMINISTRADOR',
          'No se puede deshabilitar al único administrador activo de la clínica.'
        );
      }
    }
  }

  const [updated] = await db
    .update(usuarios)
    .set({ activo, updatedAt: new Date() })
    .where(
      and(eq(usuarios.id, usuarioId), eq(usuarios.clinicaId, auth.clinicaId))
    )
    .returning(publicColumns);

  if (!updated) {
    throw new ApiError(404, 'USUARIO_NO_ENCONTRADO', 'Usuario no encontrado.');
  }

  return sanitize(updated);
}
