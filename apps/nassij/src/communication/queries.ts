import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { individualActor } from '../identity/access.ts';
import { sender } from './commands.ts';

export type Received = RowDataPacket & {
  id: string; subject_fr: string; subject_ar: string | null; body_fr: string; body_ar: string | null;
  created_at: string; read_at: string | null;
};
// Only one's own deliveries: the account of the session is the whole filter.
export async function inbox(pool: Pool, session: string | undefined) {
  const actor = await individualActor(pool, session);
  const [rows] = await pool.execute<Received[]>(
    `SELECT m.id,m.subject_fr,m.subject_ar,m.body_fr,m.body_ar,m.created_at,d.read_at FROM communication_delivery d
     JOIN communication_message m ON m.id=d.message_id WHERE d.account_id=? ORDER BY m.created_at DESC,m.id LIMIT 100`,
    [actor.accountId]);
  return rows;
}

export async function markRead(pool: Pool, session: string | undefined, message: string) {
  const actor = await individualActor(pool, session);
  await pool.execute<ResultSetHeader>(
    'UPDATE communication_delivery SET read_at=UTC_TIMESTAMP(3) WHERE account_id=? AND message_id=? AND read_at IS NULL',
    [actor.accountId, message]);
}

export async function senderRegister(pool: Pool, session: string | undefined) {
  await sender(pool, session);
  const [sent] = await pool.query<(RowDataPacket & {
    id: string; subject_fr: string; created_at: string; unreached: number; total: number; seen: string; mailed: string; failed: string; uncertain: string;
  })[]>(
    `SELECT m.id,m.subject_fr,m.created_at,m.unreached,COUNT(d.account_id) AS total,COALESCE(SUM(d.read_at IS NOT NULL),0) AS seen,
       COALESCE(SUM(d.mail_state='sent'),0) AS mailed,COALESCE(SUM(d.mail_state='failed'),0) AS failed,
       COALESCE(SUM(d.mail_state='uncertain'),0) AS uncertain
     FROM communication_message m LEFT JOIN communication_delivery d ON d.message_id=m.id
     WHERE m.audience<>'business' GROUP BY m.id ORDER BY m.created_at DESC LIMIT 50`);
  const [contacts] = await pool.query<(RowDataPacket & {
    id: string; name: string; email: string; subject: string; body: string; created_at: string; handled_at: string | null;
  })[]>('SELECT * FROM contact_request ORDER BY handled_at IS NOT NULL,created_at DESC LIMIT 200');
  const [sections] = await pool.query<(RowDataPacket & { id: string; label: string })[]>(
    'SELECT id,label FROM activity_section WHERE archived_at IS NULL ORDER BY label');
  const [groups] = await pool.query<(RowDataPacket & { id: string; label: string })[]>(
    `SELECT g.id,CONCAT(s.label,' · ',g.label,' · ',g.season) AS label FROM activity_group g
     JOIN activity_section s ON s.id=g.section_id WHERE g.archived_at IS NULL ORDER BY label LIMIT 500`);
  const [campaigns] = await pool.query<(RowDataPacket & {
    id: string; subject_fr: string; send_at: string; failure: string | null;
  })[]>(`SELECT id,subject_fr,send_at,failure FROM communication_campaign
    WHERE message_id IS NULL AND cancelled_at IS NULL ORDER BY send_at LIMIT 50`);
  return { sent, contacts, sections, groups, campaigns };
}
export type SenderRegister = Awaited<ReturnType<typeof senderRegister>>;
