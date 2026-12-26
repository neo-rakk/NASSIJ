// The durable queue of e-mail notices. It needs no permanent worker: the running server empties it, and a cron
// line may do the same. The e-mail announces the message; its text is read after signing in.
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { deliver } from '../../../../packages/shared/src/mail.ts';
import type { AssociationConfig } from '../config.ts';

const attempts = 5;
type Due = RowDataPacket & { message_id: string; account_id: string; email: string; legal_name: string; subject_fr: string; subject_ar: string | null };

export async function dispatchNotices(pool: Pool, config: AssociationConfig) {
  if (!config.mail) return 0;
  const [rows] = await pool.query<Due[]>(
    `SELECT d.message_id,d.account_id,a.email,i.legal_name,m.subject_fr,m.subject_ar FROM communication_delivery d
     JOIN communication_message m ON m.id=d.message_id JOIN account a ON a.id=d.account_id AND a.enabled=1
     JOIN administrative_identity i ON i.organisation_id=m.organisation_id
     WHERE d.mail_state='queued' AND (d.claimed_at IS NULL OR d.claimed_at<UTC_TIMESTAMP(3)-INTERVAL 5 MINUTE)
     ORDER BY m.created_at,d.account_id LIMIT 30`);
  let sent = 0;
  for (const due of rows) {
    // Claimed first, so the server and a cron run never send the same notice twice.
    const [claimed] = await pool.execute<ResultSetHeader>(
      `UPDATE communication_delivery SET claimed_at=UTC_TIMESTAMP(3) WHERE message_id=? AND account_id=?
       AND mail_state='queued' AND (claimed_at IS NULL OR claimed_at<UTC_TIMESTAMP(3)-INTERVAL 5 MINUTE)`,
      [due.message_id, due.account_id]);
    if (!claimed.affectedRows) continue;
    const link = config.origin + '/notifications';
    const body = [
      'Vous avez un nouveau message. Connectez-vous pour le lire.', link + '?lang=fr',
      'لديكم رسالة جديدة. سجلوا الدخول لقراءتها.', link + '?lang=ar',
    ].join('\n\n') + '\n';
    const subject = due.legal_name + ' : ' + [due.subject_fr, due.subject_ar].filter(Boolean).join(' / ');
    if (await deliver(config.mail, due.email, subject, body)) {
      await pool.execute(`UPDATE communication_delivery SET mail_state='sent',sent_at=UTC_TIMESTAMP(3)
        WHERE message_id=? AND account_id=?`, [due.message_id, due.account_id]);
      sent += 1;
    } else {
      await pool.execute(`UPDATE communication_delivery SET attempts=attempts+1,claimed_at=NULL,
        mail_state=IF(attempts>=?,'failed','queued') WHERE message_id=? AND account_id=?`,
      [attempts, due.message_id, due.account_id]);
    }
  }
  return sent;
}
