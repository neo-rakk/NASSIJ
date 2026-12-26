// node apps/nassij/src/backup.js save <file> | restore <file> — passphrase in NASSIJ_BACKUP_PASSPHRASE.
import { backup, restore } from '../../../packages/shared/src/backup.ts';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { associationDatabase } from './config.ts';

try {
  const [command, file] = process.argv.slice(2);
  if (command !== 'save' && command !== 'restore' || !file) throw new Error('USAGE');
  const settings = { realm: 'nassij' as const, migrations: new URL('../migrations/', import.meta.url), file,
    passphrase: process.env.NASSIJ_BACKUP_PASSPHRASE ?? '' };
  const pool = openDatabase(associationDatabase());
  try {
    const { rows } = command === 'save' ? await backup(pool, settings)
      : await restore(pool, { ...settings, occupied: ['installation'] });
    console.info((command === 'save' ? 'Sauvegarde écrite' : 'Restauration terminée') + ' : ' + rows + ' lignes.');
  } finally {
    await pool.end();
  }
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('Sauvegarde NASSIJ : ' + message);
  process.exitCode = 1;
}
