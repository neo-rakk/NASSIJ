// node apps/nassij/src/communication/operate.js — runs the planned reminder rules, then sends the waiting e-mail notices
// once, for a cron line.
import { openDatabase } from '../../../../packages/shared/src/database.ts';
import { associationConfig, associationDatabase } from '../config.ts';
import { runReminderRules } from '../finance/campaign.ts';
import { scheduledRuntime } from '../scheduled-runtime.ts';
import { runBatches } from '../activities/commands.ts';
import { runCampaigns } from './commands.ts';
import { dispatchNotices } from './dispatch.ts';

let unregister: (() => Promise<void>) | undefined;
try {
  const runtime = await scheduledRuntime();
  const environment = runtime.environment;
  unregister = runtime.unregister;
  const config = await associationConfig(environment);
  const pool = openDatabase(associationDatabase(environment));
  try {
    await runCampaigns(pool, config);
    await runBatches(pool, config);
    const planned = await runReminderRules(pool, config);
    if (planned.rules) console.info('Relances planifiées : ' + planned.sent + ', règles non exécutées : ' + planned.refused);
    // Without a mail command, an installation may still plan reminders shown in the inbox.
    if (!config.mail) {
      if (!planned.rules) throw new Error('MAIL_NOT_CONFIGURED');
    } else console.info('Avis remis à la commande de courriel : ' + await dispatchNotices(pool, config));
  } finally {
    await pool.end();
  }
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('Courriels NASSIJ : ' + message);
  process.exitCode = 1;
} finally {
  await unregister?.();
}
