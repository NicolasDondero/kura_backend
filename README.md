# Kura — Backend (API REST + D1)

API REST multi-tenant construida con **Hono**, **Zod OpenAPI / Swagger UI**, **Drizzle ORM** y **Cloudflare D1 (SQLite)** desplegada en **Cloudflare Workers**.

## Estructura de ramas

- `db`: cambios del esquema (`src/db/schema.ts`), migraciones (`drizzle/`) y seed de desarrollo (`db/seed.sql`).
- `api-rest`: endpoints Hono, middlewares, validaciones Zod y documentación OpenAPI.
- `main`: rama integrada. Todo cambio de DB se mergea primero `db` → `main` y luego se sincroniza hacia `api-rest`.

## Desarrollo local

```powershell
npm install
npm run db:migrate:local
npm run db:seed:local     # opcional, solo datos ficticios
npm run dev               # levanta Worker local con --env dev
```

Documentación interactiva (Swagger UI): `http://localhost:8787/api/docs`  
Especificación OpenAPI: `http://localhost:8787/api/openapi.json`  
Healthcheck: `http://localhost:8787/api/salud` (o `?db=1` para probar D1)

## Scripts principales

| Script | Qué hace |
| --- | --- |
| `npm run dev` | Levanta el Worker localmente (`--env dev`). |
| `npm run cf-typegen` | Regenera `worker-configuration.d.ts` desde `wrangler.jsonc`. |
| `npm run typecheck` | Ejecuta `tsc --noEmit`. |
| `npm run db:generate` | Genera una migración SQL en `drizzle/` con Drizzle Kit. |
| `npm run db:migrate:local` | Aplica migraciones en Miniflare local. |
| `npm run db:migrate:dev` | Aplica migraciones en `kura-db-dev` (`--env dev`). |
| `npm run db:migrate:prod` | Aplica migraciones en `kura-db` (**producción**). |
| `npm run deploy:dev` | Deploy del Worker en entorno `dev`. |
| `npm run deploy:prod` | Deploy del Worker en producción. |

> **Regla de deploy:** primero aplicar migraciones en D1, después desplegar el Worker. Nunca correr `db/seed.sql` en producción.

## Convención de respuestas

- Éxito: `{ "ok": true, "data": { ... } }`
- Error: `{ "ok": false, "error": { "codigo": "CODIGO_ESTABLE", "mensaje": "Texto legible." } }`
