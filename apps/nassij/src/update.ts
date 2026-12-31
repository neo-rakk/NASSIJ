// node apps/nassij/src/update.js prepare <cpanel|vps> <checkpoint directory> <target database JSON>
import { basename, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { platform } from '../../../packages/contracts/src/distribution-update-v1.ts';
import { databaseConfig } from '../../../packages/shared/src/database.ts';
import { verifyPrivateStorage } from '../../../packages/shared/src/runtime.ts';
import { associationConfig, associationDatabase } from './config.ts';
import { readPrivate, scheduledEnvironment } from './installation-config.ts';
import { prepareUpdateCandidate } from './update-candidate.ts';

try {
  const [action, format, checkpoint, targetFile, ...extra] = process.argv.slice(2);
  if (action !== 'prepare' || !checkpoint || !isAbsolute(checkpoint) || !targetFile || !isAbsolute(targetFile) || extra.length) {
    throw new Error('USAGE');
  }
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  await verifyPrivateStorage(dirname(targetFile), root);
  const credentials = await readPrivate(dirname(targetFile), basename(targetFile));
  if (!credentials) throw new Error('UPDATE_TARGET_CONFIG_REQUIRED');
  const env = await scheduledEnvironment();
  const config = await associationConfig(env);
  await verifyPrivateStorage(config.privateStorage, root);
  const result = await prepareUpdateCandidate(config, {
    platform: platform.parse(format), checkpoint,
    target: databaseConfig.strict().parse(JSON.parse(credentials)),
    sourceDatabase: associationDatabase(env).database,
    passphrase: env.NASSIJ_BACKUP_PASSPHRASE ?? '',
    migrations: new URL('../migrations/', import.meta.url),
  });
  console.info(JSON.stringify(result));
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_UPDATE_PATHS_AND_DATABASE';
  console.error('Mise à jour NASSIJ : ' + message);
  process.exitCode = 1;
}
