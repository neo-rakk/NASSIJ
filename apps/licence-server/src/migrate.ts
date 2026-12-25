import { migrate, openDatabase } from '../../../packages/shared/src/database.ts';
import { licenceDatabase } from './config.ts';

try {
  const pool = openDatabase(licenceDatabase());
  try {
    await migrate(pool, 'licence', new URL('../migrations/', import.meta.url));
    console.info('Migrations licences appliquées.');
  } finally {
    await pool.end();
  }
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('Migration licences : ' + message);
  process.exitCode = 1;
}
