// node apps/nassij/src/communication/operate.js — sends the waiting e-mail notices once, for a cron line.
import { openDatabase } from '../../../../packages/shared/src/database.ts';
import { associationConfig, associationDatabase } from '../config.ts';
import { scheduledEnvironment } from '../installation-config.ts';
import { dispatchNotices } from './dispatch.ts';

try {
  const environment = await scheduledEnvironment();
  const config = await associationConfig(environment);
  if (!config.mail) throw new Error('MAIL_NOT_CONFIGURED');
  const pool = openDatabase(associationDatabase(environment));
  try {
    console.info('Avis remis à la commande de courriel : ' + await dispatchNotices(pool, config));
  } finally {
    await pool.end();
  }
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('Courriels NASSIJ : ' + message);
  process.exitCode = 1;
}
