import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../types';
import { ApiError, errorResponseSchema } from '../utils/errors';

const saludQuerySchema = z.object({
  db: z
    .enum(['0', '1'])
    .optional()
    .openapi({
      param: { name: 'db', in: 'query' },
      description: 'Si es `1`, verifica también conectividad contra Cloudflare D1.',
      example: '1',
    }),
});

const saludResponseSchema = z
  .object({
    ok: z.literal(true),
    data: z.object({
      servicio: z.string().openapi({ example: 'kura-backend' }),
      estado: z.literal('ok'),
      entorno: z.string().openapi({ example: 'dev' }),
      timestamp: z.string().openapi({ example: '2026-12-26T19:55:00.000Z' }),
      db: z
        .object({
          estado: z.literal('ok'),
          latenciaMs: z.number().openapi({ example: 2 }),
        })
        .optional(),
    }),
  })
  .openapi('SaludResponse');

const getSaludRoute = createRoute({
  method: 'get',
  path: '/salud',
  tags: ['Salud'],
  summary: 'Chequeo de estado del servicio',
  description:
    'Confirma que la API está operativa. Con `?db=1` ejecuta un `SELECT 1` sobre D1 para comprobar conectividad.',
  request: {
    query: saludQuerySchema,
  },
  responses: {
    200: {
      description: 'Servicio operativo',
      content: {
        'application/json': {
          schema: saludResponseSchema,
        },
      },
    },
    503: {
      description: 'Error de conectividad con la base de datos',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});

export const saludRoutes = new OpenAPIHono<AppEnv>();

saludRoutes.openapi(getSaludRoute, async (c) => {
  const { db: checkDb } = c.req.valid('query');
  let dbInfo: { estado: 'ok'; latenciaMs: number } | undefined;

  if (checkDb === '1') {
    const inicio = Date.now();
    try {
      await c.env.DB.prepare('SELECT 1 AS ok').first();
      dbInfo = { estado: 'ok', latenciaMs: Date.now() - inicio };
    } catch (err) {
      console.error(
        JSON.stringify({
          nivel: 'error',
          evento: 'salud_db_error',
          requestId: c.get('requestId'),
          mensaje: err instanceof Error ? err.message : String(err),
        })
      );
      throw new ApiError(
        503,
        'DB_NO_DISPONIBLE',
        'No se pudo conectar con la base de datos.'
      );
    }
  }

  return c.json(
    {
      ok: true as const,
      data: {
        servicio: 'kura-backend',
        estado: 'ok' as const,
        entorno: c.env.ENVIRONMENT ?? 'unknown',
        timestamp: new Date().toISOString(),
        ...(dbInfo ? { db: dbInfo } : {}),
      },
    },
    200
  );
});
