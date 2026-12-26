// node apps/nassij/src/licence.js activate <server> (key on standard input) | renew | release
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { verifyPrivateStorage } from '../../../packages/shared/src/runtime.ts';
import { activate, activationFile, release, renew } from './activate.ts';
import type { Store } from './activate.ts';
import { associationConfig, associationDatabase } from './config.ts';
import { fileURLToPath } from 'node:url';

let pool: ReturnType<typeof openDatabase> | undefined;
try {
  const [command, server] = process.argv.slice(2);
  const config = await associationConfig();
  await verifyPrivateStorage(config.privateStorage, fileURLToPath(new URL('../../../', import.meta.url)));
  const path = join(config.privateStorage, 'activation.json');
  const store: Store = {
    read: async () => {
      const source = await readFile(path, 'utf8').catch(() => undefined);
      return source === undefined ? undefined : activationFile.parse(JSON.parse(source));
    },
    write: (value) => writeFile(path, JSON.stringify(value), { mode: 0o600 }),
  };
  pool = openDatabase(associationDatabase());
  if (command === 'activate' && server) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    const licenceKey = Buffer.concat(chunks).toString('utf8').trim();
    console.info(JSON.stringify(await activate(pool, config, store, { server, licenceKey })));
  } else if (command === 'renew') console.info(JSON.stringify(await renew(pool, config, store)));
  else if (command === 'release') console.info(JSON.stringify(await release(pool, config, store)));
  else throw new Error('USAGE');
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('Licence : ' + message);
  process.exitCode = 1;
} finally {
  await pool?.end();
}
