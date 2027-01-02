// ED-034. Annual statements read from the posted entries only, following the classes of the financial accounting
// system (arrêté du 26 juillet 2008). The rubrics are a working presentation, to be confirmed by a professional.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { individualActor, liveGrants } from '../identity/access.ts';
import type { Text } from '../view.ts';

export type Movement = {
  entry: string; exercise: string; number: number; journal: string; date: string; title: string; reference: string;
  kind: string | null; code: string; label: string; debit: number; credit: number;
};
type Period = { id: string; startsOn: string; endsOn: string; closed: boolean };

const readers = ['finance.read', 'finance.record', 'finance.approve'];

// A rubric takes the accounts whose number starts with one of its prefixes; the first match wins.
const balanceSheet: { side: 'asset' | 'equity' | 'liability'; part: Text; label: Text; prefixes: string[]; sign?: 'debit' | 'credit' }[] = [
  ...([
    ['Immobilisations incorporelles', 'التثبيتات المعنوية', ['20']],
    ['Immobilisations corporelles', 'التثبيتات العينية', ['21', '22']],
    ['Immobilisations en cours', 'التثبيتات الجاري إنجازها', ['23']],
    ['Immobilisations financières', 'التثبيتات المالية', ['26', '27', '25', '24']],
    ['Amortissements et pertes de valeur', 'الاهتلاكات وخسائر القيمة', ['28', '29']],
  ] as const).map(([fr, ar, prefixes]) => ({ side: 'asset' as const, part: ['Actif non courant', 'الأصول غير الجارية'] as Text,
    label: [fr, ar] as Text, prefixes: [...prefixes] })),
  { side: 'asset', part: ['Actif courant', 'الأصول الجارية'], label: ['Stocks', 'المخزونات'], prefixes: ['3'] },
  { side: 'asset', part: ['Actif courant', 'الأصول الجارية'], label: ['Créances', 'الديون المستحقة'], prefixes: ['4'], sign: 'debit' },
  { side: 'asset', part: ['Actif courant', 'الأصول الجارية'], label: ['Trésorerie', 'الخزينة'], prefixes: ['5'], sign: 'debit' },
  { side: 'liability', part: ['Passif non courant', 'الخصوم غير الجارية'], label: ['Provisions, emprunts et dettes à long terme', 'المؤونات والقروض والديون طويلة الأجل'], prefixes: ['15', '16', '17', '18'] },
  { side: 'equity', part: ['Fonds propres', 'الأموال الخاصة'], label: ['Fonds, réserves et subventions', 'الأموال والاحتياطات والإعانات'], prefixes: ['1'] },
  { side: 'liability', part: ['Passif courant', 'الخصوم الجارية'], label: ['Dettes', 'الديون'], prefixes: ['4'], sign: 'credit' },
  { side: 'liability', part: ['Passif courant', 'الخصوم الجارية'], label: ['Découverts bancaires', 'السحب على المكشوف'], prefixes: ['5'], sign: 'credit' },
];
const incomeStatement: { label: Text; prefixes: string[] }[] = [
  { label: ['Ventes et prestations', 'المبيعات والخدمات'], prefixes: ['70', '71', '72', '73'] },
  { label: ['Subventions d’exploitation', 'إعانات الاستغلال'], prefixes: ['74'] },
  { label: ['Autres produits opérationnels (dont cotisations et dons)', 'منتوجات عملياتية أخرى (منها الاشتراكات والهبات)'], prefixes: ['75'] },
  { label: ['Produits financiers', 'المنتوجات المالية'], prefixes: ['76'] },
  { label: ['Autres produits', 'منتوجات أخرى'], prefixes: ['7'] },
  { label: ['Achats et services consommés', 'المشتريات والخدمات المستهلكة'], prefixes: ['60', '61', '62'] },
  { label: ['Charges de personnel', 'أعباء المستخدمين'], prefixes: ['63'] },
  { label: ['Impôts et taxes', 'الضرائب والرسوم'], prefixes: ['64', '69'] },
  { label: ['Charges financières', 'الأعباء المالية'], prefixes: ['66'] },
  { label: ['Dotations aux amortissements et provisions', 'مخصصات الاهتلاكات والمؤونات'], prefixes: ['68'] },
  { label: ['Autres charges', 'أعباء أخرى'], prefixes: ['6'] },
];

const starts = (code: string, prefixes: string[]) => prefixes.some((prefix) => code.startsWith(prefix));
const net = (line: { debit: number; credit: number }) => line.debit - line.credit;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

type Account = { code: string; label: string; opening: number; debit: number; credit: number; closing: number };

// Opening balances are the movements of every earlier exercise: nothing is posted to carry them forward.
function accounts(movements: Movement[], period: Period): Account[] {
  const found = new Map<string, Account>();
  for (const line of movements) {
    if (line.date > period.endsOn) continue;
    const before = line.date < period.startsOn;
    // Income and charges start again each year; their balance is carried in the funds.
    if (before && /^[67]/.test(line.code)) continue;
    const item = found.get(line.code) ?? { code: line.code, label: line.label, opening: 0, debit: 0, credit: 0, closing: 0 };
    if (before) item.opening += net(line);
    else { item.debit += line.debit; item.credit += line.credit; }
    item.closing += net(line);
    found.set(line.code, item);
  }
  return [...found.values()].sort((a, b) => a.code.localeCompare(b.code));
}
// The result of earlier exercises, credit positive.
const carried = (movements: Movement[], period: Period) =>
  -sum(movements.filter((line) => line.date < period.startsOn && /^[67]/.test(line.code)).map(net));

function sheet(list: Account[], retained: number) {
  const amounts = balanceSheet.map(() => 0);
  for (const account of list) {
    if (/^[67]/.test(account.code)) continue;
    const index = balanceSheet.findIndex((rubric) => starts(account.code, rubric.prefixes) &&
      (!rubric.sign || (rubric.sign === 'debit') === account.closing >= 0));
    if (index >= 0) amounts[index]! += balanceSheet[index]!.side === 'asset' ? account.closing : -account.closing;
  }
  const result = -sum(list.filter((account) => /^[67]/.test(account.code)).map((account) => account.closing));
  const total = (side: 'asset' | 'equity' | 'liability') => sum(amounts.filter((_, index) => balanceSheet[index]!.side === side));
  return { amounts, retained, result, assets: total('asset'), funding: total('equity') + total('liability') + retained + result };
}

function income(list: Account[]) {
  const amounts = incomeStatement.map(() => 0);
  for (const account of list) {
    if (!/^[67]/.test(account.code)) continue;
    const index = incomeStatement.findIndex((rubric) => starts(account.code, rubric.prefixes));
    // Income is credit, charges are debit: both are shown as positive amounts.
    amounts[index]! += account.code.startsWith('7') ? -account.closing : account.closing;
  }
  return amounts;
}

// Direct method: every entry that moves money, classed by what it moved the money against.
function cashFlows(movements: Movement[], period: Period) {
  const entries = new Map<string, Movement[]>();
  for (const line of movements) {
    if (line.date >= period.startsOn && line.date <= period.endsOn) {
      entries.set(line.entry, [...entries.get(line.entry) ?? [], line]);
    }
  }
  const flows = { operating: 0, investing: 0, financing: 0, takeover: 0 };
  for (const lines of entries.values()) {
    const money = sum(lines.filter((line) => line.code.startsWith('5')).map(net));
    if (!money) continue;
    const others = lines.filter((line) => !line.code.startsWith('5'));
    // Balances taken over are not a flow of the year.
    if (lines[0]!.kind === 'opening') flows.takeover += money;
    else if (others.some((line) => line.code.startsWith('2'))) flows.investing += money;
    else if (others.some((line) => line.code.startsWith('1'))) flows.financing += money;
    else flows.operating += money;
  }
  const opening = sum(movements.filter((line) => line.date < period.startsOn && line.code.startsWith('5')).map(net));
  const closing = sum(movements.filter((line) => line.date <= period.endsOn && line.code.startsWith('5')).map(net));
  return { ...flows, opening, closing };
}

export function annualStatements(movements: Movement[], period: Period, previous: Period | undefined) {
  const current = accounts(movements, period);
  const before = previous ? accounts(movements, previous) : [];
  const now = sheet(current, carried(movements, period));
  const then = previous ? sheet(before, carried(movements, previous)) : undefined;
  const rubric = <T extends { label: Text }>(items: T[], amounts: number[], last: number[] | undefined) =>
    items.map((item, index) => ({ ...item, amount: amounts[index]!, previous: last?.[index] ?? 0 }));
  const own = movements.filter((line) => line.date >= period.startsOn && line.date <= period.endsOn);
  const numbers = [...new Set(own.map((line) => line.number))].sort((a, b) => a - b);
  const unbalanced = new Map<string, number>();
  for (const line of own) unbalanced.set(line.entry, (unbalanced.get(line.entry) ?? 0) + net(line));
  const months = new Map<string, { month: string; journal: string; debit: number; credit: number }>();
  for (const line of own) {
    const key = line.date.slice(0, 7) + line.journal;
    const total = months.get(key) ?? { month: line.date.slice(0, 7), journal: line.journal, debit: 0, credit: 0 };
    total.debit += line.debit;
    total.credit += line.credit;
    months.set(key, total);
  }
  const flows = cashFlows(movements, period);
  const equityCodes = (list: Account[]) => list.filter((item) => item.code.startsWith('1') && !starts(item.code, ['15', '16', '17', '18']));
  const result = now.result;
  return {
    journal: own,
    balance: current,
    sheet: rubric(balanceSheet, now.amounts, then?.amounts),
    totals: { assets: now.assets, funding: now.funding, retained: now.retained, result,
      previousAssets: then?.assets ?? 0, previousRetained: then?.retained ?? 0, previousResult: then?.result ?? 0 },
    income: rubric(incomeStatement, income(current), previous ? income(before) : undefined),
    flows,
    previousFlows: previous ? cashFlows(movements, previous) : undefined,
    equity: equityCodes(current).map((item) => ({ code: item.code, label: item.label, opening: -item.opening,
      movement: item.debit ? item.credit - item.debit : item.credit, closing: -item.closing })),
    months: [...months.values()].sort((a, b) => (a.month + a.journal).localeCompare(b.month + b.journal)),
    controls: {
      entries: [...unbalanced.values()].every((value) => value === 0),
      numbering: numbers.every((value, index) => value === index + 1),
      ledger: sum(current.map((item) => item.debit)) === sum(own.map((line) => line.debit)) &&
        sum(current.map((item) => item.credit)) === sum(own.map((line) => line.credit)),
      sheet: now.assets === now.funding,
      cash: flows.opening + flows.operating + flows.investing + flows.financing + flows.takeover === flows.closing,
      // Taken-over balances in a year that already carries earlier ones would count twice.
      takeover: !(movements.some((line) => line.date < period.startsOn) && own.some((line) => line.kind === 'opening')),
    },
  };
}

export async function annualReport(pool: Pool, session: string | undefined, exercise: string) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    if (!(await liveGrants(db, actor.personId)).some((grant) => readers.includes(grant.permission) &&
      grant.family_id === null && grant.organ_id === null)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const [periods] = await db.execute<RowDataPacket[]>(
      `SELECT x.id,x.starts_on,x.ends_on,x.closed_at,x.organisation_id,i.legal_name FROM finance_exercise x
       JOIN administrative_identity i ON i.organisation_id=x.organisation_id
       WHERE x.organisation_id=(SELECT organisation_id FROM finance_exercise WHERE id=?) ORDER BY x.starts_on`, [exercise]);
    const index = periods.findIndex((row) => row.id === exercise);
    if (index < 0) throw new RequestError(404, 'NOT_FOUND');
    const shape = (row: RowDataPacket): Period => ({ id: String(row.id), startsOn: String(row.starts_on),
      endsOn: String(row.ends_on), closed: row.closed_at !== null });
    const period = shape(periods[index]!);
    const previous = index ? shape(periods[index - 1]!) : undefined;
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT e.id,e.exercise_id,e.number,e.journal,e.entry_date,e.label AS title,e.reference,m.kind,l.code,l.label,
         n.debit,n.credit
       FROM finance_line n JOIN finance_entry e ON e.id=n.entry_id JOIN finance_account l ON l.id=n.ledger_id
       LEFT JOIN finance_manual m ON m.entry_id=e.id
       WHERE l.organisation_id=? AND e.entry_date<=? ORDER BY e.entry_date,e.number,n.position`,
      [String(periods[index]!.organisation_id), period.endsOn]);
    const movements = rows.map((row) => ({ entry: String(row.id), exercise: String(row.exercise_id), number: Number(row.number),
      journal: String(row.journal), date: String(row.entry_date), title: String(row.title), reference: String(row.reference),
      kind: row.kind === null ? null : String(row.kind), code: String(row.code), label: String(row.label),
      debit: Number(row.debit), credit: Number(row.credit) }));
    const [budgets] = await db.execute<RowDataPacket[]>(
      `SELECT l.code,l.label,s.label AS section,CAST(b.amount AS CHAR) AS amount FROM finance_budget b
       JOIN finance_account l ON l.id=b.ledger_id LEFT JOIN activity_section s ON s.id=b.section_id
       WHERE b.exercise_id=? AND b.state='approved' ORDER BY l.code,s.label`, [exercise]);
    const [funds] = await db.execute<RowDataPacket[]>(
      `SELECT f.label,f.restriction_text,
         COALESCE(SUM(IF(l.kind='revenue',CAST(n.credit AS SIGNED)-CAST(n.debit AS SIGNED),0)),0) AS received,
         COALESCE(SUM(IF(l.kind='expense',CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED),0)),0) AS spent
       FROM finance_fund f LEFT JOIN finance_line n ON n.fund_id=f.id
       LEFT JOIN finance_entry e ON e.id=n.entry_id LEFT JOIN finance_account l ON l.id=n.ledger_id
       WHERE f.organisation_id=? AND (e.entry_date IS NULL OR e.entry_date<=?) GROUP BY f.id,f.label,f.restriction_text
       ORDER BY f.label`, [String(periods[index]!.organisation_id), period.endsOn]);
    // Auxiliary balance of the debtors, set against the third-party accounts of the general ledger.
    const [debtors] = await db.execute<RowDataPacket[]>(
      `SELECT p.name,CAST(SUM(CAST(r.amount AS SIGNED)-CAST(r.credited AS SIGNED)) AS CHAR) AS due,
         CAST(SUM(COALESCE((SELECT SUM(a.amount) FROM finance_allocation a JOIN finance_payment y ON y.id=a.payment_id
           WHERE a.receivable_id=r.id AND y.state='reconciled' AND y.received_on<=?),0)) AS CHAR) AS paid
       FROM finance_receivable r JOIN identity_person p ON p.id=r.person_id JOIN finance_entry e ON e.id=r.entry_id
       JOIN finance_exercise x ON x.id=e.exercise_id
       WHERE x.organisation_id=? AND e.entry_date<=? AND r.cancelled_at IS NULL
       GROUP BY p.id,p.name ORDER BY p.name`,
      [period.endsOn, String(periods[index]!.organisation_id), period.endsOn]);
    const [third] = await db.execute<RowDataPacket[]>(
      `SELECT COALESCE(SUM(CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED)),0) AS balance FROM finance_line n
       JOIN finance_entry e ON e.id=n.entry_id JOIN finance_account l ON l.id=n.ledger_id
       WHERE l.organisation_id=? AND l.kind='receivable' AND e.entry_date<=?`,
      [String(periods[index]!.organisation_id), period.endsOn]);
    return { period, previous, organisation: String(periods[index]!.legal_name), thirdParty: Number(third[0]!.balance),
      debtors: debtors.map((row) => ({ name: String(row.name), due: Number(row.due), paid: Number(row.paid) })),
      budgets: budgets.map((row) => ({ account: row.code + ' · ' + row.label, section: row.section === null ? null : String(row.section),
        amount: Number(row.amount) })),
      funds: funds.map((row) => ({ label: String(row.label), restriction: String(row.restriction_text),
        received: Number(row.received), spent: Number(row.spent) })),
      ...annualStatements(movements, period, previous) };
  });
}
