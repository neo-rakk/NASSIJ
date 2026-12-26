import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { individualActor, liveGrants } from '../identity/access.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';
import { fundBalance } from './commands.ts';

type Row = RowDataPacket & Record<string, string | number | null>;
const rows = async (db: PoolConnection, sql: string, values: string[] = []) => (await db.execute<Row[]>(sql, values))[0];
const paid = `COALESCE((SELECT SUM(a.amount) FROM finance_allocation a JOIN finance_payment p ON p.id=a.payment_id
  WHERE a.receivable_id=r.id AND p.state='reconciled'),0)`;
const pending = paid.replace("='reconciled'", "='declared'");
const receivables = `SELECT r.id,r.person_id,r.kind,r.label,r.amount,r.due_on,r.cancelled_at,p.name,${paid} AS paid,
  ${pending} AS pending FROM finance_receivable r JOIN identity_person p ON p.id=r.person_id`;

export async function financeWorkspace(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    const holds = (permission: string) => grants.some((grant) => grant.permission === permission &&
      grant.family_id === null && grant.organ_id === null);
    const rights = { record: holds('finance.record'), approve: holds('finance.approve') };
    if (!rights.record && !rights.approve && !holds('finance.read')) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const [organisation] = await rows(db, 'SELECT id FROM organisation');
    const org = [String(organisation!.id)];
    const accounts = await rows(db, 'SELECT id,code,label,kind FROM finance_account WHERE organisation_id=? ORDER BY code', org);
    const exercises = await rows(db,
      'SELECT id,starts_on,ends_on,closed_at FROM finance_exercise WHERE organisation_id=? ORDER BY starts_on DESC', org);
    const funds = await rows(db, 'SELECT id,label,restriction_text FROM finance_fund WHERE organisation_id=? ORDER BY label', org);
    const balances: Row[] = [];
    for (const fund of funds) {
      const balance: string | number | null = await fundBalance(db, String(fund.id));
      balances.push(Object.assign(fund, { balance }));
    }
    const sections = await rows(db,
      'SELECT id,label FROM activity_section WHERE organisation_id=? AND archived_at IS NULL ORDER BY label', org);
    const persons = rights.record
      ? await rows(db, 'SELECT id,name AS label FROM identity_person WHERE organisation_id=? ORDER BY name LIMIT 1000', org) : [];
    const debts = await rows(db, receivables + ' WHERE p.organisation_id=? ORDER BY r.cancelled_at IS NOT NULL,r.due_on LIMIT 500', org);
    const payments = await rows(db,
      `SELECT id,payer,method,external_reference,amount,received_on,state FROM finance_payment WHERE organisation_id=?
       ORDER BY state='declared' DESC,received_on DESC LIMIT 200`, org);
    const expenses = await rows(db,
      `SELECT id,label,payee,amount,state,proof_reference FROM finance_expense WHERE organisation_id=?
       ORDER BY FIELD(state,'requested','approved','paid','rejected'),label LIMIT 200`, org);
    const trial = await rows(db,
      `SELECT l.code,l.label,SUM(n.debit) AS debit,SUM(n.credit) AS credit FROM finance_line n
       JOIN finance_account l ON l.id=n.ledger_id WHERE l.organisation_id=? GROUP BY l.id,l.code,l.label ORDER BY l.code`, org);
    const analytic = await rows(db,
      `SELECT s.label,SUM(IF(l.kind='revenue',CAST(n.credit AS SIGNED)-CAST(n.debit AS SIGNED),0)) AS revenue,
         SUM(IF(l.kind='expense',CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED),0)) AS expense
       FROM finance_line n JOIN finance_account l ON l.id=n.ledger_id JOIN activity_section s ON s.id=n.section_id
       WHERE s.organisation_id=? GROUP BY s.id,s.label ORDER BY s.label`, org);
    const journal = await rows(db,
      `SELECT e.id,e.number,e.journal,e.entry_date,e.label,e.reference,e.reverses_id,
         (SELECT SUM(debit) FROM finance_line n WHERE n.entry_id=e.id) AS total
       FROM finance_entry e JOIN finance_exercise x ON x.id=e.exercise_id WHERE x.organisation_id=?
       ORDER BY e.entry_date DESC,e.number DESC LIMIT 200`, org);
    return { rights, today: civilToday(), accounts, exercises, funds: balances, sections, persons, debts, payments,
      expenses, trial, analytic, journal };
  });
}

// Each person sees their own debts, and those of the people they may pay for or consult.
export async function myAccount(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const [self] = await rows(db, 'SELECT id,name FROM identity_person WHERE id=?', [actor.personId]);
    const members = await authorisedFamilyMembers(db, actor.personId);
    const [payable] = await db.execute<(RowDataPacket & { person_id: string })[]>(
      `SELECT person_id FROM family_authority WHERE agent_id=? AND kind='pay' AND starts_at<=UTC_TIMESTAMP(3)
       AND ends_at>UTC_TIMESTAMP(3) AND revoked_at IS NULL`, [actor.personId]);
    const ids = new Set([actor.personId, ...members.filter((person) => person.canConsult).map((person) => person.id),
      ...payable.map((row) => row.person_id)]);
    const people = [];
    for (const person of ids) {
      const [found] = person === actor.personId ? [self] : await rows(db, 'SELECT id,name FROM identity_person WHERE id=?', [person]);
      people.push({ name: String(found!.name),
        debts: await rows(db, receivables + ' WHERE r.person_id=? AND r.cancelled_at IS NULL ORDER BY r.due_on', [person]) });
    }
    return people;
  });
}
