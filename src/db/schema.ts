import { relations, sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

// ============================================================================
// Convenciones del esquema (Cloudflare D1 / SQLite + Drizzle ORM)
// ----------------------------------------------------------------------------
// - Primary keys: UUID v4 en `text` generado en app via `crypto.randomUUID()`
//   (compatible con Cloudflare Workers / Web Crypto y sin colisiones).
// - Timestamps: `integer({ mode: 'timestamp' })` (epoch seconds en UTC).
//   Default en DB via `unixepoch()` para inserts SQL directos y `$defaultFn`
//   en app. `fechaNacimiento` va en `text` (`YYYY-MM-DD`) para evitar
//   desplazamientos por zona horaria.
// - Booleans: `integer({ mode: 'boolean' })` (0/1 en SQLite, boolean en TS).
// - Montos: `integer` en centavos (evita errores de coma flotante / `REAL`).
// - Multi-tenancy estricto: toda tabla operativa incluye `clinicaId` (FK).
// - Bajas lógicas: `onDelete: 'restrict'` en entidades clínicas y financieras
//   para preservar historial y trazabilidad (solo `turnoId` en notas usa
//   `set null` por ser opcional).
// - Enums: arrays `as const` reutilizables en `api-rest` con Zod/OpenAPI.
// ============================================================================

// ----------------------------------------------------------------------------
// Helpers reutilizables
// ----------------------------------------------------------------------------

const uuidPk = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

const createdAtCol = () =>
  integer('created_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`)
    .$defaultFn(() => new Date());

const updatedAtCol = () =>
  integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`)
    .$defaultFn(() => new Date())
    .$onUpdate(() => new Date());

// ----------------------------------------------------------------------------
// Enums de dominio (single source of truth para Drizzle + Zod/Swagger)
// ----------------------------------------------------------------------------

export const ROLES_USUARIO = ['admin', 'medico', 'recepcionista'] as const;
export type RolUsuario = (typeof ROLES_USUARIO)[number];

export const ESTADOS_TURNO = [
  'pendiente',
  'confirmado',
  'en_sala',
  'en_consulta',
  'completado',
  'cancelado',
  'ausente',
] as const;
export type EstadoTurno = (typeof ESTADOS_TURNO)[number];

export const MODALIDADES_TURNO = ['presencial', 'telemedicina'] as const;
export type ModalidadTurno = (typeof MODALIDADES_TURNO)[number];

export const ESTADOS_PAGO_TURNO = [
  'no_aplica',
  'pendiente',
  'pagado',
  'reembolsado',
] as const;
export type EstadoPagoTurno = (typeof ESTADOS_PAGO_TURNO)[number];

export const PROVEEDORES_PAGO = [
  'mercado_pago',
  'efectivo',
  'transferencia',
] as const;
export type ProveedorPago = (typeof PROVEEDORES_PAGO)[number];

export const ESTADOS_PAGO = ['pendiente', 'aprobado', 'rechazado'] as const;
export type EstadoPago = (typeof ESTADOS_PAGO)[number];

// ----------------------------------------------------------------------------
// 1. clinicas (Tenant principal)
// ----------------------------------------------------------------------------

export const clinicas = sqliteTable(
  'clinicas',
  {
    id: uuidPk(),
    nombre: text('nombre').notNull(),
    // Identificador URL-safe para la agenda pública (ej: /turnos/consultorio-norte)
    slug: text('slug').notNull(),
    direccion: text('direccion'),
    telefono: text('telefono'),
    timezone: text('timezone')
      .notNull()
      .default('America/Argentina/Buenos_Aires'),
    activa: integer('activa', { mode: 'boolean' }).notNull().default(true),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (table) => [
    uniqueIndex('clinicas_slug_uidx').on(table.slug),
    index('clinicas_activa_idx').on(table.activa),
  ]
);

// ----------------------------------------------------------------------------
// 2. usuarios (Profesionales, recepción y administradores por clínica)
// ----------------------------------------------------------------------------

export const usuarios = sqliteTable(
  'usuarios',
  {
    id: uuidPk(),
    clinicaId: text('clinica_id')
      .notNull()
      .references(() => clinicas.id, { onDelete: 'restrict' }),
    nombre: text('nombre').notNull(),
    // Guardar normalizado en minúsculas desde la capa de servicio
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    rol: text('rol', { enum: ROLES_USUARIO }).notNull().default('medico'),
    especialidad: text('especialidad'),
    activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (table) => [
    uniqueIndex('usuarios_email_uidx').on(table.email),
    index('usuarios_clinica_idx').on(table.clinicaId),
    index('usuarios_clinica_rol_activo_idx').on(
      table.clinicaId,
      table.rol,
      table.activo
    ),
    check(
      'usuarios_rol_chk',
      sql`${table.rol} IN ('admin', 'medico', 'recepcionista')`
    ),
  ]
);

// ----------------------------------------------------------------------------
// 3. pacientes (Padrón aislado por clínica)
// ----------------------------------------------------------------------------

export const pacientes = sqliteTable(
  'pacientes',
  {
    id: uuidPk(),
    clinicaId: text('clinica_id')
      .notNull()
      .references(() => clinicas.id, { onDelete: 'restrict' }),
    nombre: text('nombre').notNull(),
    apellido: text('apellido').notNull(),
    // Guardar normalizado (solo dígitos). Único por clínica, no global.
    dni: text('dni').notNull(),
    // Formato recomendado E.164 (ej: +5491155556666) para WhatsApp
    telefono: text('telefono').notNull(),
    email: text('email'),
    // Fecha calendario en formato ISO `YYYY-MM-DD` (sin componente horario)
    fechaNacimiento: text('fecha_nacimiento'),
    obraSocial: text('obra_social'),
    numeroAfiliado: text('numero_afiliado'),
    notasGenerales: text('notas_generales'),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (table) => [
    uniqueIndex('pacientes_clinica_dni_uidx').on(table.clinicaId, table.dni),
    index('pacientes_clinica_apellido_nombre_idx').on(
      table.clinicaId,
      table.apellido,
      table.nombre
    ),
    index('pacientes_clinica_telefono_idx').on(table.clinicaId, table.telefono),
  ]
);

// ----------------------------------------------------------------------------
// 4. turnos (Agenda y señas por profesional)
// ----------------------------------------------------------------------------

export const turnos = sqliteTable(
  'turnos',
  {
    id: uuidPk(),
    clinicaId: text('clinica_id')
      .notNull()
      .references(() => clinicas.id, { onDelete: 'restrict' }),
    pacienteId: text('paciente_id')
      .notNull()
      .references(() => pacientes.id, { onDelete: 'restrict' }),
    profesionalId: text('profesional_id')
      .notNull()
      .references(() => usuarios.id, { onDelete: 'restrict' }),
    fechaHoraInicio: integer('fecha_hora_inicio', {
      mode: 'timestamp',
    }).notNull(),
    fechaHoraFin: integer('fecha_hora_fin', { mode: 'timestamp' }).notNull(),
    duracionMinutos: integer('duracion_minutos').notNull(),
    estado: text('estado', { enum: ESTADOS_TURNO })
      .notNull()
      .default('pendiente'),
    modalidad: text('modalidad', { enum: MODALIDADES_TURNO })
      .notNull()
      .default('presencial'),
    motivoConsulta: text('motivo_consulta'),
    recordatorioEnviado: integer('recordatorio_enviado', { mode: 'boolean' })
      .notNull()
      .default(false),
    // Importe en centavos (ej: $15.000,00 -> 1500000). NULL si no exige seña.
    seniaRequerida: integer('senia_requerida'),
    estadoPago: text('estado_pago', { enum: ESTADOS_PAGO_TURNO })
      .notNull()
      .default('no_aplica'),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (table) => [
    // Índice compuesto principal para consultar agenda por clínica y profesional
    index('turnos_agenda_idx').on(
      table.clinicaId,
      table.profesionalId,
      table.fechaHoraInicio
    ),
    // Evita doble turno en el mismo horario salvo si el anterior fue cancelado
    uniqueIndex('turnos_profesional_inicio_activo_uidx')
      .on(table.clinicaId, table.profesionalId, table.fechaHoraInicio)
      .where(sql`${table.estado} != 'cancelado'`),
    index('turnos_clinica_paciente_idx').on(table.clinicaId, table.pacienteId),
    index('turnos_clinica_estado_inicio_idx').on(
      table.clinicaId,
      table.estado,
      table.fechaHoraInicio
    ),
    // Optimiza el cron worker de recordatorios por WhatsApp
    index('turnos_recordatorios_idx').on(
      table.recordatorioEnviado,
      table.estado,
      table.fechaHoraInicio
    ),
    check('turnos_duracion_pos_chk', sql`${table.duracionMinutos} > 0`),
    check(
      'turnos_rango_valido_chk',
      sql`${table.fechaHoraFin} > ${table.fechaHoraInicio}`
    ),
    check(
      'turnos_senia_no_neg_chk',
      sql`${table.seniaRequerida} IS NULL OR ${table.seniaRequerida} >= 0`
    ),
    check(
      'turnos_estado_chk',
      sql`${table.estado} IN ('pendiente', 'confirmado', 'en_sala', 'en_consulta', 'completado', 'cancelado', 'ausente')`
    ),
    check(
      'turnos_modalidad_chk',
      sql`${table.modalidad} IN ('presencial', 'telemedicina')`
    ),
    check(
      'turnos_estado_pago_chk',
      sql`${table.estadoPago} IN ('no_aplica', 'pendiente', 'pagado', 'reembolsado')`
    ),
  ]
);

// ----------------------------------------------------------------------------
// 5. notas_clinicas (Historia Clínica Electrónica simple)
// ----------------------------------------------------------------------------

export const notasClinicas = sqliteTable(
  'notas_clinicas',
  {
    id: uuidPk(),
    clinicaId: text('clinica_id')
      .notNull()
      .references(() => clinicas.id, { onDelete: 'restrict' }),
    pacienteId: text('paciente_id')
      .notNull()
      .references(() => pacientes.id, { onDelete: 'restrict' }),
    // Nullable para evoluciones o contactos cargados fuera de un turno
    turnoId: text('turno_id').references(() => turnos.id, {
      onDelete: 'set null',
    }),
    profesionalId: text('profesional_id')
      .notNull()
      .references(() => usuarios.id, { onDelete: 'restrict' }),
    contenido: text('contenido').notNull(),
    diagnostico: text('diagnostico'),
    indicacionesPaciente: text('indicaciones_paciente'),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (table) => [
    index('notas_clinicas_clinica_paciente_fecha_idx').on(
      table.clinicaId,
      table.pacienteId,
      table.createdAt
    ),
    index('notas_clinicas_turno_idx').on(table.turnoId),
    index('notas_clinicas_clinica_profesional_idx').on(
      table.clinicaId,
      table.profesionalId
    ),
  ]
);

// ----------------------------------------------------------------------------
// 6. pagos (Señas e intentos de cobro por turno)
// ----------------------------------------------------------------------------

export const pagos = sqliteTable(
  'pagos',
  {
    id: uuidPk(),
    clinicaId: text('clinica_id')
      .notNull()
      .references(() => clinicas.id, { onDelete: 'restrict' }),
    turnoId: text('turno_id')
      .notNull()
      .references(() => turnos.id, { onDelete: 'restrict' }),
    // Importe en centavos (> 0)
    monto: integer('monto').notNull(),
    // Código ISO 4217 (ej: ARS, USD, UYU)
    moneda: text('moneda').notNull().default('ARS'),
    proveedor: text('proveedor', { enum: PROVEEDORES_PAGO }).notNull(),
    // ID externo del proveedor (ej: payment.id de Mercado Pago) para webhooks
    externalId: text('external_id'),
    estado: text('estado', { enum: ESTADOS_PAGO })
      .notNull()
      .default('pendiente'),
    createdAt: createdAtCol(),
  },
  (table) => [
    index('pagos_clinica_turno_idx').on(table.clinicaId, table.turnoId),
    index('pagos_clinica_estado_fecha_idx').on(
      table.clinicaId,
      table.estado,
      table.createdAt
    ),
    // Idempotencia de webhooks: evita registrar dos veces el mismo pago externo
    uniqueIndex('pagos_proveedor_external_id_uidx')
      .on(table.proveedor, table.externalId)
      .where(sql`${table.externalId} IS NOT NULL`),
    check('pagos_monto_pos_chk', sql`${table.monto} > 0`),
    check('pagos_moneda_len_chk', sql`length(${table.moneda}) = 3`),
    check(
      'pagos_proveedor_chk',
      sql`${table.proveedor} IN ('mercado_pago', 'efectivo', 'transferencia')`
    ),
    check(
      'pagos_estado_chk',
      sql`${table.estado} IN ('pendiente', 'aprobado', 'rechazado')`
    ),
  ]
);

// ----------------------------------------------------------------------------
// Relaciones (habilita Drizzle Relational Queries: `db.query.*.findMany`)
// ----------------------------------------------------------------------------

export const clinicasRelations = relations(clinicas, ({ many }) => ({
  usuarios: many(usuarios),
  pacientes: many(pacientes),
  turnos: many(turnos),
  notasClinicas: many(notasClinicas),
  pagos: many(pagos),
}));

export const usuariosRelations = relations(usuarios, ({ one, many }) => ({
  clinica: one(clinicas, {
    fields: [usuarios.clinicaId],
    references: [clinicas.id],
  }),
  turnos: many(turnos),
  notasClinicas: many(notasClinicas),
}));

export const pacientesRelations = relations(pacientes, ({ one, many }) => ({
  clinica: one(clinicas, {
    fields: [pacientes.clinicaId],
    references: [clinicas.id],
  }),
  turnos: many(turnos),
  notasClinicas: many(notasClinicas),
}));

export const turnosRelations = relations(turnos, ({ one, many }) => ({
  clinica: one(clinicas, {
    fields: [turnos.clinicaId],
    references: [clinicas.id],
  }),
  paciente: one(pacientes, {
    fields: [turnos.pacienteId],
    references: [pacientes.id],
  }),
  profesional: one(usuarios, {
    fields: [turnos.profesionalId],
    references: [usuarios.id],
  }),
  notasClinicas: many(notasClinicas),
  pagos: many(pagos),
}));

export const notasClinicasRelations = relations(notasClinicas, ({ one }) => ({
  clinica: one(clinicas, {
    fields: [notasClinicas.clinicaId],
    references: [clinicas.id],
  }),
  paciente: one(pacientes, {
    fields: [notasClinicas.pacienteId],
    references: [pacientes.id],
  }),
  turno: one(turnos, {
    fields: [notasClinicas.turnoId],
    references: [turnos.id],
  }),
  profesional: one(usuarios, {
    fields: [notasClinicas.profesionalId],
    references: [usuarios.id],
  }),
}));

export const pagosRelations = relations(pagos, ({ one }) => ({
  clinica: one(clinicas, {
    fields: [pagos.clinicaId],
    references: [clinicas.id],
  }),
  turno: one(turnos, {
    fields: [pagos.turnoId],
    references: [turnos.id],
  }),
}));

// ----------------------------------------------------------------------------
// Tipos inferidos para `api-rest` y contratos Swagger/OpenAPI
// ----------------------------------------------------------------------------

export type Clinica = typeof clinicas.$inferSelect;
export type NewClinica = typeof clinicas.$inferInsert;

export type Usuario = typeof usuarios.$inferSelect;
export type NewUsuario = typeof usuarios.$inferInsert;

export type Paciente = typeof pacientes.$inferSelect;
export type NewPaciente = typeof pacientes.$inferInsert;

export type Turno = typeof turnos.$inferSelect;
export type NewTurno = typeof turnos.$inferInsert;

export type NotaClinica = typeof notasClinicas.$inferSelect;
export type NewNotaClinica = typeof notasClinicas.$inferInsert;

export type Pago = typeof pagos.$inferSelect;
export type NewPago = typeof pagos.$inferInsert;

// Objeto agrupado útil para pasar a `drizzle(env.DB, { schema })`
export const schema = {
  clinicas,
  usuarios,
  pacientes,
  turnos,
  notasClinicas,
  pagos,
  clinicasRelations,
  usuariosRelations,
  pacientesRelations,
  turnosRelations,
  notasClinicasRelations,
  pagosRelations,
};
