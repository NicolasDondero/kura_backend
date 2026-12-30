import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { requireAuth } from '../middlewares/auth';
import {
  actualizarPaciente,
  crearPaciente,
  listarPacientes,
  obtenerPaciente,
  verificarDniPaciente,
} from '../services/pacientes.service';
import type { AppEnv } from '../types';
import { buildErrorBody, errorResponseSchema } from '../utils/errors';

const pacienteSchema = z
  .object({
    id: z.string().uuid(),
    clinicaId: z.string().uuid(),
    nombre: z.string(),
    apellido: z.string(),
    dni: z.string(),
    telefono: z.string(),
    email: z.string().email().nullable(),
    fechaNacimiento: z.string().nullable(),
    obraSocial: z.string().nullable(),
    numeroAfiliado: z.string().nullable(),
    notasGenerales: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi('Paciente');

const paginacionSchema = z.object({
  pagina: z.number().int(),
  porPagina: z.number().int(),
  total: z.number().int(),
  totalPaginas: z.number().int(),
});

const idParamSchema = z.object({
  id: z
    .string()
    .uuid()
    .openapi({
      param: { name: 'id', in: 'path' },
      description: 'UUID del paciente',
    }),
});

const dniParamSchema = z.object({
  dni: z
    .string()
    .trim()
    .min(6)
    .max(20)
    .openapi({
      param: { name: 'dni', in: 'path' },
      description: 'DNI (admite puntos o guiones)',
      example: '30.111.222',
    }),
});

const listarQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .openapi({
      param: { name: 'q', in: 'query' },
      description: 'Busca por nombre, apellido, DNI o teléfono (acepta varias palabras).',
    }),
  obraSocial: z
    .string()
    .trim()
    .max(80)
    .optional()
    .openapi({
      param: { name: 'obraSocial', in: 'query' },
      description: 'Filtra por cobertura/obra social.',
    }),
  pagina: z.coerce
    .number()
    .int()
    .min(1)
    .default(1)
    .openapi({ param: { name: 'pagina', in: 'query' }, example: 1 }),
  porPagina: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(20)
    .openapi({ param: { name: 'porPagina', in: 'query' }, example: 20 }),
});

const crearPacienteBodySchema = z
  .object({
    nombre: z.string().trim().min(2).max(100).openapi({ example: 'Lucía' }),
    apellido: z.string().trim().min(2).max(100).openapi({ example: 'Martínez' }),
    dni: z.string().trim().min(6).max(20).openapi({ example: '32.456.789' }),
    telefono: z.string().trim().min(8).max(30).openapi({ example: '+54 9 11 5555-4433' }),
    email: z.string().trim().toLowerCase().email().max(160).nullable().optional().openapi({ example: 'lucia@example.com' }),
    fechaNacimiento: z.string().trim().nullable().optional().openapi({ example: '1992-08-15' }),
    obraSocial: z.string().trim().max(120).nullable().optional().openapi({ example: 'OSDE' }),
    numeroAfiliado: z.string().trim().max(60).nullable().optional().openapi({ example: '1234567890' }),
    notasGenerales: z.string().trim().max(1000).nullable().optional().openapi({ example: 'Prefiere turnos por la tarde.' }),
  })
  .openapi('CrearPacienteRequest');

const actualizarPacienteBodySchema = z
  .object({
    nombre: z.string().trim().min(2).max(100).optional(),
    apellido: z.string().trim().min(2).max(100).optional(),
    dni: z.string().trim().min(6).max(20).optional(),
    telefono: z.string().trim().min(8).max(30).optional(),
    email: z.string().trim().toLowerCase().email().max(160).nullable().optional(),
    fechaNacimiento: z.string().trim().nullable().optional(),
    obraSocial: z.string().trim().max(120).nullable().optional(),
    numeroAfiliado: z.string().trim().max(60).nullable().optional(),
    notasGenerales: z.string().trim().max(1000).nullable().optional(),
  })
  .openapi('ActualizarPacienteRequest');

const listarRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Pacientes'],
  summary: 'Listar y buscar pacientes de la clínica',
  description: 'Aislado por `clinicaId`. Soporta búsqueda multipalabra en nombre, apellido, DNI y teléfono.',
  security: [{ bearerAuth: [] }],
  request: { query: listarQuerySchema },
  responses: {
    200: {
      description: 'Listado paginado',
      content: {
        'application/json': {
          schema: z.object({
            ok: z.literal(true),
            data: z.object({
              pacientes: z.array(pacienteSchema),
              paginacion: paginacionSchema,
            }),
          }),
        },
      },
    },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const verificarDniRoute = createRoute({
  method: 'get',
  path: '/verificar-dni/{dni}',
  tags: ['Pacientes'],
  summary: 'Verificar si un DNI ya existe en la clínica',
  description: 'Permite avisar en el alta antes de guardar si el paciente ya está cargado en la clínica.',
  security: [{ bearerAuth: [] }],
  request: { params: dniParamSchema },
  responses: {
    200: {
      description: 'Resultado de la verificación',
      content: {
        'application/json': {
          schema: z.object({
            ok: z.literal(true),
            data: z.object({
              dni: z.string(),
              existe: z.boolean(),
              paciente: z
                .object({
                  id: z.string().uuid(),
                  nombre: z.string(),
                  apellido: z.string(),
                  dni: z.string(),
                })
                .nullable(),
            }),
          }),
        },
      },
    },
    400: { description: 'DNI inválido', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const obtenerRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Pacientes'],
  summary: 'Obtener ficha de un paciente',
  security: [{ bearerAuth: [] }],
  request: { params: idParamSchema },
  responses: {
    200: {
      description: 'Paciente encontrado',
      content: {
        'application/json': {
          schema: z.object({ ok: z.literal(true), data: pacienteSchema }),
        },
      },
    },
    400: { description: 'ID inválido', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Paciente no encontrado', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const crearRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Pacientes'],
  summary: 'Crear paciente',
  description: 'Normaliza DNI (solo dígitos) y teléfono (formato compacto para WhatsApp).',
  security: [{ bearerAuth: [] }],
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: crearPacienteBodySchema } },
    },
  },
  responses: {
    201: {
      description: 'Paciente creado',
      content: {
        'application/json': {
          schema: z.object({ ok: z.literal(true), data: pacienteSchema }),
        },
      },
    },
    400: { description: 'Datos inválidos', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'DNI duplicado en la clínica', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const actualizarRoute = createRoute({
  method: 'put',
  path: '/{id}',
  tags: ['Pacientes'],
  summary: 'Actualizar datos de un paciente',
  security: [{ bearerAuth: [] }],
  request: {
    params: idParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: actualizarPacienteBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Paciente actualizado',
      content: {
        'application/json': {
          schema: z.object({ ok: z.literal(true), data: pacienteSchema }),
        },
      },
    },
    400: { description: 'Datos inválidos o sin cambios', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Paciente no encontrado', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'DNI duplicado en la clínica', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

export const pacientesRoutes = new OpenAPIHono<AppEnv>({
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

pacientesRoutes.use('*', requireAuth);

pacientesRoutes.openapi(listarRoute, async (c) => {
  const query = c.req.valid('query');
  const data = await listarPacientes(c.get('db'), c.get('auth').clinicaId, query);
  return c.json({ ok: true as const, data }, 200);
});

pacientesRoutes.openapi(verificarDniRoute, async (c) => {
  const { dni } = c.req.valid('param');
  const data = await verificarDniPaciente(c.get('db'), c.get('auth').clinicaId, dni);
  return c.json({ ok: true as const, data }, 200);
});

pacientesRoutes.openapi(obtenerRoute, async (c) => {
  const { id } = c.req.valid('param');
  const data = await obtenerPaciente(c.get('db'), c.get('auth').clinicaId, id);
  return c.json({ ok: true as const, data }, 200);
});

pacientesRoutes.openapi(crearRoute, async (c) => {
  const body = c.req.valid('json');
  const data = await crearPaciente(c.get('db'), c.get('auth').clinicaId, body);
  return c.json({ ok: true as const, data }, 201);
});

pacientesRoutes.openapi(actualizarRoute, async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const data = await actualizarPaciente(c.get('db'), c.get('auth').clinicaId, id, body);
  return c.json({ ok: true as const, data }, 200);
});
