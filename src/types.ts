import type { AppDatabase } from './db';
import type { RolUsuario } from './db/schema';

export type AuthContext = {
  usuarioId: string;
  clinicaId: string;
  rol: RolUsuario;
};

/**
 * Contexto tipado compartido por toda la aplicación Hono.
 * `Env` proviene de `worker-configuration.d.ts` (generado con `npm run cf-typegen`).
 * `JWT_SECRET` se carga vía `wrangler secret put` en remoto o `.dev.vars` en local.
 */
export type AppEnv = {
  Bindings: Env & {
    JWT_SECRET?: string;
  };
  Variables: {
    requestId: string;
    db: AppDatabase;
    auth: AuthContext;
  };
};
