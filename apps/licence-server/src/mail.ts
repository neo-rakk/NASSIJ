// Notices to customers. They are queued with the act that causes them and handed to the server's own mail command,
// so no paid service is required. Without that command they stay queued.
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { deliver } from '../../../packages/shared/src/mail.ts';
import type { Mail } from '../../../packages/shared/src/mail.ts';

export type { Mail };
type Text = readonly [string, string];

const notices = {
  verify: [['Confirmez votre adresse', 'أكدوا بريدكم'],
    ['Ouvrez ce lien puis confirmez. Il est valable 24 heures.', 'افتحوا هذا الرابط ثم أكدوا. صالح 24 ساعة.']],
  reset: [['Réinitialisation du mot de passe', 'إعادة تعيين كلمة المرور'],
    ['Ce lien, valable 30 minutes, sert une fois. Ignorez ce message si vous n’avez rien demandé.',
      'هذا الرابط صالح 30 دقيقة ويستعمل مرة واحدة. تجاهلوا الرسالة إن لم تطلبوها.']],
  'password-changed': [['Votre mot de passe a été modifié', 'تم تغيير كلمة المرور'],
    ['Si ce n’est pas vous, demandez une réinitialisation et écrivez à l’assistance.',
      'إن لم تكونوا أنتم، اطلبوا إعادة التعيين وراسلوا المساعدة.']],
  'factor-enabled': [['La double authentification a été activée', 'تم تفعيل المصادقة الثنائية'],
    ['Conservez vos codes de secours hors ligne.', 'احتفظوا برموز الطوارئ دون اتصال.']],
  'factor-removed': [['La double authentification a été retirée', 'تمت إزالة المصادقة الثنائية'],
    ['Si ce n’est pas vous, changez le mot de passe et écrivez à l’assistance.',
      'إن لم تكونوا أنتم، غيروا كلمة المرور وراسلوا المساعدة.']],
  'recovery-used': [['Un code de secours a été utilisé', 'تم استعمال رمز طوارئ'],
    ['Si ce n’est pas vous, changez le mot de passe et écrivez à l’assistance.',
      'إن لم تكونوا أنتم، غيروا كلمة المرور وراسلوا المساعدة.']],
  'title-issued': [['Votre licence est délivrée', 'تم إصدار رخصتكم'],
    ['Retrouvez-la dans votre compte.', 'تجدونها في حسابكم.']],
  released: [['Un domaine a été libéré', 'تم تحرير نطاق'],
    ['L’installation concernée cesse de modifier à sa prochaine connexion, au plus tard à la fin de son bail.',
      'يتوقف التثبيت المعني عن التعديل عند اتصاله القادم، وعلى الأكثر عند انتهاء عقده.']],
  revoked: [['Votre licence est révoquée', 'تم إلغاء رخصتكم'],
    ['Les données restent chez vous, consultables et exportables. Écrivez à l’assistance.',
      'تبقى البيانات لديكم قابلة للاطلاع والتصدير. راسلوا المساعدة.']],
  suspended: [['Votre licence est suspendue', 'تم تعليق رخصتكم'],
    ['Aucune clé, renouvellement ni téléchargement jusqu’à la levée. Les données restent chez vous. Écrivez à l’assistance.',
      'لا مفتاح ولا تجديد ولا تنزيل إلى أن يرفع التعليق. تبقى البيانات لديكم. راسلوا المساعدة.']],
  resumed: [['Votre licence est rétablie', 'أعيد العمل برخصتكم'],
    ['Si votre installation avait cessé de modifier, activez-la de nouveau.',
      'إن كان تثبيتكم قد توقف عن التعديل فأعيدوا تفعيله.']],
  'reissue-allowed': [['Une nouvelle licence peut être demandée', 'يمكن طلب رخصة جديدة'],
    ['L’éditeur a levé le blocage lié à la révocation.', 'رفع الناشر المنع المرتبط بالإلغاء.']],
  'review-requested': [['Votre demande de licence gratuite est examinée', 'طلب الرخصة المجانية قيد الدراسة'],
    ['L’éditeur doit vérifier des pièces avant de répondre. Préparez votre récépissé et ouvrez une demande d’assistance.',
      'على الناشر التحقق من الوثائق قبل الرد. حضروا وصل التسجيل وافتحوا طلب مساعدة.']],
  'review-refused': [['Votre demande de licence gratuite est refusée', 'رفض طلب الرخصة المجانية'],
    ['Aucune donnée n’est supprimée. Écrivez à l’assistance.', 'لا تحذف أي معطيات. راسلوا المساعدة.']],
  renewal: [['Votre licence arrive à échéance', 'رخصتكم تقترب من الانتهاء'],
    ['Renouvelez-la depuis votre compte.', 'جددوها من حسابكم.']],
} satisfies Record<string, readonly [Text, Text]>;
export type NoticeKind = keyof typeof notices;

export async function notify(db: Pool | PoolConnection, customer: string, kind: NoticeKind,
  options: { link?: string; dedupe?: string } = {}) {
  const [subject, body] = notices[kind];
  const text = [body[0], body[1], options.link].filter(Boolean).join('\n\n') + '\n';
  await db.execute('INSERT IGNORE INTO notification (customer_id,kind,subject,body,dedupe) VALUES (?,?,?,?,?)',
    [customer, kind, 'NASSIJ : ' + subject.join(' / '), text, options.dedupe ?? null]);
}

// One reminder per title and end date, sixty days ahead.
export async function queueReminders(pool: Pool) {
  const [rows] = await pool.query<(RowDataPacket & { id: string; customer_id: string; until: string })[]>(
    `SELECT id,customer_id,DATE_FORMAT(valid_until,'%Y-%m-%d') AS until FROM title WHERE revoked_at IS NULL AND suspended_at IS NULL
     AND valid_until>UTC_TIMESTAMP(3) AND valid_until<=UTC_TIMESTAMP(3)+INTERVAL 60 DAY LIMIT 1000`);
  for (const title of rows) {
    await notify(pool, title.customer_id, 'renewal', { dedupe: 'renewal:' + title.id + ':' + title.until });
  }
}

type Due = RowDataPacket & { id: number; subject: string; body: string; email: string };

export async function dispatchMail(pool: Pool, mail: Mail) {
  const [rows] = await pool.query<Due[]>(
    `SELECT n.id,n.subject,n.body,c.email FROM notification n JOIN customer c ON c.id=n.customer_id
     WHERE n.sent_at IS NULL AND n.attempts<5 AND (n.claimed_at IS NULL OR n.claimed_at<UTC_TIMESTAMP(3)-INTERVAL 5 MINUTE)
     ORDER BY n.id LIMIT 20`);
  for (const due of rows) {
    // Claimed first, so two dispatchers never send the same message.
    const [claimed] = await pool.execute<ResultSetHeader>(
      `UPDATE notification SET claimed_at=UTC_TIMESTAMP(3) WHERE id=? AND sent_at IS NULL
       AND (claimed_at IS NULL OR claimed_at<UTC_TIMESTAMP(3)-INTERVAL 5 MINUTE)`, [due.id]);
    if (!claimed.affectedRows) continue;
    if (await deliver(mail, due.email, due.subject, due.body)) {
      // A sent message keeps no copy of its link.
      await pool.execute('UPDATE notification SET sent_at=UTC_TIMESTAMP(3),body=NULL WHERE id=?', [due.id]);
    } else {
      await pool.execute('UPDATE notification SET attempts=attempts+1,claimed_at=NULL WHERE id=?', [due.id]);
    }
  }
}
