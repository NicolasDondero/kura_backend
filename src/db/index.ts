import { drizzle } from 'drizzle-orm/d1';
import { schema } from './schema';

/**
 * Crea una instancia tipada de Drizzle conectada al binding D1 del Worker.
 * Uso en `api-rest`: `const db = createDb(c.env.DB);`
 */
export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export type AppDatabase = ReturnType<typeof createDb>;
export * from './schema';
