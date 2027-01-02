// ED-039: what the recorded debts and authorised expenses suggest for the coming months, and which declared settlements
// might correspond to unmatched statement lines. Readings only: no forecast is recorded and nothing is reconciled.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants } from '../identity/access.ts';
import { installedEdition, requireFeature } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import { esc, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { dinarsBigInt } from './money.ts';

type Row = RowDataPacket & Record<string, string | number | null>;
const horizons = [3, 6, 12] as const;
const options = z.object({ months: z.coerce.number().pipe(z.union([z.literal(3), z.literal(6), z.literal(12)])).catch(6),
  overdue: z.literal('yes').optional().catch(undefined), series: z.enum(['balance', 'incoming', 'outgoing']).catch('balance') });
const month = (from: string, offset: number) =>
  new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1 + offset, 1)).toISOString().slice(0, 7);

export async function cashOutlook(pool: Pool, config: AssociationConfig, session: string | undefined, query: unknown) {
  const { months, overdue, series } = options.parse(query ?? {});
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    if (!(await liveGrants(db, actor.personId)).some((grant) =>
      ['finance.read', 'finance.record', 'finance.approve'].includes(grant.permission) &&
      grant.family_id === null && grant.organ_id === null)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    requireFeature((await installedEdition(db, config)).rights ?? {}, 'ED-039');
    const [organisation] = await db.execute<Row[]>('SELECT id FROM organisation');
    const id = String(organisation[0]!.id);
    const [bank] = await db.execute<Row[]>(`SELECT CAST(COALESCE(SUM(CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED)),0) AS CHAR)
      AS balance FROM finance_line n JOIN finance_account a ON a.id=n.ledger_id WHERE a.organisation_id=? AND a.kind='bank'`, [id]);
    const [due] = await db.execute<Row[]>(`SELECT DATE_FORMAT(r.due_on,'%Y-%m') AS month,r.due_on<? AS late,
      CAST(SUM(CAST(r.amount AS SIGNED)-CAST(r.credited AS SIGNED)-COALESCE((SELECT SUM(x.amount) FROM finance_allocation x
        JOIN finance_payment y ON y.id=x.payment_id WHERE x.receivable_id=r.id AND y.state='reconciled'),0)) AS CHAR) AS amount
      FROM finance_receivable r JOIN identity_person p ON p.id=r.person_id
      WHERE p.organisation_id=? AND r.cancelled_at IS NULL GROUP BY month,late`, [civilToday(), id]);
    const [spend] = await db.execute<Row[]>(
      "SELECT CAST(COALESCE(SUM(amount),0) AS CHAR) AS amount FROM finance_expense WHERE organisation_id=? AND state='approved'",
      [id]);
    const [candidates] = await db.execute<Row[]>(`SELECT s.operated_on,s.amount,s.bank_reference,s.label,p.payer,
        p.external_reference,p.received_on
      FROM finance_statement_line s JOIN finance_payment p ON p.bank_id=s.bank_id AND p.amount=s.amount AND p.state='declared'
        AND ABS(DATEDIFF(p.received_on,s.operated_on))<=7
      WHERE s.organisation_id=? AND NOT EXISTS (SELECT 1 FROM finance_payment e WHERE e.bank_id=s.bank_id
        AND e.external_reference=s.bank_reference AND e.state IN ('declared','reconciled'))
      ORDER BY s.operated_on DESC,s.id,p.received_on LIMIT 100`, [id]);
    const today = civilToday();
    const late = due.filter((row) => row.late).reduce((sum, row) => sum + BigInt(String(row.amount)), 0n);
    const expenses = BigInt(String(spend[0]!.amount));
    let balance = BigInt(String(bank[0]!.balance));
    const opening = balance;
    const plan = Array.from({ length: months }, (_, index) => {
      const key = month(today, index);
      const incoming = due.filter((row) => !row.late && row.month === key)
        .reduce((sum, row) => sum + BigInt(String(row.amount)), 0n) + (index === 0 && overdue ? late : 0n);
      // Authorised expenses carry no due date: they are counted at once.
      const outgoing = index === 0 ? expenses : 0n;
      balance += incoming - outgoing;
      return { month: key, incoming, outgoing, balance };
    });
    return { months, series, overdue: Boolean(overdue), opening, late, plan, candidates };
  });
}

type Data = Awaited<ReturnType<typeof cashOutlook>>;

const seriesNames: Record<Data['series'], Text> = { balance: ['Solde attendu', 'الرصيد المنتظر'],
  incoming: ['Encaissements attendus', 'المقبوضات المنتظرة'], outgoing: ['Dépenses autorisées', 'النفقات المرخصة'] };

// Bars are drawn with attributes: the content security policy refuses inline styles.
function chart(lang: Language, plan: Data['plan'], series: Data['series']) {
  const size = (value: bigint) => value < 0n ? -value : value;
  const top = plan.reduce((max, row) => size(row[series]) > max ? size(row[series]) : max, 1n);
  return '<svg viewBox="0 0 ' + plan.length * 40 + ' 120" role="img" width="100%" height="160" aria-label="' +
    t(lang, seriesNames[series]) + '">' + plan.map((row, index) => {
    const height = Number(size(row[series]) * 100n / top);
    return '<rect x="' + (index * 40 + 6) + '" y="' + (110 - height) + '" width="28" height="' + height + '" fill="' +
      (row[series] < 0n ? '#a33a2a' : '#14645c') + '"><title>' + esc(row.month) + ' : ' + esc(dinarsBigInt(row[series])) +
      '</title></rect>';
  }).join('') + '</svg>';
}

export function cashPage(lang: Language, recette: boolean, data: Data) {
  const head: Text[] = [['Mois', 'الشهر'], ['Encaissements attendus', 'المقبوضات المنتظرة'],
    ['Dépenses autorisées', 'النفقات المرخصة'], ['Solde attendu', 'الرصيد المنتظر']];
  const money = (value: bigint) => '<bdi dir="ltr">' + esc(dinarsBigInt(value)) + '</bdi>';
  const choice = '<form action="/finance/cash" method="get"><input type="hidden" name="lang" value="' + lang + '">' +
    '<label>' + t(lang, ['Nombre de mois', 'عدد الأشهر']) + '<select name="months">' + horizons.map((value) =>
      '<option value="' + value + '"' + (value === data.months ? ' selected' : '') + '>' + value + '</option>').join('') +
    '</select></label><label>' + t(lang, ['Courbe affichée', 'السلسلة المعروضة']) + '<select name="series">' +
    (Object.keys(seriesNames) as Data['series'][]).map((value) => '<option value="' + value + '"' +
      (value === data.series ? ' selected' : '') + '>' + t(lang, seriesNames[value]) + '</option>').join('') +
    '</select></label><p><label class="check"><input type="checkbox" name="overdue" value="yes"' + (data.overdue ? ' checked' : '') +
    '> ' + t(lang, ['Compter les retards ce mois-ci', 'احتساب المتأخرات هذا الشهر']) + '</label></p><button>' +
    t(lang, ['Afficher', 'عرض']) + '</button></form>';
  const candidates = data.candidates.length ? '<ul>' + data.candidates.map((row) => '<li><bdi dir="ltr">' +
    esc(String(row.operated_on)) + '</bdi> · ' + money(BigInt(String(row.amount))) + ' · <bdi>' +
    esc(String(row.bank_reference)) + '</bdi> → <bdi>' + esc(String(row.payer)) + '</bdi> · <bdi>' +
    esc(String(row.external_reference)) + '</bdi> · <bdi dir="ltr">' + esc(String(row.received_on)) + '</bdi></li>').join('') + '</ul>'
    : '<p>' + t(lang, ['Aucune correspondance probable.', 'لا توجد مطابقة محتملة.']) + '</p>';
  return page(lang, ['Trésorerie prévisible', 'الخزينة المتوقعة'], '<section class="panel"><p>' +
    t(lang, ['Hypothèse à partir des créances non réglées par échéance et des dépenses autorisées non payées. Ce n’est ni une promesse d’encaissement ni un état comptable.',
      'فرضية مبنية على الديون غير المسددة حسب آجالها والنفقات المرخصة غير المدفوعة. ليست وعدا بالقبض ولا وثيقة محاسبية.']) +
    '</p>' + choice + '<p>' + t(lang, ['Solde bancaire comptabilisé', 'الرصيد البنكي المقيد']) + ' : ' + money(data.opening) +
    ' · ' + t(lang, ['Créances en retard', 'ديون متأخرة']) + ' : ' + money(data.late) + '</p>' + chart(lang, data.plan, data.series) +
    '<div class="scroll" tabindex="0"><table><thead><tr>' + head.map((title) => '<th scope="col">' + t(lang, title) + '</th>').join('') +
    '</tr></thead><tbody>' + data.plan.map((row) => '<tr><td><bdi dir="ltr">' + esc(row.month) + '</bdi></td><td>' +
      money(row.incoming) + '</td><td>' + money(row.outgoing) + '</td><td>' + money(row.balance) + '</td></tr>').join('') +
    '</tbody></table></div></section><section class="panel"><h2>' + t(lang, ['Rapprochement assisté', 'المطابقة المساعدة']) +
    '</h2><p>' + t(lang, ['Lignes de relevé sans référence correspondante, et règlements déclarés de même montant à sept jours près. Vérifiez la pièce avant de rapprocher.',
      'أسطر الكشف دون مرجع مطابق، والتسديدات المصرح بها بنفس المبلغ في حدود سبعة أيام. تحققوا من الوثيقة قبل المطابقة.']) + '</p>' +
    candidates + '</section><p><a href="/finance?lang=' + lang + '">' + t(lang, ['Retour aux finances', 'العودة إلى المالية']) + '</a></p>',
  recette, '/finance');
}
