// ED-039: non-persistent accounting-result scenarios, never payment forecasts or entries.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants } from '../identity/access.ts';
import { installedEdition, requireFeature } from '../identity/context.ts';
import { centimes } from './money.ts';

export type ScenarioAmounts = { additionalRevenue: string; additionalExpense: string };
type Row = RowDataPacket & Record<string, string | number | null>;

// Same decimal grammar as the accounting commands, except that zero is a valid hypothesis.
function scenarioAmount(value: string) {
  return /^0{1,10}([.,]0{1,2})?$/.test(value.trim()) ? 0n : BigInt(centimes(value));
}

export async function financeProjection(pool: Pool, config: AssociationConfig, session: string | undefined,
  exerciseId: string, scenario: ScenarioAmounts) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    if (!(await liveGrants(db, actor.personId)).some((grant) =>
      ['finance.read', 'finance.record', 'finance.approve'].includes(grant.permission) &&
      grant.family_id === null && grant.organ_id === null)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    requireFeature((await installedEdition(db, config)).rights ?? {}, 'ED-039');
    const additionalRevenue = scenarioAmount(scenario.additionalRevenue);
    const additionalExpense = scenarioAmount(scenario.additionalExpense);
    const [organisation] = await db.execute<Row[]>('SELECT id FROM organisation');
    // All exercises, including those with no entries. Signed cents, including reverse entries.
    const [periods] = await db.execute<Row[]>(`SELECT x.id,x.starts_on,x.ends_on,x.closed_at,
      CAST(COALESCE(SUM(IF(a.kind='revenue',CAST(n.credit AS SIGNED)-CAST(n.debit AS SIGNED),0)),0) AS CHAR) AS revenue,
      CAST(COALESCE(SUM(IF(a.kind='expense',CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED),0)),0) AS CHAR) AS expense
      FROM finance_exercise x LEFT JOIN finance_entry e ON e.exercise_id=x.id
      LEFT JOIN finance_line n ON n.entry_id=e.id LEFT JOIN finance_account a ON a.id=n.ledger_id
      WHERE x.organisation_id=? GROUP BY x.id,x.starts_on,x.ends_on,x.closed_at ORDER BY x.starts_on DESC`,
    [String(organisation[0]!.id)]);
    const period = periods.find((item) => item.id === exerciseId);
    if (!period) throw new RequestError(404, 'NOT_FOUND');
    // Only approved envelopes. Posted charge lines are analytically assigned to the identical section
    // (NULL = unassigned): the resulting difference is not the budget engine's authorisation balance.
    const [budget] = await db.execute<Row[]>(`SELECT b.id,a.code,a.label,s.label AS section,
      CAST(b.amount AS CHAR) AS envelope,
      CAST(COALESCE((SELECT SUM(CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED))
        FROM finance_line n JOIN finance_entry e ON e.id=n.entry_id
        WHERE e.exercise_id=b.exercise_id AND n.ledger_id=b.ledger_id AND n.section_id<=>b.section_id),0) AS CHAR) AS booked
      FROM finance_budget b JOIN finance_account a ON a.id=b.ledger_id
      LEFT JOIN activity_section s ON s.id=b.section_id
      WHERE b.exercise_id=? AND b.state='approved' ORDER BY a.code,s.label,b.id`, [exerciseId]);
    const actualRevenue = BigInt(String(period.revenue));
    const actualExpense = BigInt(String(period.expense));
    return { period, periods, budget, scenario, actualRevenue, actualExpense,
      projectedRevenue: actualRevenue + additionalRevenue, projectedExpense: actualExpense + additionalExpense,
      projectedResult: actualRevenue - actualExpense + additionalRevenue - additionalExpense };
  });
}
