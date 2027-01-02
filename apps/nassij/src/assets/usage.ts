// ED-041: how the inventory is used and what is expected back or out. A reading only: it changes no stock.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { coversOrgan, individualActor, liveGrants } from '../identity/access.ts';
import { installedEdition, requireFeature, requireSecurityContext } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import { esc, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';

type Figures = RowDataPacket & {
  label: string; quantity: number; loans: number; lent: string; maintenance: number; degraded: string; late: number;
};
type Due = RowDataPacket & { day: string; kind: 'out' | 'back' | 'loan'; label: string; borrower: string; quantity: number };

export async function assetUsage(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    const context = await requireSecurityContext(db, config);
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    if (!['finance.record', 'finance.approve', 'finance.read'].some((right) => coversOrgan(grants, right as 'finance.read'))) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
    requireFeature((await installedEdition(db, config)).rights ?? {}, 'ED-041');
    const today = civilToday();
    const [figures] = await db.execute<Figures[]>(`SELECT a.label,a.quantity,
        (SELECT COUNT(*) FROM asset_use u WHERE u.asset_id=a.id AND u.kind='loan') AS loans,
        (SELECT COALESCE(SUM(u.quantity),0) FROM asset_use u WHERE u.asset_id=a.id AND u.kind='loan') AS lent,
        (SELECT COUNT(*) FROM asset_use u WHERE u.asset_id=a.id AND u.kind='maintenance') AS maintenance,
        (SELECT COALESCE(SUM(r.quantity),0) FROM asset_use_return r JOIN asset_use u ON u.id=r.use_id
          WHERE u.asset_id=a.id AND r.state IN ('damaged','unknown')) AS degraded,
        (SELECT COUNT(*) FROM asset_use u WHERE u.asset_id=a.id AND u.remaining>0 AND u.due_on<?) AS late
      FROM asset a WHERE a.organisation_id=? ORDER BY a.label,a.id LIMIT 1000`, [today, context.organisationId]);
    const [calendar] = await db.execute<Due[]>(`SELECT day,kind,label,borrower,quantity FROM (
        SELECT r.starts_on AS day,'out' AS kind,a.label,p.name AS borrower,r.remaining AS quantity,a.organisation_id
          FROM asset_reservation r JOIN asset a ON a.id=r.asset_id JOIN identity_person p ON p.id=r.borrower_person_id
          WHERE r.remaining>0
        UNION ALL SELECT r.due_on,'back',a.label,p.name,r.remaining,a.organisation_id
          FROM asset_reservation r JOIN asset a ON a.id=r.asset_id JOIN identity_person p ON p.id=r.borrower_person_id
          WHERE r.remaining>0
        UNION ALL SELECT u.due_on,'loan',a.label,p.name,u.remaining,a.organisation_id
          FROM asset_use u JOIN asset a ON a.id=u.asset_id JOIN identity_person p ON p.id=u.borrower_person_id
          WHERE u.remaining>0 AND u.due_on IS NOT NULL
      ) due WHERE organisation_id=? ORDER BY day,label LIMIT 500`, [context.organisationId]);
    return { today, figures, calendar };
  });
}

type Data = Awaited<ReturnType<typeof assetUsage>>;
const columns: Text[] = [['Bien', 'الملك'], ['Quantité', 'الكمية'], ['Prêts', 'الإعارات'], ['Unités prêtées', 'الوحدات المعارة'],
  ['Entretiens', 'أعمال الصيانة'], ['Unités rendues dégradées ou non constatées', 'وحدات أرجعت متضررة أو غير معاينة'],
  ['En retard', 'متأخرة']];
const values = (item: Data['figures'][number]) =>
  [item.label, item.quantity, item.loans, item.lent, item.maintenance, item.degraded, item.late].map(String);
const kinds: Record<Data['calendar'][number]['kind'], Text> = {
  out: ['Sortie réservée', 'خروج محجوز'], back: ['Retour de réservation', 'إرجاع الحجز'], loan: ['Retour de prêt', 'إرجاع الإعارة'],
};

// A text starting like a formula would be run by a spreadsheet: it is kept as text.
const cell = (value: string) => '"' + value.replace(/^(?=[=+\-@\t\r])/, "'").replaceAll('"', '""') + '"';
export const usageCsv = (lang: Language, data: Data) => '\uFEFF' +
  [columns.map(([fr, ar]) => lang === 'ar' ? ar : fr), ...data.figures.map(values)]
    .map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n';

export function usagePage(lang: Language, recette: boolean, data: Data) {
  const figures = data.figures.length ? '<div class="scroll" tabindex="0"><table><thead><tr>' +
    columns.map((title) => '<th scope="col">' + t(lang, title) + '</th>').join('') + '</tr></thead><tbody>' +
    data.figures.map((item) => '<tr>' + values(item).map((value) => '<td><bdi>' + esc(value) + '</bdi></td>').join('') +
      '</tr>').join('') + '</tbody></table></div>' : '<p>' + t(lang, ['Aucun bien inscrit.', 'لا يوجد أي ملك مسجل.']) + '</p>';
  const calendar = data.calendar.length ? '<ul>' + data.calendar.map((item) => '<li><bdi dir="ltr">' + esc(item.day) +
    '</bdi> · ' + t(lang, kinds[item.kind]) + ' · <bdi>' + esc(item.label) + '</bdi> × ' + item.quantity + ' · <bdi>' +
    esc(item.borrower) + '</bdi>' + (item.day < data.today && item.kind !== 'out'
      ? ' · <strong>' + t(lang, ['En retard', 'متأخر']) + '</strong>' : '') + '</li>').join('') + '</ul>'
    : '<p>' + t(lang, ['Aucune sortie ni aucun retour attendu.', 'لا يوجد خروج أو إرجاع منتظر.']) + '</p>';
  return page(lang, ['Usage du matériel', 'استعمال العتاد'], '<section class="panel"><h2>' +
    t(lang, ['Calendrier des sorties et retours', 'رزنامة الخروج والإرجاع']) + '</h2>' + calendar +
    '</section><section class="panel"><h2>' + t(lang, ['Statistiques par bien', 'إحصائيات حسب الملك']) + '</h2>' + figures +
    '<p><a href="/assets/usage.csv?lang=' + lang + '">' + t(lang, ['Télécharger (CSV)', 'تنزيل (CSV)']) + '</a></p></section>' +
    '<p><a href="/assets?lang=' + lang + '">' + t(lang, ['Retour à l’inventaire', 'العودة إلى الجرد']) + '</a></p>',
  recette, '/assets');
}
