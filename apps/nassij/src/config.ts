import { importSPKI } from 'jose';
import { z } from 'zod';
import { databaseConfig } from '../../../packages/shared/src/database.ts';
import { readMode, readOrigin } from '../../../packages/shared/src/runtime.ts';

export function associationDatabase() {
  const e = process.env;
  return databaseConfig.parse({
    host: e.NASSIJ_DB_HOST ?? '127.0.0.1',
    port: e.NASSIJ_DB_PORT ?? 3306,
    database: e.NASSIJ_DB_NAME,
    user: e.NASSIJ_DB_USER,
    password: e.NASSIJ_DB_PASSWORD,
  });
}

export async function associationConfig() {
  const e = process.env;
  const mode = readMode(e.NASSIJ_MODE);
  const keys = z.record(z.string().regex(/^[A-Za-z0-9_-]{1,60}$/), z.string())
    .parse(JSON.parse(e.NASSIJ_LICENCE_PUBLIC_KEYS ?? '{}'));
  if (!Object.keys(keys).length || Object.keys(keys).some((key) => !key.startsWith(mode + '-'))) {
    throw new Error('NO_VALID_LICENCE_KEYS');
  }
  return {
    mode,
    origin: readOrigin(e.NASSIJ_PUBLIC_ORIGIN, mode),
    installationId: z.uuid().parse(e.NASSIJ_INSTALLATION_ID),
    setupSecret: z.string().min(32).max(256).parse(e.NASSIJ_SETUP_SECRET),
    privateStorage: z.string().min(1).parse(e.NASSIJ_PRIVATE_STORAGE),
    keys: new Map(await Promise.all(Object.entries(keys).map(async ([id, pem]) =>
      [id, await importSPKI(pem, 'EdDSA')] as const))),
  };
}
