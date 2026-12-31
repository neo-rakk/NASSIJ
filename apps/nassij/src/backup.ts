// node apps/nassij/src/backup.js save <file> | restore <file> | checkpoint |
// verify-checkpoint <folder> | unpack-checkpoint <folder> <new folder>
import { dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { backup, restore } from '../../../packages/shared/src/backup.ts';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { verifyPrivateStorage } from '../../../packages/shared/src/runtime.ts';
import { associationDatabase } from './config.ts';
import { scheduledEnvironment } from './installation-config.ts';
import { runningVersion } from './update-availability.ts';
import { saveCheckpoint, unpackCheckpoint, verifyCheckpoint } from './update-checkpoint.ts';

try {
  const [command, file, destination, ...extra] = process.argv.slice(2);
  const migrations = new URL('../migrations/', import.meta.url);
  const appRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const passphrase = process.env.NASSIJ_BACKUP_PASSPHRASE ?? '';
  if (extra.length) throw new Error('USAGE');
  if (command === 'verify-checkpoint' && file && isAbsolute(file) && !destination) {
    console.info(JSON.stringify(await verifyCheckpoint(file, passphrase)));
  } else if (command === 'unpack-checkpoint' && file && isAbsolute(file) && destination && isAbsolute(destination)) {
    await verifyPrivateStorage(dirname(destination), appRoot);
    await unpackCheckpoint(file, passphrase, destination);
    console.info('Configuration et fichiers privés restaurés dans le dossier dédié.');
  } else if ((command === 'checkpoint' && file === undefined) || ((command === 'save' || command === 'restore') && file && !destination)) {
    const environment = await scheduledEnvironment();
    const pool = openDatabase(associationDatabase(environment));
    try {
      if (command === 'checkpoint') {
        const privateStorage = z.string().min(1).parse(environment.NASSIJ_PRIVATE_STORAGE);
        await verifyPrivateStorage(privateStorage, appRoot);
        const version = await runningVersion();
        if (!version) throw new Error('INSTALLATION_VERSION_UNKNOWN');
        const checkpoint = await saveCheckpoint(pool, { privateStorage, version, migrations, passphrase, environment,
          installationId: z.uuid().parse(environment.NASSIJ_INSTALLATION_ID) });
        console.info(JSON.stringify(checkpoint));
      } else {
        const settings = { realm: 'nassij' as const, migrations, file: file!, passphrase };
        const { rows } = command === 'save' ? await backup(pool, settings)
          : await restore(pool, { ...settings, occupied: ['installation'] });
        console.info((command === 'save' ? 'Sauvegarde écrite' : 'Restauration terminée') + ' : ' + rows + ' lignes.');
      }
    } finally {
      await pool.end();
    }
  } else {
    throw new Error('USAGE');
  }
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('Sauvegarde NASSIJ : ' + message);
  process.exitCode = 1;
}
