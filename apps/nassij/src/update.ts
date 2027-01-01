// node apps/nassij/src/update.js prepare <cpanel|vps> <checkpoint directory> <target database JSON>
// node apps/nassij/src/update.js queue <cpanel|vps> <target database JSON>
import { basename, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { platform } from '../../../packages/contracts/src/distribution-update-v1.ts';
import { databaseConfig } from '../../../packages/shared/src/database.ts';
import { verifyPrivateStorage } from '../../../packages/shared/src/runtime.ts';
import { associationConfig, associationDatabase } from './config.ts';
import { guidedConfiguration, readPrivate, scheduledEnvironment } from './installation-config.ts';
import { prepareUpdateCandidate } from './update-candidate.ts';
import { queueUpdate } from './update-switch.ts';

try {
  const [action, format, checkpoint, targetFile, ...extra] = process.argv.slice(2);
  const cliPath = action === 'queue' ? checkpoint : targetFile;
  const valid = action === 'queue' ? targetFile === undefined : action === 'prepare' && Boolean(checkpoint && isAbsolute(checkpoint));
  if (!valid || !cliPath || !isAbsolute(cliPath) || extra.length) {
    throw new Error('USAGE');
  }
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  await verifyPrivateStorage(dirname(cliPath), root);
  const credentials = await readPrivate(dirname(cliPath), basename(cliPath));
  if (!credentials) throw new Error('UPDATE_TARGET_CONFIG_REQUIRED');
  const env = await scheduledEnvironment();
  const input = { platform: platform.parse(format), target: databaseConfig.strict().parse(JSON.parse(credentials)),
    passphrase: env.NASSIJ_BACKUP_PASSPHRASE ?? '',
    migrations: new URL('../migrations/', import.meta.url),
  };
  let result;
  if (action === 'queue') {
    const guided = await guidedConfiguration(process.env, root);
    if (!guided?.configured) throw new Error('INSTALLATION_REQUIRED');
    result = await queueUpdate(guided.home, input);
  } else {
    const config = await associationConfig(env);
    await verifyPrivateStorage(config.privateStorage, root);
    result = await prepareUpdateCandidate(config, { ...input, checkpoint: checkpoint!, sourceDatabase: associationDatabase(env).database });
  }
  console.info(JSON.stringify(result));
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_UPDATE_PATHS_AND_DATABASE';
  console.error('Mise à jour NASSIJ : ' + message);
  process.exitCode = 1;
}
