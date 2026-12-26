// Support requests of customer accounts. Text only: no file, and no data about the members of an association.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../packages/shared/src/database.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';

const message = z.string().trim().min(3).max(4000);
const opening = z.object({ subject: z.string().trim().min(3).max(150), body: message });
const openLimit = 5;

const add = (db: PoolConnection, request: string, author: string, body: string) =>
  db.execute('INSERT INTO support_message (request_id,author,body) VALUES (?,?,?)', [request, author, body]);

export async function openSupport(pool: Pool, customer: string, input: unknown) {
  const parsed = opening.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
  const id = randomUUID();
  await transaction(pool, async (db) => {
    await db.execute('SELECT id FROM customer WHERE id=? FOR UPDATE', [customer]);
    const [open] = await db.execute<RowDataPacket[]>(
      "SELECT id FROM support_request WHERE customer_id=? AND state='open'", [customer]);
    if (open.length >= openLimit) throw new RequestError(409, 'SUPPORT_LIMIT');
    await db.execute('INSERT INTO support_request (id,customer_id,subject) VALUES (?,?,?)', [id, customer, parsed.data.subject]);
    await add(db, id, 'customer', parsed.data.body);
  });
  return { id };
}

// The customer writes only in an open request of their own; the publisher in any open one.
async function append(pool: Pool, id: string, author: string, body: unknown, customer?: string) {
  const parsed = message.safeParse(body);
  if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
  await transaction(pool, async (db) => {
    const [rows] = await db.execute<(RowDataPacket & { customer_id: string; state: string })[]>(
      'SELECT customer_id,state FROM support_request WHERE id=? FOR UPDATE', [id]);
    if (!rows[0] || customer && rows[0].customer_id !== customer) throw new RequestError(404, 'NOT_FOUND');
    if (rows[0].state !== 'open') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    await add(db, id, author, parsed.data);
  });
  return { id };
}

export const replySupport = (pool: Pool, customer: string, id: string, body: unknown) =>
  append(pool, id, 'customer', body, customer);
export const answerSupport = (pool: Pool, input: { requestId: string; body: string; operator: string }) =>
  append(pool, input.requestId, 'publisher:' + input.operator, input.body);

export async function closeSupport(pool: Pool, id: string) {
  await pool.execute("UPDATE support_request SET state='closed' WHERE id=?", [id]);
  return { id };
}

type Line = RowDataPacket & { id: string; subject: string; state: string; author: string; body: string; created_at: string };

export async function supportThreads(pool: Pool, customer?: string) {
  const [rows] = await pool.execute<Line[]>(
    `SELECT r.id,r.subject,r.state,m.author,m.body,m.created_at FROM support_request r
     JOIN support_message m ON m.request_id=r.id WHERE ${customer ? 'r.customer_id=?' : "r.state='open'"}
     ORDER BY r.created_at DESC,r.id,m.id`, customer ? [customer] : []);
  return [...new Set(rows.map((row) => row.id))].map((id) => {
    const messages = rows.filter((row) => row.id === id);
    return { id, subject: messages[0]!.subject, state: messages[0]!.state,
      messages: messages.map(({ author, body, created_at }) => ({ author, body, created_at })) };
  });
}
