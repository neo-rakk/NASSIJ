// Publisher operations, run on the server itself: payment reconciliation, release and revocation, all journalled.
import { z } from 'zod';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { forceRelease, releaseTitle, revokeTitle } from './activation.ts';
import { licenceDatabase } from './config.ts';
import { confirmPayment } from './register.ts';

const text = z.string().trim().min(3).max(120);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('payment.confirm'), orderId: z.uuid(), reference: text, operator: text }),
  z.strictObject({ action: z.literal('title.release'), titleId: z.uuid(), reason: text, operator: text }),
  z.strictObject({ action: z.literal('title.force-release'), titleId: z.uuid(), reason: z.string().trim().min(10).max(300),
    evidence: text, operator: text }),
  z.strictObject({ action: z.literal('title.revoke'), titleId: z.uuid(), reason: text, operator: text }),
]);

let pool: ReturnType<typeof openDatabase> | undefined;
try {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const command = commands.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  pool = openDatabase(licenceDatabase());
  const result = command.action === 'payment.confirm' ? await confirmPayment(pool, command)
    : command.action === 'title.release' ? await releaseTitle(pool, command.titleId, { operator: command.operator }, command.reason)
      : command.action === 'title.force-release' ? await forceRelease(pool, command)
        : await revokeTitle(pool, command);
  console.info(JSON.stringify(result));
} catch (error) {
  console.error(error instanceof RequestError ? error.code : 'OPERATION_REFUSED');
  process.exitCode = 1;
} finally {
  await pool?.end();
}
