import { and, asc, count, eq, like, ne, or, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '../db';
import { pacientes } from '../db/schema';
import { ApiError, isUniqueConstraintError } from '../utils/errors';
import {
  esFechaCalendarioValidaNoFutura,
  normalizarDni,
  normalizarTelefono,
} from '../utils/normalizers';

export type ListarPacientesInput = {
  q?: string;
  obraSocial?: string;
  pagina: number;
  porPagina: number;
};

export type CrearPacienteInput = {
  nombre: string;
  apellido: string;
  dni: string;
  telefono: string;
  email?: string | null;
  fechaNacimiento?: string | null;
  obraSocial?: string | null;
  numeroAfiliado?: string | null;
  notasGenerales?: string | null;
};

export type ActualizarPacienteInput = Partial<CrearPacienteInput>;

function serialize(row: typeof pacientes.$inferSelect) {
  return {
    id: row.id,
    clinicaId: row.clinicaId,
    nombre: row.nombre,
    apellido: row.apellido,
    dni: row.dni,
    telefono: row.telefono,
    email: row.email,
    fechaNacimiento: row.fechaNacimiento,
    obraSocial: row.obraSocial,
    numeroAfiliado: row.numeroAfiliado,
    notasGenerales: row.notasGenerales,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function validarDniNormalizado(raw: string): string {
  const dni = normalizarDni(raw);
  if (dni.length < 6 || dni.length > 12) {
    throw new ApiError(
      400,
      'DNI_INVALIDO',
      'El DNI debe contener entre 6 y 12 dígitos.'
    );
  }
  return dni;
}

function validarTelefonoNormalizado(raw: string): string {
  const tel = normalizarTelefono(raw);
  const digits = tel.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    throw new ApiError(
      400,
      'TELEFONO_INVALIDO',
      'El teléfono debe contener entre 8 y 15 dígitos.'
    );
  }
  return tel;
}

function validarFechaNacimiento(fecha: string | null | undefined): string | null {
  if (!fecha) return null;
  const trimmed = fecha.trim();
  if (!trimmed) return null;
  if (!esFechaCalendarioValidaNoFutura(trimmed)) {
    throw new ApiError(
      400,
      'FECHA_NACIMIENTO_INVALIDA',
      'La fecha de nacimiento debe tener formato YYYY-MM-DD y no ser futura.'
    );
  }
  return trimmed;
}

export async function listarPacientes(
  db: AppDatabase,
  clinicaId: string,
  input: ListarPacientesInput
) {
  const conditions: SQL[] = [eq(pacientes.clinicaId, clinicaId)];

  const obraSocial = input.obraSocial?.trim();
  if (obraSocial) {
    conditions.push(like(pacientes.obraSocial, `%${obraSocial}%`));
  }

  const rawQuery = input.q?.trim();
  if (rawQuery) {
    const tokens = rawQuery.split(/\s+/).filter(Boolean).slice(0, 5);
    for (const token of tokens) {
      const pattern = `%${token}%`;
      const digits = normalizarDni(token);
      const orParts: SQL[] = [
        like(pacientes.nombre, pattern),
        like(pacientes.apellido, pattern),
        like(pacientes.dni, pattern),
        like(pacientes.telefono, pattern),
      ];
      if (digits.length >= 3 && digits !== token) {
        orParts.push(like(pacientes.dni, `%${digits}%`));
      }
      const combined = or(...orParts);
      if (combined) conditions.push(combined);
    }
  }

  const whereClause = and(...conditions);
  const offset = (input.pagina - 1) * input.porPagina;

  const [countRow] = await db
    .select({ total: count() })
    .from(pacientes)
    .where(whereClause);

  const total = countRow?.total ?? 0;
  const rows = await db
    .select()
    .from(pacientes)
    .where(whereClause)
    .orderBy(asc(pacientes.apellido), asc(pacientes.nombre))
    .limit(input.porPagina)
    .offset(offset);

  return {
    pacientes: rows.map(serialize),
    paginacion: {
      pagina: input.pagina,
      porPagina: input.porPagina,
      total,
      totalPaginas: Math.max(1, Math.ceil(total / input.porPagina)),
    },
  };
}

export async function verificarDniPaciente(
  db: AppDatabase,
  clinicaId: string,
  dniRaw: string
) {
  const dni = validarDniNormalizado(dniRaw);
  const [row] = await db
    .select({
      id: pacientes.id,
      nombre: pacientes.nombre,
      apellido: pacientes.apellido,
      dni: pacientes.dni,
    })
    .from(pacientes)
    .where(and(eq(pacientes.clinicaId, clinicaId), eq(pacientes.dni, dni)))
    .limit(1);

  return {
    dni,
    existe: Boolean(row),
    paciente: row ?? null,
  };
}

export async function obtenerPaciente(
  db: AppDatabase,
  clinicaId: string,
  pacienteId: string
) {
  const [row] = await db
    .select()
    .from(pacientes)
    .where(and(eq(pacientes.id, pacienteId), eq(pacientes.clinicaId, clinicaId)))
    .limit(1);

  if (!row) {
    throw new ApiError(404, 'PACIENTE_NO_ENCONTRADO', 'Paciente no encontrado.');
  }

  return serialize(row);
}

export async function crearPaciente(
  db: AppDatabase,
  clinicaId: string,
  input: CrearPacienteInput
) {
  const dni = validarDniNormalizado(input.dni);
  const telefono = validarTelefonoNormalizado(input.telefono);
  const fechaNacimiento = validarFechaNacimiento(input.fechaNacimiento);
  const email = input.email?.trim().toLowerCase() || null;

  const [dup] = await db
    .select({ id: pacientes.id })
    .from(pacientes)
    .where(and(eq(pacientes.clinicaId, clinicaId), eq(pacientes.dni, dni)))
    .limit(1);

  if (dup) {
    throw new ApiError(
      409,
      'DNI_DUPLICADO',
      'Ya existe un paciente registrado con ese DNI en esta clínica.'
    );
  }

  const now = new Date();
  const id = crypto.randomUUID();
  const record: typeof pacientes.$inferInsert = {
    id,
    clinicaId,
    nombre: input.nombre.trim(),
    apellido: input.apellido.trim(),
    dni,
    telefono,
    email,
    fechaNacimiento,
    obraSocial: input.obraSocial?.trim() || null,
    numeroAfiliado: input.numeroAfiliado?.trim() || null,
    notasGenerales: input.notasGenerales?.trim() || null,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const [inserted] = await db.insert(pacientes).values(record).returning();
    return serialize(inserted);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ApiError(
        409,
        'DNI_DUPLICADO',
        'Ya existe un paciente registrado con ese DNI en esta clínica.'
      );
    }
    throw err;
  }
}

export async function actualizarPaciente(
  db: AppDatabase,
  clinicaId: string,
  pacienteId: string,
  input: ActualizarPacienteInput
) {
  const [actual] = await db
    .select()
    .from(pacientes)
    .where(and(eq(pacientes.id, pacienteId), eq(pacientes.clinicaId, clinicaId)))
    .limit(1);

  if (!actual) {
    throw new ApiError(404, 'PACIENTE_NO_ENCONTRADO', 'Paciente no encontrado.');
  }

  const changes: Partial<typeof pacientes.$inferInsert> = {};

  if (input.nombre !== undefined) changes.nombre = input.nombre.trim();
  if (input.apellido !== undefined) changes.apellido = input.apellido.trim();

  if (input.dni !== undefined) {
    const dni = validarDniNormalizado(input.dni);
    if (dni !== actual.dni) {
      const [dup] = await db
        .select({ id: pacientes.id })
        .from(pacientes)
        .where(
          and(
            eq(pacientes.clinicaId, clinicaId),
            eq(pacientes.dni, dni),
            ne(pacientes.id, pacienteId)
          )
        )
        .limit(1);
      if (dup) {
        throw new ApiError(
          409,
          'DNI_DUPLICADO',
          'Ya existe otro paciente registrado con ese DNI en esta clínica.'
        );
      }
      changes.dni = dni;
    }
  }

  if (input.telefono !== undefined) {
    changes.telefono = validarTelefonoNormalizado(input.telefono);
  }

  if (input.email !== undefined) {
    changes.email = input.email === null ? null : input.email.trim().toLowerCase() || null;
  }

  if (input.fechaNacimiento !== undefined) {
    changes.fechaNacimiento = validarFechaNacimiento(input.fechaNacimiento);
  }

  if (input.obraSocial !== undefined) {
    changes.obraSocial = input.obraSocial === null ? null : input.obraSocial.trim() || null;
  }

  if (input.numeroAfiliado !== undefined) {
    changes.numeroAfiliado =
      input.numeroAfiliado === null ? null : input.numeroAfiliado.trim() || null;
  }

  if (input.notasGenerales !== undefined) {
    changes.notasGenerales =
      input.notasGenerales === null ? null : input.notasGenerales.trim() || null;
  }

  if (Object.keys(changes).length === 0) {
    throw new ApiError(
      400,
      'SIN_CAMBIOS',
      'No se enviaron cambios para actualizar el paciente.'
    );
  }

  changes.updatedAt = new Date();

  try {
    const [updated] = await db
      .update(pacientes)
      .set(changes)
      .where(and(eq(pacientes.id, pacienteId), eq(pacientes.clinicaId, clinicaId)))
      .returning();

    if (!updated) {
      throw new ApiError(404, 'PACIENTE_NO_ENCONTRADO', 'Paciente no encontrado.');
    }

    return serialize(updated);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ApiError(
        409,
        'DNI_DUPLICADO',
        'Ya existe otro paciente registrado con ese DNI en esta clínica.'
      );
    }
    throw err;
  }
}
