import { z } from 'zod';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { createLicenceApp } from './app.ts';
import { licenceConfig, licenceDatabase } from './config.ts';
import { openPreinscription } from './preinscription.ts';

let pool: ReturnType<typeof openDatabase> | undefined;
try {
  const database = openDatabase(licenceDatabase());
  pool = database;
  const config = await licenceConfig();
  const site = 'prelaunch' in config ? config.prelaunch : undefined;
  const preinscription = site && await openPreinscription(site.directory, site.command,
    fileURLToPath(new URL('../../../', import.meta.url)));
  const app = await createLicenceApp(database, config, new URL('../migrations/', import.meta.url), { preinscription });
  const host = process.env.LICENCE_HOST ?? '127.0.0.1';
  if (config.mode === 'recette' && host !== '127.0.0.1' && host !== '::1') {
    throw new Error('RECETTE_ISSUER_REQUIRES_LOOPBACK');
  }
  const port = z.coerce.number().int().min(1).max(65535).parse(process.env.PORT ?? process.env.LICENCE_PORT ?? 3001);
  await app.listen({ host, port });
  console.info('Serveur de licences prêt sur le port ' + port);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => void app.close().finally(() => database.end()).catch(() => { process.exitCode = 1; }));
  }
} catch (error) {
  await pool?.end().catch(() => undefined);
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('Serveur de licences : ' + message);
  process.exitCode = 1;
}
