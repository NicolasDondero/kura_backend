import { swaggerUI } from '@hono/swagger-ui';
import { OpenAPIHono } from '@hono/zod-openapi';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { createDb } from './db';
import { authRoutes } from './routes/auth.routes';
import { pacientesRoutes } from './routes/pacientes.routes';
import { saludRoutes } from './routes/salud.routes';
import { turnosRoutes } from './routes/turnos.routes';
import { usuariosRoutes } from './routes/usuarios.routes';
import type { AppEnv } from './types';
import { ApiError, buildErrorBody } from './utils/errors';

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
];

export const app = new OpenAPIHono<AppEnv>({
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

// Esquema de seguridad para el botón "Authorize" en Swagger UI
app.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
});

// Request ID + log estructurado JSON
app.use('*', async (c, next) => {
  const requestId = c.req.header('x-request-id') ?? crypto.randomUUID();
  const inicio = Date.now();
  c.set('requestId', requestId);
  c.header('x-request-id', requestId);

  await next();

  console.log(
    JSON.stringify({
      nivel: 'info',
      requestId,
      metodo: c.req.method,
      ruta: c.req.path,
      status: c.res.status,
      duracionMs: Date.now() - inicio,
      entorno: c.env.ENVIRONMENT ?? 'unknown',
    })
  );
});

// CORS (se restringirá a dominios productivos en el deploy v1.0)
app.use(
  '/api/*',
  cors({
    origin: (origin) => {
      if (!origin) return '*';
      return DEFAULT_ALLOWED_ORIGINS.includes(origin) ? origin : null;
    },
    allowHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    exposeHeaders: ['X-Request-Id'],
  })
);

// Inyección de Drizzle conectado al binding D1 del Worker
app.use('/api/*', async (c, next) => {
  c.set('db', createDb(c.env.DB));
  await next();
});

// Rutas bajo /api
app.route('/api', saludRoutes);
app.route('/api/auth', authRoutes);
app.route('/api/usuarios', usuariosRoutes);
app.route('/api/pacientes', pacientesRoutes);
app.route('/api/turnos', turnosRoutes);

// Especificación OpenAPI 3.1 y Swagger UI
app.doc('/api/openapi.json', {
  openapi: '3.1.0',
  info: {
    title: 'Kura — API REST',
    version: '0.2.0',
    description:
      'API multi-tenant de gestión de turnos, cobro de señas e Historia Clínica Electrónica simple.\n\n' +
      '**Cómo probar endpoints protegidos:** hacé `POST /api/auth/register` o `POST /api/auth/login`, copiá el `token` y cargalo en **Authorize**.\n\n' +
      'Formato de error homogéneo: `{ "ok": false, "error": { "codigo": "...", "mensaje": "..." } }`.',
  },
  servers: [{ url: '/', description: 'Entorno actual' }],
});

app.get('/api/docs', swaggerUI({ url: '/api/openapi.json' }));

// Redirección liviana en raíz hacia la documentación
app.get('/', (c) => c.redirect('/api/docs', 302));

// 404 homogéneo
app.notFound((c) =>
  c.json(
    buildErrorBody(
      'RUTA_NO_ENCONTRADA',
      `No existe la ruta ${c.req.method} ${c.req.path}.`
    ),
    404
  )
);

// Manejo centralizado de errores
app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json(buildErrorBody(err.codigo, err.message, err.detalles), err.status);
  }

  if (err instanceof HTTPException) {
    return c.json(
      buildErrorBody('HTTP_ERROR', err.message || 'Error en la solicitud.'),
      err.status
    );
  }

  console.error(
    JSON.stringify({
      nivel: 'error',
      requestId: c.get('requestId'),
      metodo: c.req.method,
      ruta: c.req.path,
      mensaje: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    })
  );

  return c.json(
    buildErrorBody('ERROR_INTERNO', 'Ocurrió un error inesperado en el servidor.'),
    500
  );
});
