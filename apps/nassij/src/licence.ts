// node apps/nassij/src/licence.js activate [server, or NASSIJ_LICENCE_SERVER] (key on standard input) | renew | renew-due | release |
// verify-package <package> <signed manifest> (before an update)
import { readFile } from 'node:fs/promises';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { verifyPrivateStorage } from '../../../packages/shared/src/runtime.ts';
import { activate, activationStore, autoRenew, release, renew } from './activate.ts';
import { associationConfig, associationDatabase } from './config.ts';
import { verifyPackage } from './distribution.ts';
import { scheduledEnvironment } from './installation-config.ts';
import { editorKeys } from './licensing.ts';
import { fileURLToPath } from 'node:url';

let pool: ReturnType<typeof openDatabase> | undefined;
try {
  const environment = await scheduledEnvironment();
  const [command, server = environment.NASSIJ_LICENCE_SERVER] = process.argv.slice(2);
  const config = await associationConfig(environment);
  await verifyPrivateStorage(config.privateStorage, fileURLToPath(new URL('../../../', import.meta.url)));
  const store = activationStore(config.privateStorage);
  if (command === 'verify-package') {
    const [, file, manifest] = process.argv.slice(2);
    if (!file || !manifest) throw new Error('USAGE');
    console.info(JSON.stringify(await verifyPackage(file, await readFile(manifest, 'utf8'), config.mode, editorKeys(config))));
    process.exit(0);
  }
  pool = openDatabase(associationDatabase(environment));
  if (command === 'activate' && server) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    const licenceKey = Buffer.concat(chunks).toString('utf8').trim();
    console.info(JSON.stringify(await activate(pool, config, store, { server, licenceKey })));
  } else if (command === 'renew') console.info(JSON.stringify(await renew(pool, config, store)));
  else if (command === 'renew-due') {
    const status = await autoRenew(pool, config, store);
    console.info('Licence : ' + status);
    if (status === 'unreachable') process.exitCode = 1;
  } else if (command === 'release') console.info(JSON.stringify(await release(pool, config, store)));
  else throw new Error('USAGE');
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('Licence : ' + message);
  process.exitCode = 1;
} finally {
  await pool?.end();
}
