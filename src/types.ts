import type { AppDatabase } from './db';

/**
 * Contexto tipado compartido por toda la aplicación Hono.
 * `Env` proviene de `worker-configuration.d.ts` (generado con `npm run cf-typegen`).
 */
export type AppEnv = {
  Bindings: Env;
  Variables: {
    requestId: string;
    db: AppDatabase;
  };
};
