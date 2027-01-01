// The durable queue of e-mail notices. It needs no permanent worker: the running server empties it, and a cron
// line may do the same. The e-mail announces the message; its text is read after signing in.
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { deliverWithStatus } from '../../../../packages/shared/src/mail.ts';
import type { AssociationConfig } from '../config.ts';
import { deliverSmtp } from './smtp.ts';

const attempts = 5;
type Delivery = RowDataPacket & { message_id: string; account_id: string };
type Due = Delivery & { email: string; legal_name: string };

export async function dispatchNotices(pool: Pool, config: AssociationConfig) {
  // The claim is durable before the external operation. A process interruption leaves the outcome unknown.
  // Do not re-submit such a notice: the mail command has no provider idempotency key or delivery receipt.
  const [expired] = await pool.query<Delivery[]>(`SELECT message_id,account_id FROM communication_delivery
    WHERE mail_state='queued' AND claimed_at<UTC_TIMESTAMP(3)-INTERVAL 5 MINUTE
    ORDER BY claimed_at,message_id,account_id LIMIT 100`);
  for (const row of expired) {
    await pool.execute(`UPDATE communication_delivery SET mail_state='uncertain' WHERE message_id=? AND account_id=?
      AND mail_state='queued' AND claimed_at<UTC_TIMESTAMP(3)-INTERVAL 5 MINUTE`, [row.message_id, row.account_id]);
  }
  const mail = config.mail;
  if (!mail) return 0;
  const [rows] = await pool.query<Due[]>(
    `SELECT d.message_id,d.account_id,a.email,i.legal_name FROM communication_delivery d
     JOIN communication_message m ON m.id=d.message_id JOIN account a ON a.id=d.account_id AND a.enabled=1
     JOIN administrative_identity i ON i.organisation_id=m.organisation_id
     WHERE d.mail_state='queued' AND d.claimed_at IS NULL
     ORDER BY m.created_at,d.account_id LIMIT 30`);
  let sent = 0;
  for (const due of rows) {
    // Atomic claim excludes concurrent dispatchers and is not retried after an ambiguous interruption.
    const [claimed] = await pool.execute<ResultSetHeader>(
      `UPDATE communication_delivery SET claimed_at=UTC_TIMESTAMP(3) WHERE message_id=? AND account_id=?
       AND mail_state='queued' AND claimed_at IS NULL`,
      [due.message_id, due.account_id]);
    if (!claimed.affectedRows) continue;
    const link = config.origin + '/notifications';
    const body = [
      'Vous avez un nouveau message. Connectez-vous pour le lire.', link + '?lang=fr',
      'لديكم رسالة جديدة. سجلوا الدخول لقراءتها.', link + '?lang=ar',
    ].join('\n\n') + '\n';
    // Neither the freely typed editorial subject nor the business subject leaves the private instance.
    const subject = due.legal_name + ' : Nouveau message / رسالة جديدة';
    const outcome = 'transport' in mail
      ? await deliverSmtp(mail, due.email, subject, body) : await deliverWithStatus(mail, due.email, subject, body);
    if (outcome === 'accepted') {
      const [result] = await pool.execute<ResultSetHeader>(`UPDATE communication_delivery SET mail_state='sent',sent_at=UTC_TIMESTAMP(3)
        WHERE message_id=? AND account_id=? AND mail_state='queued' AND claimed_at IS NOT NULL`, [due.message_id, due.account_id]);
      sent += result.affectedRows;
    } else if (outcome === 'uncertain') {
      await pool.execute(`UPDATE communication_delivery SET mail_state='uncertain'
        WHERE message_id=? AND account_id=? AND mail_state='queued' AND claimed_at IS NOT NULL`, [due.message_id, due.account_id]);
    } else {
      await pool.execute(`UPDATE communication_delivery SET attempts=attempts+1,claimed_at=NULL,
        mail_state=IF(attempts>=?,'failed','queued') WHERE message_id=? AND account_id=? AND mail_state='queued' AND claimed_at IS NOT NULL`,
      [attempts, due.message_id, due.account_id]);
    }
  }
  return sent;
}
