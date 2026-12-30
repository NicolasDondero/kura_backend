import {
  and,
  asc,
  count,
  eq,
  gt,
  gte,
  inArray,
  lt,
  lte,
  ne,
  type SQL,
} from 'drizzle-orm';
import type { AppDatabase } from '../db';
import {
  pacientes,
  turnos,
  usuarios,
  type EstadoPagoTurno,
  type EstadoTurno,
  type ModalidadTurno,
} from '../db/schema';
import { ApiError, isUniqueConstraintError } from '../utils/errors';

export const TRANSICIONES_ESTADO_TURNO: Record<
  EstadoTurno,
  readonly EstadoTurno[]
> = {
  pendiente: ['confirmado', 'en_sala', 'cancelado', 'ausente'],
  confirmado: ['en_sala', 'en_consulta', 'cancelado', 'ausente'],
  en_sala: ['en_consulta', 'cancelado', 'ausente'],
  en_consulta: ['completado', 'cancelado'],
  completado: [],
  cancelado: [],
  ausente: [],
};

const ESTADOS_TERMINALES: readonly EstadoTurno[] = [
  'completado',
  'cancelado',
  'ausente',
];

export type ListarTurnosInput = {
  profesionalId?: string;
  pacienteId?: string;
  estado?: EstadoTurno;
  desde?: string;
  hasta?: string;
  pagina: number;
  porPagina: number;
};

export type CrearTurnoInput = {
  pacienteId: string;
  profesionalId: string;
  fechaHoraInicio: string;
  duracionMinutos: number;
  modalidad?: ModalidadTurno;
  motivoConsulta?: string | null;
  seniaRequerida?: number | null;
};

export type ActualizarTurnoInput = {
  profesionalId?: string;
  fechaHoraInicio?: string;
  duracionMinutos?: number;
  modalidad?: ModalidadTurno;
  motivoConsulta?: string | null;
  seniaRequerida?: number | null;
};

function parseFechaIso(raw: string, campo: string): Date {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(
      400,
      'FECHA_INVALIDA',
      `El campo ${campo} debe ser una fecha ISO 8601 válida.`
    );
  }
  // Normalizar a segundos (coincide con integer({ mode: 'timestamp' }) en SQLite)
  date.setMilliseconds(0);
  return date;
}

function calcularFin(inicio: Date, duracionMinutos: number): Date {
  return new Date(inicio.getTime() + duracionMinutos * 60_000);
}

function serializeTurnoJoin(row: {
  turno: typeof turnos.$inferSelect;
  paciente: {
    id: string;
    nombre: string;
    apellido: string;
    dni: string;
    telefono: string;
  };
  profesional: {
    id: string;
    nombre: string;
    especialidad: string | null;
  };
}) {
  const t = row.turno;
  return {
    id: t.id,
    clinicaId: t.clinicaId,
    pacienteId: t.pacienteId,
    profesionalId: t.profesionalId,
    fechaHoraInicio: t.fechaHoraInicio.toISOString(),
    fechaHoraFin: t.fechaHoraFin.toISOString(),
    duracionMinutos: t.duracionMinutos,
    estado: t.estado,
    modalidad: t.modalidad,
    motivoConsulta: t.motivoConsulta,
    recordatorioEnviado: t.recordatorioEnviado,
    seniaRequerida: t.seniaRequerida,
    estadoPago: t.estadoPago,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    paciente: row.paciente,
    profesional: row.profesional,
  };
}

async function validarPacienteEnClinica(
  db: AppDatabase,
  clinicaId: string,
  pacienteId: string
) {
  const [p] = await db
    .select({
      id: pacientes.id,
      nombre: pacientes.nombre,
      apellido: pacientes.apellido,
      dni: pacientes.dni,
      telefono: pacientes.telefono,
    })
    .from(pacientes)
    .where(and(eq(pacientes.id, pacienteId), eq(pacientes.clinicaId, clinicaId)))
    .limit(1);

  if (!p) {
    throw new ApiError(
      404,
      'PACIENTE_NO_ENCONTRADO',
      'El paciente no existe en esta clínica.'
    );
  }
  return p;
}

async function validarProfesionalEnClinica(
  db: AppDatabase,
  clinicaId: string,
  profesionalId: string
) {
  const [u] = await db
    .select({
      id: usuarios.id,
      nombre: usuarios.nombre,
      especialidad: usuarios.especialidad,
      rol: usuarios.rol,
      activo: usuarios.activo,
    })
    .from(usuarios)
    .where(and(eq(usuarios.id, profesionalId), eq(usuarios.clinicaId, clinicaId)))
    .limit(1);

  if (!u) {
    throw new ApiError(
      404,
      'PROFESIONAL_NO_ENCONTRADO',
      'El profesional no existe en esta clínica.'
    );
  }

  if (!u.activo) {
    throw new ApiError(
      409,
      'PROFESIONAL_INACTIVO',
      'El profesional seleccionado se encuentra deshabilitado.'
    );
  }

  if (u.rol !== 'medico' && u.rol !== 'admin') {
    throw new ApiError(
      400,
      'PROFESIONAL_INVALIDO',
      'El usuario seleccionado no tiene rol habilitado para atender turnos.'
    );
  }

  return { id: u.id, nombre: u.nombre, especialidad: u.especialidad };
}

async function verificarSinSolapamiento(
  db: AppDatabase,
  clinicaId: string,
  profesionalId: string,
  inicio: Date,
  fin: Date,
  excluirTurnoId?: string
) {
  const conditions: SQL[] = [
    eq(turnos.clinicaId, clinicaId),
    eq(turnos.profesionalId, profesionalId),
    ne(turnos.estado, 'cancelado'),
    lt(turnos.fechaHoraInicio, fin),
    gt(turnos.fechaHoraFin, inicio),
  ];

  if (excluirTurnoId) {
    conditions.push(ne(turnos.id, excluirTurnoId));
  }

  const [conflicto] = await db
    .select({
      id: turnos.id,
      fechaHoraInicio: turnos.fechaHoraInicio,
      fechaHoraFin: turnos.fechaHoraFin,
    })
    .from(turnos)
    .where(and(...conditions))
    .limit(1);

  if (conflicto) {
    throw new ApiError(
      409,
      'TURNO_SUPERPUESTO',
      'El profesional ya tiene un turno activo que se superpone con ese horario.',
      {
        turnoConflictoId: conflicto.id,
        fechaHoraInicio: conflicto.fechaHoraInicio.toISOString(),
        fechaHoraFin: conflicto.fechaHoraFin.toISOString(),
      }
    );
  }
}

export async function listarProfesionalesAgenda(
  db: AppDatabase,
  clinicaId: string
) {
  return db
    .select({
      id: usuarios.id,
      nombre: usuarios.nombre,
      especialidad: usuarios.especialidad,
      rol: usuarios.rol,
    })
    .from(usuarios)
    .where(
      and(
        eq(usuarios.clinicaId, clinicaId),
        eq(usuarios.activo, true),
        inArray(usuarios.rol, ['medico', 'admin'])
      )
    )
    .orderBy(asc(usuarios.nombre));
}

export async function listarTurnos(
  db: AppDatabase,
  clinicaId: string,
  input: ListarTurnosInput
) {
  const conditions: SQL[] = [eq(turnos.clinicaId, clinicaId)];

  if (input.profesionalId) {
    conditions.push(eq(turnos.profesionalId, input.profesionalId));
  }
  if (input.pacienteId) {
    conditions.push(eq(turnos.pacienteId, input.pacienteId));
  }
  if (input.estado) {
    conditions.push(eq(turnos.estado, input.estado));
  }
  if (input.desde) {
    conditions.push(gte(turnos.fechaHoraInicio, parseFechaIso(input.desde, 'desde')));
  }
  if (input.hasta) {
    conditions.push(lte(turnos.fechaHoraInicio, parseFechaIso(input.hasta, 'hasta')));
  }

  const whereClause = and(...conditions);
  const offset = (input.pagina - 1) * input.porPagina;

  const [countRow] = await db
    .select({ total: count() })
    .from(turnos)
    .where(whereClause);

  const total = countRow?.total ?? 0;

  const rows = await db
    .select({
      turno: turnos,
      paciente: {
        id: pacientes.id,
        nombre: pacientes.nombre,
        apellido: pacientes.apellido,
        dni: pacientes.dni,
        telefono: pacientes.telefono,
      },
      profesional: {
        id: usuarios.id,
        nombre: usuarios.nombre,
        especialidad: usuarios.especialidad,
      },
    })
    .from(turnos)
    .innerJoin(pacientes, eq(pacientes.id, turnos.pacienteId))
    .innerJoin(usuarios, eq(usuarios.id, turnos.profesionalId))
    .where(whereClause)
    .orderBy(asc(turnos.fechaHoraInicio))
    .limit(input.porPagina)
    .offset(offset);

  return {
    turnos: rows.map(serializeTurnoJoin),
    paginacion: {
      pagina: input.pagina,
      porPagina: input.porPagina,
      total,
      totalPaginas: Math.max(1, Math.ceil(total / input.porPagina)),
    },
  };
}

export async function obtenerTurno(
  db: AppDatabase,
  clinicaId: string,
  turnoId: string
) {
  const [row] = await db
    .select({
      turno: turnos,
      paciente: {
        id: pacientes.id,
        nombre: pacientes.nombre,
        apellido: pacientes.apellido,
        dni: pacientes.dni,
        telefono: pacientes.telefono,
      },
      profesional: {
        id: usuarios.id,
        nombre: usuarios.nombre,
        especialidad: usuarios.especialidad,
      },
    })
    .from(turnos)
    .innerJoin(pacientes, eq(pacientes.id, turnos.pacienteId))
    .innerJoin(usuarios, eq(usuarios.id, turnos.profesionalId))
    .where(and(eq(turnos.id, turnoId), eq(turnos.clinicaId, clinicaId)))
    .limit(1);

  if (!row) {
    throw new ApiError(404, 'TURNO_NO_ENCONTRADO', 'Turno no encontrado.');
  }

  return serializeTurnoJoin(row);
}

export async function crearTurno(
  db: AppDatabase,
  clinicaId: string,
  input: CrearTurnoInput
) {
  const paciente = await validarPacienteEnClinica(db, clinicaId, input.pacienteId);
  const profesional = await validarProfesionalEnClinica(
    db,
    clinicaId,
    input.profesionalId
  );

  const inicio = parseFechaIso(input.fechaHoraInicio, 'fechaHoraInicio');
  const fin = calcularFin(inicio, input.duracionMinutos);

  await verificarSinSolapamiento(db, clinicaId, profesional.id, inicio, fin);

  const seniaRequerida =
    input.seniaRequerida === undefined ? null : input.seniaRequerida;
  const estadoPago: EstadoPagoTurno =
    seniaRequerida !== null && seniaRequerida > 0 ? 'pendiente' : 'no_aplica';

  const now = new Date();
  const id = crypto.randomUUID();

  try {
    const [inserted] = await db
      .insert(turnos)
      .values({
        id,
        clinicaId,
        pacienteId: paciente.id,
        profesionalId: profesional.id,
        fechaHoraInicio: inicio,
        fechaHoraFin: fin,
        duracionMinutos: input.duracionMinutos,
        estado: 'pendiente',
        modalidad: input.modalidad ?? 'presencial',
        motivoConsulta: input.motivoConsulta?.trim() || null,
        recordatorioEnviado: false,
        seniaRequerida,
        estadoPago,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return serializeTurnoJoin({ turno: inserted, paciente, profesional });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ApiError(
        409,
        'TURNO_SUPERPUESTO',
        'El profesional ya tiene un turno activo en ese horario.'
      );
    }
    throw err;
  }
}

export async function actualizarTurno(
  db: AppDatabase,
  clinicaId: string,
  turnoId: string,
  input: ActualizarTurnoInput
) {
  const [actual] = await db
    .select()
    .from(turnos)
    .where(and(eq(turnos.id, turnoId), eq(turnos.clinicaId, clinicaId)))
    .limit(1);

  if (!actual) {
    throw new ApiError(404, 'TURNO_NO_ENCONTRADO', 'Turno no encontrado.');
  }

  if (ESTADOS_TERMINALES.includes(actual.estado)) {
    throw new ApiError(
      409,
      'TURNO_NO_EDITABLE',
      `No se puede modificar un turno en estado "${actual.estado}".`
    );
  }

  const nuevoProfesionalId = input.profesionalId ?? actual.profesionalId;
  const nuevoInicio =
    input.fechaHoraInicio !== undefined
      ? parseFechaIso(input.fechaHoraInicio, 'fechaHoraInicio')
      : actual.fechaHoraInicio;
  const nuevaDuracion = input.duracionMinutos ?? actual.duracionMinutos;
  const nuevoFin = calcularFin(nuevoInicio, nuevaDuracion);

  const cambiaSlot =
    nuevoProfesionalId !== actual.profesionalId ||
    nuevoInicio.getTime() !== actual.fechaHoraInicio.getTime() ||
    nuevaDuracion !== actual.duracionMinutos;

  const changes: Partial<typeof turnos.$inferInsert> = {};

  if (input.profesionalId !== undefined && input.profesionalId !== actual.profesionalId) {
    await validarProfesionalEnClinica(db, clinicaId, input.profesionalId);
    changes.profesionalId = input.profesionalId;
  }

  if (cambiaSlot) {
    await verificarSinSolapamiento(
      db,
      clinicaId,
      nuevoProfesionalId,
      nuevoInicio,
      nuevoFin,
      turnoId
    );
    changes.fechaHoraInicio = nuevoInicio;
    changes.fechaHoraFin = nuevoFin;
    changes.duracionMinutos = nuevaDuracion;
    if (nuevoInicio.getTime() !== actual.fechaHoraInicio.getTime()) {
      changes.recordatorioEnviado = false;
    }
  }

  if (input.modalidad !== undefined) {
    changes.modalidad = input.modalidad;
  }

  if (input.motivoConsulta !== undefined) {
    changes.motivoConsulta =
      input.motivoConsulta === null ? null : input.motivoConsulta.trim() || null;
  }

  if (input.seniaRequerida !== undefined) {
    changes.seniaRequerida = input.seniaRequerida;
    if (actual.estadoPago === 'no_aplica' && input.seniaRequerida && input.seniaRequerida > 0) {
      changes.estadoPago = 'pendiente';
    } else if (
      actual.estadoPago === 'pendiente' &&
      (!input.seniaRequerida || input.seniaRequerida === 0)
    ) {
      changes.estadoPago = 'no_aplica';
    }
  }

  if (Object.keys(changes).length === 0) {
    throw new ApiError(
      400,
      'SIN_CAMBIOS',
      'No se enviaron cambios para actualizar el turno.'
    );
  }

  changes.updatedAt = new Date();

  try {
    await db
      .update(turnos)
      .set(changes)
      .where(and(eq(turnos.id, turnoId), eq(turnos.clinicaId, clinicaId)));
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ApiError(
        409,
        'TURNO_SUPERPUESTO',
        'El profesional ya tiene un turno activo en ese horario.'
      );
    }
    throw err;
  }

  return obtenerTurno(db, clinicaId, turnoId);
}

export async function cambiarEstadoTurno(
  db: AppDatabase,
  clinicaId: string,
  turnoId: string,
  nuevoEstado: EstadoTurno
) {
  const [actual] = await db
    .select({ id: turnos.id, estado: turnos.estado })
    .from(turnos)
    .where(and(eq(turnos.id, turnoId), eq(turnos.clinicaId, clinicaId)))
    .limit(1);

  if (!actual) {
    throw new ApiError(404, 'TURNO_NO_ENCONTRADO', 'Turno no encontrado.');
  }

  if (actual.estado === nuevoEstado) {
    return obtenerTurno(db, clinicaId, turnoId);
  }

  const permitidos = TRANSICIONES_ESTADO_TURNO[actual.estado];
  if (!permitidos.includes(nuevoEstado)) {
    throw new ApiError(
      409,
      'TRANSICION_ESTADO_INVALIDA',
      `No se puede pasar un turno de "${actual.estado}" a "${nuevoEstado}".`,
      { estadoActual: actual.estado, estadosPermitidos: permitidos }
    );
  }

  await db
    .update(turnos)
    .set({ estado: nuevoEstado, updatedAt: new Date() })
    .where(and(eq(turnos.id, turnoId), eq(turnos.clinicaId, clinicaId)));

  return obtenerTurno(db, clinicaId, turnoId);
}
