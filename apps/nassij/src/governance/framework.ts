import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { permission } from '../identity/access.ts';

const code = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
const text = z.strictObject({ fr: z.string().trim().min(1).max(300), ar: z.string().trim().min(1).max(300) });
const count = z.int().min(1).max(100);
const days = z.int().min(0).max(366);
const basis = z.strictObject({ code, article: z.string().trim().min(1).max(60) });
const seat = z.strictObject({ organ: code, function: code });
const officeFunction = z.strictObject({
  code, label: text, mission: text, seats: count, electedBy: code.optional(), termMonths: z.int().min(1).max(120),
  interimMaxDays: z.int().min(1).max(366).optional(),
  permissions: z.array(z.strictObject({ permission, scope: z.enum(['organ', 'organisation']) })).max(12),
  source: basis,
});
export const meetingRules = z.strictObject({
  ordinaryNoticeDays: days,
  extraordinaryNoticeDays: days,
  quorum: z.strictObject({ num: count, den: count }).refine((value) => value.num <= value.den),
  secondCall: z.strictObject({ maxDays: days, quorumWaived: z.boolean() }).optional(),
  majority: z.enum(['votes-cast', 'members-present', 'members']),
  chair: seat,
  castingVote: z.boolean(),
  secretKinds: z.array(z.enum(['decision', 'accounts', 'election'])).max(3),
  maxProxiesPerHolder: z.int().min(0).max(20),
  cadence: z.strictObject({ count, months: count }).optional(),
  source: basis,
});
const organ = z.strictObject({
  code, kind: z.enum(['assembly', 'executive', 'commission', 'section-bureau']), label: text, mission: text,
  categories: z.array(z.strictObject({ code, label: text, voting: z.boolean(), maxVoting: count.optional() })).min(1).max(12),
  functions: z.array(officeFunction).max(20),
  meetings: meetingRules,
  source: basis,
});
const obligation = z.strictObject({
  code, trigger: z.enum(['meeting.closed', 'minutes.approved', 'office.changed']), organ: code,
  delayDays: days, responsible: seat, title: text, evidence: z.string().trim().min(1).max(300), source: basis,
});
export const frameworkRules = z.strictObject({
  natures: z.array(z.enum(['association', 'csa-unisport', 'csa-omnisports'])).min(1),
  sources: z.array(z.strictObject({
    code, citation: z.string().trim().min(1).max(200), kind: z.enum(['law', 'statute', 'internal', 'practice']),
    verification: z.enum(['verified', 'unqualified']),
  })).min(1).max(30),
  organs: z.array(organ).min(2).max(30),
  obligations: z.array(obligation).max(60),
}).superRefine((value, context) => {
  const fail = (message: string) => context.addIssue({ code: 'custom', message });
  const unique = (items: readonly { code: string }[]) => new Set(items.map((item) => item.code)).size === items.length;
  if (!unique(value.sources) || !unique(value.organs) || !unique(value.obligations)) fail('DUPLICATE_CODE');
  // Every in-scope regime has one deliberative assembly and one executive body (loi 12-06 art. 25).
  for (const kind of ['assembly', 'executive']) {
    if (value.organs.filter((item) => item.kind === kind).length !== 1) fail('ORGAN_STRUCTURE');
  }
  const holds = (target: { organ: string; function: string }) =>
    value.organs.some((item) => item.code === target.organ && item.functions.some((entry) => entry.code === target.function));
  const sources = new Set(value.sources.map((item) => item.code));
  for (const item of value.organs) {
    if (!unique(item.categories) || !unique(item.functions)) fail('DUPLICATE_CODE');
    if (!holds(item.meetings.chair)) fail('UNKNOWN_CHAIR');
    if (item.functions.some((entry) => entry.electedBy && !value.organs.some((other) => other.code === entry.electedBy))) {
      fail('UNKNOWN_ELECTOR');
    }
  }
  for (const item of value.obligations) {
    if (!holds(item.responsible) || !value.organs.some((entry) => entry.code === item.organ)) fail('UNKNOWN_RESPONSIBLE');
  }
  const used = value.organs.flatMap((item) => [item.source, item.meetings.source, ...item.functions.map((entry) => entry.source)])
    .concat(value.obligations.map((item) => item.source));
  if (used.some((item) => !sources.has(item.code))) fail('UNSOURCED_RULE');
});
export type FrameworkRules = z.infer<typeof frameworkRules>;
export type Framework = { version: number; reference: string; effectiveFrom: string; rules: FrameworkRules };

type Row = RowDataPacket & { version: number; reference: string; effective_from: string; rules: unknown };
export const json = (value: unknown): unknown => typeof value === 'string' ? JSON.parse(value) : value;

export async function findFramework(db: PoolConnection, organisation: string, today: string): Promise<Framework | undefined> {
  const [rows] = await db.execute<Row[]>(
    `SELECT version,reference,effective_from,rules FROM governance_framework
     WHERE organisation_id=? AND effective_from<=? ORDER BY effective_from DESC,version DESC LIMIT 1`,
    [organisation, today],
  );
  const row = rows[0];
  return row && { version: row.version, reference: row.reference, effectiveFrom: row.effective_from,
    rules: frameworkRules.parse(json(row.rules)) };
}

export async function requireFramework(db: PoolConnection, organisation: string, today: string) {
  const framework = await findFramework(db, organisation, today);
  if (!framework) throw new RequestError(409, 'GOVERNANCE_FRAMEWORK_REQUIRED');
  return framework;
}

export function organRule(rules: FrameworkRules, organCode: string) {
  const found = rules.organs.find((item) => item.code === organCode);
  if (!found) throw new RequestError(409, 'GOVERNANCE_RULE_UNKNOWN');
  return found;
}
