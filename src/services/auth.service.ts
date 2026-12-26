import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../db';
import { clinicas, usuarios } from '../db/schema';
import type { AuthContext } from '../types';
import { ApiError, isUniqueConstraintError } from '../utils/errors';
import { signAuthToken } from '../utils/jwt';
import { hashPassword, verifyPassword } from '../utils/password';

export type RegisterInput = {
  clinica: {
    nombre: string;
    slug: string;
    direccion?: string | null;
    telefono?: string | null;
    timezone?: string;
  };
  usuario: {
    nombre: string;
    email: string;
    password: string;
    especialidad?: string | null;
  };
};

export type LoginInput = {
  email: string;
  password: string;
};

function sanitizeUsuario(row: {
  id: string;
  clinicaId: string;
  nombre: string;
  email: string;
  rol: 'admin' | 'medico' | 'recepcionista';
  especialidad: string | null;
  activo: boolean;
  createdAt: Date;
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
  };
}

function sanitizeClinica(row: {
  id: string;
  nombre: string;
  slug: string;
  direccion: string | null;
  telefono: string | null;
  timezone: string;
  activa: boolean;
}) {
  return {
    id: row.id,
    nombre: row.nombre,
    slug: row.slug,
    direccion: row.direccion,
    telefono: row.telefono,
    timezone: row.timezone,
    activa: row.activa,
  };
}

export async function registrarClinica(
  db: AppDatabase,
  jwtSecret: string | undefined,
  input: RegisterInput
) {
  const email = input.usuario.email.trim().toLowerCase();
  const slug = input.clinica.slug.trim().toLowerCase();

  const [existingSlug] = await db
    .select({ id: clinicas.id })
    .from(clinicas)
    .where(eq(clinicas.slug, slug))
    .limit(1);

  if (existingSlug) {
    throw new ApiError(
      409,
      'SLUG_DUPLICADO',
      'Ya existe una clínica registrada con ese identificador (slug).'
    );
  }

  const [existingEmail] = await db
    .select({ id: usuarios.id })
    .from(usuarios)
    .where(eq(usuarios.email, email))
    .limit(1);

  if (existingEmail) {
    throw new ApiError(
      409,
      'EMAIL_DUPLICADO',
      'Ya existe un usuario registrado con ese email.'
    );
  }

  const clinicaId = crypto.randomUUID();
  const usuarioId = crypto.randomUUID();
  const now = new Date();
  const passwordHash = await hashPassword(input.usuario.password);

  try {
    // Inserción atómica en Cloudflare D1 (evita clínica huérfana sin admin)
    await db.batch([
      db.insert(clinicas).values({
        id: clinicaId,
        nombre: input.clinica.nombre.trim(),
        slug,
        direccion: input.clinica.direccion?.trim() || null,
        telefono: input.clinica.telefono?.trim() || null,
        timezone: input.clinica.timezone || 'America/Argentina/Buenos_Aires',
        activa: true,
        createdAt: now,
        updatedAt: now,
      }),
      db.insert(usuarios).values({
        id: usuarioId,
        clinicaId,
        nombre: input.usuario.nombre.trim(),
        email,
        passwordHash,
        rol: 'admin',
        especialidad: input.usuario.especialidad?.trim() || null,
        activo: true,
        createdAt: now,
        updatedAt: now,
      }),
    ]);
  } catch (err) {
    if (isUniqueConstraintError(err, 'clinicas.slug')) {
      throw new ApiError(
        409,
        'SLUG_DUPLICADO',
        'Ya existe una clínica registrada con ese identificador (slug).'
      );
    }
    if (isUniqueConstraintError(err, 'usuarios.email')) {
      throw new ApiError(
        409,
        'EMAIL_DUPLICADO',
        'Ya existe un usuario registrado con ese email.'
      );
    }
    throw err;
  }

  const { token, expiresIn } = await signAuthToken(
    { usuarioId, clinicaId, rol: 'admin' },
    jwtSecret
  );

  return {
    token,
    expiresIn,
    usuario: sanitizeUsuario({
      id: usuarioId,
      clinicaId,
      nombre: input.usuario.nombre.trim(),
      email,
      rol: 'admin',
      especialidad: input.usuario.especialidad?.trim() || null,
      activo: true,
      createdAt: now,
    }),
    clinica: sanitizeClinica({
      id: clinicaId,
      nombre: input.clinica.nombre.trim(),
      slug,
      direccion: input.clinica.direccion?.trim() || null,
      telefono: input.clinica.telefono?.trim() || null,
      timezone: input.clinica.timezone || 'America/Argentina/Buenos_Aires',
      activa: true,
    }),
  };
}

export async function autenticarUsuario(
  db: AppDatabase,
  jwtSecret: string | undefined,
  input: LoginInput
) {
  const email = input.email.trim().toLowerCase();

  const [row] = await db
    .select({
      usuario: {
        id: usuarios.id,
        clinicaId: usuarios.clinicaId,
        nombre: usuarios.nombre,
        email: usuarios.email,
        passwordHash: usuarios.passwordHash,
        rol: usuarios.rol,
        especialidad: usuarios.especialidad,
        activo: usuarios.activo,
        createdAt: usuarios.createdAt,
      },
      clinica: {
        id: clinicas.id,
        nombre: clinicas.nombre,
        slug: clinicas.slug,
        direccion: clinicas.direccion,
        telefono: clinicas.telefono,
        timezone: clinicas.timezone,
        activa: clinicas.activa,
      },
    })
    .from(usuarios)
    .innerJoin(clinicas, eq(clinicas.id, usuarios.clinicaId))
    .where(eq(usuarios.email, email))
    .limit(1);

  if (!row) {
    throw new ApiError(
      401,
      'CREDENCIALES_INVALIDAS',
      'Email o contraseña incorrectos.'
    );
  }

  const passwordValida = await verifyPassword(
    input.password,
    row.usuario.passwordHash
  );

  if (!passwordValida) {
    throw new ApiError(
      401,
      'CREDENCIALES_INVALIDAS',
      'Email o contraseña incorrectos.'
    );
  }

  if (!row.usuario.activo) {
    throw new ApiError(
      403,
      'USUARIO_INACTIVO',
      'Tu usuario se encuentra deshabilitado.'
    );
  }

  if (!row.clinica.activa) {
    throw new ApiError(
      403,
      'CLINICA_INACTIVA',
      'La clínica se encuentra deshabilitada.'
    );
  }

  const { token, expiresIn } = await signAuthToken(
    {
      usuarioId: row.usuario.id,
      clinicaId: row.usuario.clinicaId,
      rol: row.usuario.rol,
    },
    jwtSecret
  );

  return {
    token,
    expiresIn,
    usuario: sanitizeUsuario(row.usuario),
    clinica: sanitizeClinica(row.clinica),
  };
}

export async function obtenerPerfilActual(db: AppDatabase, auth: AuthContext) {
  const [row] = await db
    .select({
      usuario: {
        id: usuarios.id,
        clinicaId: usuarios.clinicaId,
        nombre: usuarios.nombre,
        email: usuarios.email,
        rol: usuarios.rol,
        especialidad: usuarios.especialidad,
        activo: usuarios.activo,
        createdAt: usuarios.createdAt,
      },
      clinica: {
        id: clinicas.id,
        nombre: clinicas.nombre,
        slug: clinicas.slug,
        direccion: clinicas.direccion,
        telefono: clinicas.telefono,
        timezone: clinicas.timezone,
        activa: clinicas.activa,
      },
    })
    .from(usuarios)
    .innerJoin(clinicas, eq(clinicas.id, usuarios.clinicaId))
    .where(eq(usuarios.id, auth.usuarioId))
    .limit(1);

  if (!row || row.usuario.clinicaId !== auth.clinicaId) {
    throw new ApiError(404, 'USUARIO_NO_ENCONTRADO', 'Usuario no encontrado.');
  }

  return {
    usuario: sanitizeUsuario(row.usuario),
    clinica: sanitizeClinica(row.clinica),
  };
}
