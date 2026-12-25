import { migrate, openDatabase } from '../../../packages/shared/src/database.ts';
import { associationDatabase } from './config.ts';

try {
  const pool = openDatabase(associationDatabase());
  try {
    await migrate(pool, 'nassij', new URL('../migrations/', import.meta.url));
    console.info('Migrations NASSIJ appliquées.');
  } finally {
    await pool.end();
  }
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('Migration NASSIJ : ' + message);
  process.exitCode = 1;
}
