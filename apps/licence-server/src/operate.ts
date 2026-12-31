// Publisher operations, run on the server itself: payments, releases, revocation, packages and support.
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { resetFactorByOperator } from './account.ts';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { continuityExport, forceRelease, releaseTitle, revokeTitle } from './activation.ts';
import { licenceConfig, licenceDatabase } from './config.ts';
import { archiveDistribution, publishDistribution, updatePublication, withdrawDistribution } from './distribution.ts';
import { answerSupport, closeSupport, supportThreads } from './support.ts';
import { createOperator, disableOperator } from './operator.ts';
import { approveReview, confirmPayment, refuseReview } from './register.ts';
import { allowReissue, flagCustomer, reinstateTitle, resumeTitle, suspendTitle, unflagCustomer } from './standing.ts';

const text = z.string().trim().min(3).max(120);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('payment.confirm'), orderId: z.uuid(), reference: text, operator: text }),
  ...(['order.review-approve', 'order.review-refuse'] as const).map((action) =>
    z.strictObject({ action: z.literal(action), orderId: z.uuid(), reason: text, operator: text })),
  ...(['customer.review-flag', 'customer.review-unflag'] as const).map((action) =>
    z.strictObject({ action: z.literal(action), customerId: z.uuid(), reason: text, operator: text })),
  z.strictObject({ action: z.literal('title.release'), titleId: z.uuid(), reason: text, operator: text }),
  z.strictObject({ action: z.literal('title.force-release'), titleId: z.uuid(), reason: z.string().trim().min(10).max(300),
    evidence: text, operator: text }),
  z.strictObject({ action: z.literal('title.revoke'), titleId: z.uuid(), reason: text, operator: text }),
  ...(['title.suspend', 'title.resume', 'title.reinstate', 'title.allow-reissue'] as const).map((action) =>
    z.strictObject({ action: z.literal(action), titleId: z.uuid(), reason: text, operator: text })),
  z.strictObject({ action: z.literal('distribution.publish'), file: z.string().min(1), version: text,
    offered: z.boolean(), operator: text, update: updatePublication.optional() }),
  z.strictObject({ action: z.literal('distribution.withdraw'), id: z.uuid(), reason: text, operator: text,
    security: z.boolean(), replacedBy: text.optional() }),
  z.strictObject({ action: z.literal('distribution.archive'), id: z.uuid(), operator: text }),
  z.strictObject({ action: z.literal('operator.create'), email: z.email().max(120), password: z.string().min(15).max(128) }),
  z.strictObject({ action: z.literal('operator.disable'), email: z.email().max(120) }),
  z.strictObject({ action: z.literal('customer.factor-reset'), email: z.email().max(254),
    reason: z.string().trim().min(10).max(300), operator: text }),
  z.strictObject({ action: z.literal('support.list') }),
  z.strictObject({ action: z.literal('continuity.export') }),
  z.strictObject({ action: z.literal('support.answer'), requestId: z.uuid(), body: z.string().trim().min(3).max(4000),
    operator: text }),
  z.strictObject({ action: z.literal('support.close'), requestId: z.uuid() }),
]);

async function publish(db: Pool, command: Extract<z.infer<typeof commands>, { action: 'distribution.publish' }>) {
  const config = await licenceConfig();
  if (config.mode !== 'recette' || !config.distributionDirectory) throw new RequestError(409, 'DISTRIBUTION_UNAVAILABLE');
  return publishDistribution(db, config, config.distributionDirectory, command);
}

async function operator(db: Pool, command: { email: string; password: string }) {
  const config = await licenceConfig();
  if (config.mode !== 'recette' || !config.operatorKey) throw new RequestError(409, 'OPERATOR_KEY_REQUIRED');
  return createOperator(db, config.operatorKey, command);
}

async function run(db: Pool, command: z.infer<typeof commands>) {
  switch (command.action) {
    case 'payment.confirm': return confirmPayment(db, command);
    case 'order.review-approve': return approveReview(db, command);
    case 'order.review-refuse': return refuseReview(db, command);
    case 'customer.review-flag': return flagCustomer(db, command);
    case 'customer.review-unflag': return unflagCustomer(db, command);
    case 'title.release': return releaseTitle(db, command.titleId, { operator: command.operator }, command.reason);
    case 'title.force-release': return forceRelease(db, command);
    case 'title.revoke': return revokeTitle(db, command);
    case 'title.suspend': return suspendTitle(db, command);
    case 'title.resume': return resumeTitle(db, command);
    case 'title.reinstate': return reinstateTitle(db, command);
    case 'title.allow-reissue': return allowReissue(db, command);
    case 'distribution.publish': return publish(db, command);
    case 'distribution.withdraw': return withdrawDistribution(db, command);
    case 'distribution.archive': return archiveDistribution(db, command);
    case 'operator.create': return operator(db, command);
    case 'operator.disable': return disableOperator(db, command.email);
    case 'customer.factor-reset': return resetFactorByOperator(db, command);
    case 'support.list': return supportThreads(db);
    case 'continuity.export': return continuityExport(db);
    case 'support.answer': return answerSupport(db, command);
    case 'support.close': return closeSupport(db, command.requestId);
  }
}

let pool: ReturnType<typeof openDatabase> | undefined;
try {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const command = commands.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  pool = openDatabase(licenceDatabase());
  console.info(JSON.stringify(await run(pool, command)));
} catch (error) {
  console.error(error instanceof RequestError ? error.code : 'OPERATION_REFUSED');
  process.exitCode = 1;
} finally {
  await pool?.end();
}
