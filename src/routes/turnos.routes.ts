import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  ESTADOS_PAGO_TURNO,
  ESTADOS_TURNO,
  MODALIDADES_TURNO,
  ROLES_USUARIO,
} from '../db/schema';
import { requireAuth } from '../middlewares/auth';
import {
  actualizarTurno,
  cambiarEstadoTurno,
  crearTurno,
  listarProfesionalesAgenda,
  listarTurnos,
  obtenerTurno,
} from '../services/turnos.service';
import type { AppEnv } from '../types';
import { buildErrorBody, errorResponseSchema } from '../utils/errors';

const turnoSchema = z
  .object({
    id: z.string().uuid(),
    clinicaId: z.string().uuid(),
    pacienteId: z.string().uuid(),
    profesionalId: z.string().uuid(),
    fechaHoraInicio: z.string(),
    fechaHoraFin: z.string(),
    duracionMinutos: z.number().int(),
    estado: z.enum(ESTADOS_TURNO),
    modalidad: z.enum(MODALIDADES_TURNO),
    motivoConsulta: z.string().nullable(),
    recordatorioEnviado: z.boolean(),
    seniaRequerida: z.number().int().nullable(),
    estadoPago: z.enum(ESTADOS_PAGO_TURNO),
    createdAt: z.string(),
    updatedAt: z.string(),
    paciente: z.object({
      id: z.string().uuid(),
      nombre: z.string(),
      apellido: z.string(),
      dni: z.string(),
      telefono: z.string(),
    }),
    profesional: z.object({
      id: z.string().uuid(),
      nombre: z.string(),
      especialidad: z.string().nullable(),
    }),
  })
  .openapi('Turno');

const idParamSchema = z.object({
  id: z.string().uuid().openapi({ param: { name: 'id', in: 'path' } }),
});

const listarQuerySchema = z.object({
  profesionalId: z.string().uuid().optional().openapi({ param: { name: 'profesionalId', in: 'query' } }),
  pacienteId: z.string().uuid().optional().openapi({ param: { name: 'pacienteId', in: 'query' } }),
  estado: z.enum(ESTADOS_TURNO).optional().openapi({ param: { name: 'estado', in: 'query' } }),
  desde: z.string().optional().openapi({
    param: { name: 'desde', in: 'query' },
    description: 'Fecha/hora mínima ISO 8601 (ej: 2026-12-30T00:00:00Z).',
  }),
  hasta: z.string().optional().openapi({
    param: { name: 'hasta', in: 'query' },
    description: 'Fecha/hora máxima ISO 8601 (ej: 2026-12-30T23:59:59Z).',
  }),
  pagina: z.coerce.number().int().min(1).default(1).openapi({ param: { name: 'pagina', in: 'query' } }),
  porPagina: z.coerce.number().int().min(1).max(100).default(50).openapi({ param: { name: 'porPagina', in: 'query' } }),
});

const crearTurnoBodySchema = z
  .object({
    pacienteId: z.string().uuid(),
    profesionalId: z.string().uuid(),
    fechaHoraInicio: z.string().openapi({ example: '2026-12-31T13:00:00.000Z' }),
    duracionMinutos: z.number().int().min(5).max(480).openapi({ example: 30 }),
    modalidad: z.enum(MODALIDADES_TURNO).default('presencial'),
    motivoConsulta: z.string().trim().max(500).nullable().optional(),
    seniaRequerida: z.number().int().min(0).nullable().optional().openapi({
      description: 'Seña requerida en centavos (ej: 1500000 = $15.000,00 ARS).',
      example: 1500000,
    }),
  })
  .openapi('CrearTurnoRequest');

const actualizarTurnoBodySchema = z
  .object({
    profesionalId: z.string().uuid().optional(),
    fechaHoraInicio: z.string().optional(),
    duracionMinutos: z.number().int().min(5).max(480).optional(),
    modalidad: z.enum(MODALIDADES_TURNO).optional(),
    motivoConsulta: z.string().trim().max(500).nullable().optional(),
    seniaRequerida: z.number().int().min(0).nullable().optional(),
  })
  .openapi('ActualizarTurnoRequest');

const cambiarEstadoBodySchema = z
  .object({
    estado: z.enum(ESTADOS_TURNO).openapi({ example: 'confirmado' }),
  })
  .openapi('CambiarEstadoTurnoRequest');

const profesionalesRoute = createRoute({
  method: 'get',
  path: '/profesionales',
  tags: ['Agenda'],
  summary: 'Listar profesionales habilitados para agenda',
  description: 'Accessible a todos los roles autenticados (incluye `recepcionista`) para poblar selectores de agenda.',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Profesionales activos de la clínica',
      content: {
        'application/json': {
          schema: z.object({
            ok: z.literal(true),
            data: z.array(
              z.object({
                id: z.string().uuid(),
                nombre: z.string(),
                especialidad: z.string().nullable(),
                rol: z.enum(ROLES_USUARIO),
              })
            ),
          }),
        },
      },
    },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const listarRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Agenda'],
  summary: 'Listar turnos (agenda)',
  description: 'Filtra por profesional, paciente, estado y rango de fechas (`desde`/`hasta`).',
  security: [{ bearerAuth: [] }],
  request: { query: listarQuerySchema },
  responses: {
    200: {
      description: 'Agenda paginada',
      content: {
        'application/json': {
          schema: z.object({
            ok: z.literal(true),
            data: z.object({
              turnos: z.array(turnoSchema),
              paginacion: z.object({
                pagina: z.number().int(),
                porPagina: z.number().int(),
                total: z.number().int(),
                totalPaginas: z.number().int(),
              }),
            }),
          }),
        },
      },
    },
    400: { description: 'Filtros inválidos', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const obtenerRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Agenda'],
  summary: 'Obtener detalle de un turno',
  security: [{ bearerAuth: [] }],
  request: { params: idParamSchema },
  responses: {
    200: { description: 'Turno encontrado', content: { 'application/json': { schema: z.object({ ok: z.literal(true), data: turnoSchema }) } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Turno no encontrado', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const crearRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Agenda'],
  summary: 'Crear turno (con validación de solapamientos)',
  security: [{ bearerAuth: [] }],
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: crearTurnoBodySchema } },
    },
  },
  responses: {
    201: { description: 'Turno creado', content: { 'application/json': { schema: z.object({ ok: z.literal(true), data: turnoSchema }) } } },
    400: { description: 'Datos inválidos', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Paciente o profesional no encontrado', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'Turno superpuesto o profesional inactivo', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const actualizarRoute = createRoute({
  method: 'put',
  path: '/{id}',
  tags: ['Agenda'],
  summary: 'Reprogramar o editar un turno',
  description: 'Valida solapamientos al cambiar profesional, inicio o duración. Si cambia el horario, resetea `recordatorioEnviado`.',
  security: [{ bearerAuth: [] }],
  request: {
    params: idParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: actualizarTurnoBodySchema } },
    },
  },
  responses: {
    200: { description: 'Turno actualizado', content: { 'application/json': { schema: z.object({ ok: z.literal(true), data: turnoSchema }) } } },
    400: { description: 'Datos inválidos o sin cambios', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Turno o profesional no encontrado', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'Turno superpuesto o en estado terminal', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const cambiarEstadoRoute = createRoute({
  method: 'patch',
  path: '/{id}/estado',
  tags: ['Agenda'],
  summary: 'Cambiar estado del turno',
  description: 'Valida transiciones permitidas (`pendiente → confirmado → en_sala → en_consulta → completado` / `cancelado` / `ausente`). Al cancelar, el horario queda libre.',
  security: [{ bearerAuth: [] }],
  request: {
    params: idParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: cambiarEstadoBodySchema } },
    },
  },
  responses: {
    200: { description: 'Estado actualizado', content: { 'application/json': { schema: z.object({ ok: z.literal(true), data: turnoSchema }) } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Turno no encontrado', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'Transición de estado inválida', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

export const turnosRoutes = new OpenAPIHono<AppEnv>({
  defaultHook: (result, c) => {
    if (!result.success) {
      return c.json(
        buildErrorBody(
          'VALIDACION_INVALIDA',
          'Los datos enviados no cumplen el formato esperado.',
          result.error.issues.map((issue) => ({
            campo: issue.path.join('.'),
            mensaje: issue.message,
          }))
        ),
        400
      );
    }
  },
});

turnosRoutes.use('*', requireAuth);

turnosRoutes.openapi(profesionalesRoute, async (c) => {
  const data = await listarProfesionalesAgenda(c.get('db'), c.get('auth').clinicaId);
  return c.json({ ok: true as const, data }, 200);
});

turnosRoutes.openapi(listarRoute, async (c) => {
  const query = c.req.valid('query');
  const data = await listarTurnos(c.get('db'), c.get('auth').clinicaId, query);
  return c.json({ ok: true as const, data }, 200);
});

turnosRoutes.openapi(obtenerRoute, async (c) => {
  const { id } = c.req.valid('param');
  const data = await obtenerTurno(c.get('db'), c.get('auth').clinicaId, id);
  return c.json({ ok: true as const, data }, 200);
});

turnosRoutes.openapi(crearRoute, async (c) => {
  const body = c.req.valid('json');
  const data = await crearTurno(c.get('db'), c.get('auth').clinicaId, body);
  return c.json({ ok: true as const, data }, 201);
});

turnosRoutes.openapi(actualizarRoute, async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const data = await actualizarTurno(c.get('db'), c.get('auth').clinicaId, id, body);
  return c.json({ ok: true as const, data }, 200);
});

turnosRoutes.openapi(cambiarEstadoRoute, async (c) => {
  const { id } = c.req.valid('param');
  const { estado } = c.req.valid('json');
  const data = await cambiarEstadoTurno(c.get('db'), c.get('auth').clinicaId, id, estado);
  return c.json({ ok: true as const, data }, 200);
});
