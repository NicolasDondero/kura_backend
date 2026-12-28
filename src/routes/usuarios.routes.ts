import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { ROLES_USUARIO } from '../db/schema';
import { requireAuth, requireRole } from '../middlewares/auth';
import {
  actualizarUsuario,
  cambiarEstadoUsuario,
  cambiarPasswordUsuario,
  crearUsuario,
  listarUsuarios,
  obtenerUsuario,
} from '../services/usuarios.service';
import type { AppEnv } from '../types';
import { buildErrorBody, errorResponseSchema } from '../utils/errors';

const usuarioItemSchema = z
  .object({
    id: z.string().uuid(),
    clinicaId: z.string().uuid(),
    nombre: z.string(),
    email: z.string().email(),
    rol: z.enum(ROLES_USUARIO),
    especialidad: z.string().nullable(),
    activo: z.boolean(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi('UsuarioItem');

const paginacionSchema = z
  .object({
    pagina: z.number().int(),
    porPagina: z.number().int(),
    total: z.number().int(),
    totalPaginas: z.number().int(),
  })
  .openapi('Paginacion');

const idParamSchema = z.object({
  id: z
    .string()
    .uuid()
    .openapi({
      param: { name: 'id', in: 'path' },
      description: 'UUID del usuario',
      example: '00000000-0000-4000-8000-000000000011',
    }),
});

const listarQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .openapi({ param: { name: 'q', in: 'query' }, description: 'Busca por nombre o email.' }),
  rol: z
    .enum(ROLES_USUARIO)
    .optional()
    .openapi({ param: { name: 'rol', in: 'query' } }),
  activo: z
    .enum(['true', 'false'])
    .optional()
    .openapi({ param: { name: 'activo', in: 'query' } }),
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

const crearUsuarioBodySchema = z
  .object({
    nombre: z.string().trim().min(2).max(120).openapi({ example: 'Dr. Marcos Gómez' }),
    email: z.string().trim().toLowerCase().email().max(160).openapi({ example: 'marcos@clinica.com.ar' }),
    password: z.string().min(8).max(72).openapi({ example: 'Segura1234!' }),
    rol: z.enum(ROLES_USUARIO).openapi({ example: 'medico' }),
    especialidad: z.string().trim().max(120).nullable().optional().openapi({ example: 'Cardiología' }),
  })
  .openapi('CrearUsuarioRequest');

const actualizarUsuarioBodySchema = z
  .object({
    nombre: z.string().trim().min(2).max(120).optional(),
    email: z.string().trim().toLowerCase().email().max(160).optional(),
    rol: z.enum(ROLES_USUARIO).optional(),
    especialidad: z.string().trim().max(120).nullable().optional(),
  })
  .openapi('ActualizarUsuarioRequest');

const cambiarPasswordBodySchema = z
  .object({
    password: z.string().min(8).max(72).openapi({ example: 'NuevaClave123!' }),
  })
  .openapi('CambiarPasswordRequest');

const cambiarEstadoBodySchema = z
  .object({
    activo: z.boolean().openapi({ example: false }),
  })
  .openapi('CambiarEstadoUsuarioRequest');

const listarRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Usuarios'],
  summary: 'Listar usuarios de la clínica',
  description: 'Solo rol `admin`. Devuelve usuarios de la clínica autenticada con búsqueda, filtros y paginación.',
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
              usuarios: z.array(usuarioItemSchema),
              paginacion: paginacionSchema,
            }),
          }),
        },
      },
    },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    403: { description: 'Sin permisos', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const obtenerRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Usuarios'],
  summary: 'Obtener un usuario de la clínica',
  security: [{ bearerAuth: [] }],
  request: { params: idParamSchema },
  responses: {
    200: {
      description: 'Detalle del usuario',
      content: {
        'application/json': {
          schema: z.object({ ok: z.literal(true), data: usuarioItemSchema }),
        },
      },
    },
    400: { description: 'ID inválido', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    403: { description: 'Sin permisos', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Usuario no encontrado', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const crearRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Usuarios'],
  summary: 'Crear usuario en la clínica',
  description: 'Solo rol `admin`. Crea un `medico`, `recepcionista` u otro `admin` dentro de la misma clínica.',
  security: [{ bearerAuth: [] }],
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: crearUsuarioBodySchema } },
    },
  },
  responses: {
    201: {
      description: 'Usuario creado',
      content: {
        'application/json': {
          schema: z.object({ ok: z.literal(true), data: usuarioItemSchema }),
        },
      },
    },
    400: { description: 'Datos inválidos', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    403: { description: 'Sin permisos', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'Email duplicado', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const actualizarRoute = createRoute({
  method: 'put',
  path: '/{id}',
  tags: ['Usuarios'],
  summary: 'Actualizar datos y rol de un usuario',
  description: 'Solo rol `admin`. Protege al último administrador activo de la clínica.',
  security: [{ bearerAuth: [] }],
  request: {
    params: idParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: actualizarUsuarioBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Usuario actualizado',
      content: {
        'application/json': {
          schema: z.object({ ok: z.literal(true), data: usuarioItemSchema }),
        },
      },
    },
    400: { description: 'Datos inválidos o sin cambios', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    403: { description: 'Sin permisos', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Usuario no encontrado', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'Email duplicado o último admin', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const cambiarPasswordRoute = createRoute({
  method: 'put',
  path: '/{id}/password',
  tags: ['Usuarios'],
  summary: 'Reiniciar contraseña de un usuario',
  security: [{ bearerAuth: [] }],
  request: {
    params: idParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: cambiarPasswordBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Contraseña actualizada',
      content: {
        'application/json': {
          schema: z.object({
            ok: z.literal(true),
            data: z.object({ id: z.string().uuid(), passwordActualizada: z.literal(true) }),
          }),
        },
      },
    },
    400: { description: 'Contraseña inválida', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    403: { description: 'Sin permisos', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Usuario no encontrado', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

const cambiarEstadoRoute = createRoute({
  method: 'put',
  path: '/{id}/estado',
  tags: ['Usuarios'],
  summary: 'Baja y alta lógica de un usuario',
  description: 'Solo rol `admin`. No permite deshabilitarse a sí mismo ni al último admin activo.',
  security: [{ bearerAuth: [] }],
  request: {
    params: idParamSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: cambiarEstadoBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Estado actualizado',
      content: {
        'application/json': {
          schema: z.object({ ok: z.literal(true), data: usuarioItemSchema }),
        },
      },
    },
    400: { description: 'Datos inválidos', content: { 'application/json': { schema: errorResponseSchema } } },
    401: { description: 'No autenticado', content: { 'application/json': { schema: errorResponseSchema } } },
    403: { description: 'Sin permisos', content: { 'application/json': { schema: errorResponseSchema } } },
    404: { description: 'Usuario no encontrado', content: { 'application/json': { schema: errorResponseSchema } } },
    409: { description: 'Usuario propio o último admin', content: { 'application/json': { schema: errorResponseSchema } } },
  },
});

export const usuariosRoutes = new OpenAPIHono<AppEnv>({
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

usuariosRoutes.use('*', requireAuth, requireRole('admin'));

usuariosRoutes.openapi(listarRoute, async (c) => {
  const q = c.req.valid('query');
  const data = await listarUsuarios(c.get('db'), c.get('auth').clinicaId, {
    q: q.q,
    rol: q.rol,
    activo: q.activo === undefined ? undefined : q.activo === 'true',
    pagina: q.pagina,
    porPagina: q.porPagina,
  });
  return c.json({ ok: true as const, data }, 200);
});

usuariosRoutes.openapi(obtenerRoute, async (c) => {
  const { id } = c.req.valid('param');
  const data = await obtenerUsuario(c.get('db'), c.get('auth').clinicaId, id);
  return c.json({ ok: true as const, data }, 200);
});

usuariosRoutes.openapi(crearRoute, async (c) => {
  const body = c.req.valid('json');
  const data = await crearUsuario(c.get('db'), c.get('auth').clinicaId, body);
  return c.json({ ok: true as const, data }, 201);
});

usuariosRoutes.openapi(actualizarRoute, async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const data = await actualizarUsuario(c.get('db'), c.get('auth'), id, body);
  return c.json({ ok: true as const, data }, 200);
});

usuariosRoutes.openapi(cambiarPasswordRoute, async (c) => {
  const { id } = c.req.valid('param');
  const { password } = c.req.valid('json');
  const data = await cambiarPasswordUsuario(
    c.get('db'),
    c.get('auth').clinicaId,
    id,
    password
  );
  return c.json({ ok: true as const, data }, 200);
});

usuariosRoutes.openapi(cambiarEstadoRoute, async (c) => {
  const { id } = c.req.valid('param');
  const { activo } = c.req.valid('json');
  const data = await cambiarEstadoUsuario(
    c.get('db'),
    c.get('auth'),
    id,
    activo
  );
  return c.json({ ok: true as const, data }, 200);
});
