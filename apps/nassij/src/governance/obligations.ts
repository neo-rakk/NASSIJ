import { randomUUID } from 'node:crypto';
import type { PoolConnection } from 'mysql2/promise';
import { sqlTime } from '../identity/access.ts';
import type { GovernanceConstraint } from '../regulatory.ts';
import { cappedDelay } from './constraints.ts';
import { organInstances } from './context.ts';
import type { Framework } from './framework.ts';
import { addDays } from './rules.ts';

export type NewObligation = {
  organisationId: string; code: string; trigger: string; triggerId: string; title: { fr: string; ar: string };
  source: object; responsible: { organ: string; function: string; organId: string | null };
  frameworkVersion: number; dueAt: Date; evidence: string;
};

export async function addObligation(db: PoolConnection, entry: NewObligation) {
  await db.execute(
    `INSERT IGNORE INTO governance_obligation
      (id,organisation_id,rule_code,trigger_type,trigger_id,title,source,organ_code,function_code,organ_id,
       framework_version,due_at,evidence_expected) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [randomUUID(), entry.organisationId, entry.code, entry.trigger, entry.triggerId, JSON.stringify(entry.title),
      JSON.stringify(entry.source), entry.responsible.organ, entry.responsible.function, entry.responsible.organId,
      entry.frameworkVersion, sqlTime(entry.dueAt.toISOString()), entry.evidence],
  );
}

export async function triggerObligations(db: PoolConnection, framework: Framework, constraints: readonly GovernanceConstraint[], event: {
  organisationId: string; trigger: Framework['rules']['obligations'][number]['trigger']; organ: { id: string; code: string };
  triggerType: string; triggerId: string; occurredAt: Date;
}) {
  const { rules } = framework;
  const kind = rules.organs.find((item) => item.code === event.organ.code)?.kind ?? '';
  for (const rule of rules.obligations.filter((item) => item.trigger === event.trigger && item.organ === event.organ.code)) {
    const source = rules.sources.find((item) => item.code === rule.source.code);
    let organId: string | null = event.organ.id;
    if (rule.responsible.organ !== event.organ.code) {
      const found = await organInstances(db, event.organisationId, rule.responsible.organ);
      // Never guess between instances: an unassigned obligation is shown to the organisation's managers.
      organId = found.length === 1 ? found[0]!.id : null;
    }
    await addObligation(db, {
      organisationId: event.organisationId, code: rule.code, trigger: event.triggerType, triggerId: event.triggerId,
      title: rule.title, source: { ...rule.source, citation: source?.citation, kind: source?.kind, verification: source?.verification },
      responsible: { ...rule.responsible, organId }, frameworkVersion: framework.version,
      dueAt: addDays(event.occurredAt, cappedDelay(constraints, kind, rule.code, rule.delayDays)), evidence: rule.evidence,
    });
  }
}
