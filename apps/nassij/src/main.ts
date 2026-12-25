import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { createAssociationApp } from './app.ts';
import { associationConfig, associationDatabase } from './config.ts';

const pool = openDatabase(associationDatabase());
try {
  const app = await createAssociationApp(pool, await associationConfig(), {
    appRoot: fileURLToPath(new URL('../', import.meta.url)),
    migrations: new URL('../migrations/', import.meta.url),
  });
  const port = z.coerce.number().int().min(1).max(65535).parse(process.env.PORT ?? process.env.NASSIJ_PORT ?? 3000);
  await app.listen({ host: process.env.NASSIJ_HOST ?? '127.0.0.1', port });
  console.info('NASSIJ prêt sur le port ' + port);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => void app.close().finally(() => pool.end()));
  }
} catch (error) {
  await pool.end();
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('NASSIJ : ' + message);
  process.exitCode = 1;
}
