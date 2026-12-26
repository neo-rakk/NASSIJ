import { randomUUID } from 'node:crypto';
import type { PoolConnection } from 'mysql2/promise';
import { sqlTime } from '../identity/access.ts';
import type { FrameworkRules } from './framework.ts';
import { addDays } from './rules.ts';

export type NewObligation = {
  organisationId: string; code: string; trigger: string; triggerId: string; title: { fr: string; ar: string };
  source: object; responsible: { organ: string; function: string }; dueAt: Date; evidence: string;
};

export async function addObligation(db: PoolConnection, entry: NewObligation) {
  await db.execute(
    `INSERT IGNORE INTO governance_obligation
      (id,organisation_id,rule_code,trigger_type,trigger_id,title,source,organ_code,function_code,due_at,evidence_expected)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [randomUUID(), entry.organisationId, entry.code, entry.trigger, entry.triggerId, JSON.stringify(entry.title),
      JSON.stringify(entry.source), entry.responsible.organ, entry.responsible.function,
      sqlTime(entry.dueAt.toISOString()), entry.evidence],
  );
}

export async function triggerObligations(db: PoolConnection, rules: FrameworkRules, event: {
  organisationId: string; trigger: FrameworkRules['obligations'][number]['trigger']; organ: string;
  triggerType: string; triggerId: string; occurredAt: Date;
}) {
  for (const rule of rules.obligations.filter((item) => item.trigger === event.trigger && item.organ === event.organ)) {
    const source = rules.sources.find((item) => item.code === rule.source.code);
    await addObligation(db, {
      organisationId: event.organisationId, code: rule.code, trigger: event.triggerType, triggerId: event.triggerId,
      title: rule.title, source: { ...rule.source, citation: source?.citation, kind: source?.kind, verification: source?.verification },
      responsible: rule.responsible, dueAt: addDays(event.occurredAt, rule.delayDays), evidence: rule.evidence,
    });
  }
}
