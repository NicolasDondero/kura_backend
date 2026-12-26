import { z } from '@hono/zod-openapi';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/**
 * Error controlado de la API. Garantiza la forma homogénea:
 * `{ ok: false, error: { codigo, mensaje, detalles? } }`
 */
export class ApiError extends Error {
  readonly status: ContentfulStatusCode;
  readonly codigo: string;
  readonly detalles?: unknown;

  constructor(
    status: ContentfulStatusCode,
    codigo: string,
    mensaje: string,
    detalles?: unknown
  ) {
    super(mensaje);
    this.name = 'ApiError';
    this.status = status;
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

export const errorResponseSchema = z
  .object({
    ok: z.literal(false),
    error: z.object({
      codigo: z.string().openapi({ example: 'VALIDACION_INVALIDA' }),
      mensaje: z.string().openapi({ example: 'Los datos enviados no son válidos.' }),
      detalles: z.unknown().optional(),
    }),
  })
  .openapi('ErrorResponse');

export function buildErrorBody(
  codigo: string,
  mensaje: string,
  detalles?: unknown
) {
  return {
    ok: false as const,
    error:
      detalles !== undefined
        ? { codigo, mensaje, detalles }
        : { codigo, mensaje },
  };
}

/**
 * Detecta violaciones de `UNIQUE constraint` en Cloudflare D1 / SQLite.
 */
export function isUniqueConstraintError(err: unknown, fragment?: string): boolean {
  const parts: string[] = [];
  if (err instanceof Error) {
    parts.push(err.message);
    if (err.cause instanceof Error) parts.push(err.cause.message);
  } else {
    parts.push(String(err));
  }
  const combined = parts.join(' | ');
  if (!/UNIQUE constraint failed/i.test(combined)) return false;
  return fragment ? combined.includes(fragment) : true;
}
