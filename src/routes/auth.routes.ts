import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { ROLES_USUARIO } from '../db/schema';
import { requireAuth } from '../middlewares/auth';
import {
  autenticarUsuario,
  obtenerPerfilActual,
  registrarClinica,
} from '../services/auth.service';
import type { AppEnv } from '../types';
import { errorResponseSchema } from '../utils/errors';

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const usuarioPublicoSchema = z
  .object({
    id: z.string().uuid(),
    clinicaId: z.string().uuid(),
    nombre: z.string(),
    email: z.string().email(),
    rol: z.enum(ROLES_USUARIO),
    especialidad: z.string().nullable(),
    activo: z.boolean(),
    createdAt: z.string(),
  })
  .openapi('UsuarioPublico');

const clinicaPublicaSchema = z
  .object({
    id: z.string().uuid(),
    nombre: z.string(),
    slug: z.string(),
    direccion: z.string().nullable(),
    telefono: z.string().nullable(),
    timezone: z.string(),
    activa: z.boolean(),
  })
  .openapi('ClinicaPublica');

const registerBodySchema = z
  .object({
    clinica: z.object({
      nombre: z.string().trim().min(2).max(120).openapi({ example: 'Consultorio Norte' }),
      slug: z
        .string()
        .trim()
        .toLowerCase()
        .min(3)
        .max(60)
        .regex(slugRegex, 'El slug solo acepta minúsculas, números y guiones.')
        .openapi({ example: 'consultorio-norte' }),
      direccion: z.string().trim().max(200).nullable().optional().openapi({ example: 'Av. Cabildo 1234, CABA' }),
      telefono: z.string().trim().max(40).nullable().optional().openapi({ example: '+5491155550000' }),
      timezone: z.string().trim().min(3).max(80).optional().openapi({ example: 'America/Argentina/Buenos_Aires' }),
    }),
    usuario: z.object({
      nombre: z.string().trim().min(2).max(120).openapi({ example: 'Dra. Lucía Fernández' }),
      email: z.string().trim().toLowerCase().email().max(160).openapi({ example: 'lucia@consultorionorte.com.ar' }),
      password: z.string().min(8).max(72).openapi({ example: 'Segura1234!' }),
      especialidad: z.string().trim().max(120).nullable().optional().openapi({ example: 'Clínica Médica' }),
    }),
  })
  .openapi('RegisterRequest');

const loginBodySchema = z
  .object({
    email: z.string().trim().toLowerCase().email().openapi({ example: 'lucia@consultorionorte.com.ar' }),
    password: z.string().min(1).max(72).openapi({ example: 'Segura1234!' }),
  })
  .openapi('LoginRequest');

const authSessionResponseSchema = z
  .object({
    ok: z.literal(true),
    data: z.object({
      token: z.string(),
      expiresIn: z.number().openapi({ example: 7200 }),
      usuario: usuarioPublicoSchema,
      clinica: clinicaPublicaSchema,
    }),
  })
  .openapi('AuthSessionResponse');

const meResponseSchema = z
  .object({
    ok: z.literal(true),
    data: z.object({
      usuario: usuarioPublicoSchema,
      clinica: clinicaPublicaSchema,
    }),
  })
  .openapi('AuthMeResponse');

const registerRoute = createRoute({
  method: 'post',
  path: '/register',
  tags: ['Auth'],
  summary: 'Registrar nueva clínica y usuario administrador',
  description:
    'Onboarding multi-tenant: crea de forma atómica una clínica con `slug` único y su primer usuario con rol `admin`, devolviendo un JWT listo para usar.',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: registerBodySchema } },
    },
  },
  responses: {
    201: {
      description: 'Clínica y administrador creados',
      content: { 'application/json': { schema: authSessionResponseSchema } },
    },
    400: {
      description: 'Datos inválidos',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    409: {
      description: 'Slug o email ya registrado',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

const loginRoute = createRoute({
  method: 'post',
  path: '/login',
  tags: ['Auth'],
  summary: 'Iniciar sesión',
  description: 'Valida credenciales (email en minúsculas) y devuelve un JWT HS256 con `sub`, `clinicaId` y `rol`.',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: loginBodySchema } },
    },
  },
  responses: {
    200: {
      description: 'Sesión iniciada',
      content: { 'application/json': { schema: authSessionResponseSchema } },
    },
    400: {
      description: 'Datos inválidos',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Credenciales incorrectas',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Usuario o clínica deshabilitados',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

const meRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['Auth'],
  summary: 'Obtener perfil autenticado',
  description: 'Devuelve los datos actuales del usuario y de su clínica a partir del JWT Bearer.',
  security: [{ bearerAuth: [] }],
  middleware: [requireAuth] as const,
  responses: {
    200: {
      description: 'Perfil actual',
      content: { 'application/json': { schema: meResponseSchema } },
    },
    401: {
      description: 'Token faltante o inválido',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Usuario o clínica deshabilitados',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

export const authRoutes = new OpenAPIHono<AppEnv>();

authRoutes.openapi(registerRoute, async (c) => {
  const body = c.req.valid('json');
  const data = await registrarClinica(c.get('db'), c.env.JWT_SECRET, body);
  return c.json({ ok: true as const, data }, 201);
});

authRoutes.openapi(loginRoute, async (c) => {
  const body = c.req.valid('json');
  const data = await autenticarUsuario(c.get('db'), c.env.JWT_SECRET, body);
  return c.json({ ok: true as const, data }, 200);
});

authRoutes.openapi(meRoute, async (c) => {
  const data = await obtenerPerfilActual(c.get('db'), c.get('auth'));
  return c.json({ ok: true as const, data }, 200);
});
