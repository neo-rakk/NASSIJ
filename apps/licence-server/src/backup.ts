// node apps/licence-server/src/backup.js save <file> | restore <file> — passphrase in LICENCE_BACKUP_PASSPHRASE.
import { backup, restore } from '../../../packages/shared/src/backup.ts';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { licenceDatabase } from './config.ts';

try {
  const [command, file] = process.argv.slice(2);
  if (command !== 'save' && command !== 'restore' || !file) throw new Error('USAGE');
  const settings = { realm: 'licence' as const, migrations: new URL('../migrations/', import.meta.url), file,
    passphrase: process.env.LICENCE_BACKUP_PASSPHRASE ?? '' };
  const pool = openDatabase(licenceDatabase());
  try {
    const { rows } = command === 'save' ? await backup(pool, settings)
      : await restore(pool, { ...settings, occupied: ['customer', 'operator'] });
    console.info((command === 'save' ? 'Sauvegarde écrite' : 'Restauration terminée') + ' : ' + rows + ' lignes.');
  } finally {
    await pool.end();
  }
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('Sauvegarde licences : ' + message);
  process.exitCode = 1;
}
