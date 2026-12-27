import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { organPermissions, sectionPermissions, statsPermissions } from '../identity/access.ts';
import type { GovernanceConstraint } from '../regulatory.ts';

const code = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
const text = z.strictObject({ fr: z.string().trim().min(1).max(300), ar: z.string().trim().min(1).max(300) });
const count = z.int().min(1).max(100);
const days = z.int().min(0).max(366);
const basis = z.strictObject({ code, article: z.string().trim().min(1).max(60) });
const seat = z.strictObject({ organ: code, function: code });
const fraction = z.strictObject({ num: count, den: count }).refine((value) => value.num <= value.den);
// Who may attribute a function: a collective decision of an organ, or the holder of another function.
const attribution = z.strictObject({ mode: z.enum(['election', 'designation']), organ: code.optional(), officer: seat.optional() })
  .refine((value) => Boolean(value.organ) !== Boolean(value.officer) && (value.mode === 'designation' || Boolean(value.organ)));
export type Attribution = z.infer<typeof attribution>;
const officeFunction = z.strictObject({
  code, label: text, mission: text, seats: count, electedBy: code.optional(), termMonths: z.int().min(1).max(120),
  attributions: z.array(attribution).min(1).max(4).optional(),
  maxConsecutiveTerms: count.optional(), effectWithinDays: days.optional(),
  interimMaxDays: z.int().min(1).max(366).optional(),
  interimBy: z.array(attribution).min(1).max(4).optional(),
  interimFrom: z.array(code).min(1).max(8).optional(),
  eligibility: z.strictObject({
    membership: z.boolean(), categories: z.strictObject({ organ: code, codes: z.array(code).min(1).max(12) }).optional(),
    attestation: z.boolean(), onLoss: z.enum(['review', 'suspend-access']),
  }).optional(),
  // A statutory function never opens identity administration or archive access. Figures and the reading of a
  // section (D-085) are granted only when the statutes say so; their scope is checked with the organ below.
  permissions: z.array(z.strictObject({ permission: z.enum([...organPermissions, ...statsPermissions, 'activities.read']),
    scope: z.enum(['organ', 'organisation']) })).max(12),
  source: basis,
});
export type FunctionRule = z.infer<typeof officeFunction>;
export const meetingRules = z.strictObject({
  ordinaryNoticeDays: days,
  extraordinaryNoticeDays: days,
  noticeFrom: z.enum(['dispatch', 'receipt']).optional(),
  quorum: fraction,
  secondCall: z.strictObject({
    maxDays: days, quorumWaived: z.boolean(), noticeDays: days.optional(), quorum: fraction.optional(),
  }).optional(),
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

// Organs of which an organisation has exactly one instance.
export const singleInstance = (kind: string) => kind === 'assembly' || kind === 'executive';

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
  const organOf = (name: string) => value.organs.find((item) => item.code === name);
  const holds = (target: { organ: string; function: string }) =>
    Boolean(organOf(target.organ)?.functions.some((entry) => entry.code === target.function));
  const sources = new Set(value.sources.map((item) => item.code));
  for (const item of value.organs) {
    if (!unique(item.categories) || !unique(item.functions)) fail('DUPLICATE_CODE');
    if (!holds(item.meetings.chair)) fail('UNKNOWN_CHAIR');
    for (const entry of item.functions) {
      if (entry.electedBy && !organOf(entry.electedBy)) fail('UNKNOWN_ELECTOR');
      if (entry.electedBy && entry.attributions &&
        !entry.attributions.some((way) => way.mode === 'election' && way.organ === entry.electedBy)) fail('CONTRADICTORY_ATTRIBUTION');
      for (const way of [...entry.attributions ?? [], ...entry.interimBy ?? []]) {
        const decider = way.organ ? organOf(way.organ) : undefined;
        if (way.officer ? !holds(way.officer) : !decider) fail('UNKNOWN_ELECTOR');
        // With several instances of a type, only the instance itself can be identified as competent.
        if (decider && decider.code !== item.code && !singleInstance(decider.kind)) fail('AMBIGUOUS_ELECTOR');
        const officerOrgan = way.officer && organOf(way.officer.organ);
        if (officerOrgan && officerOrgan.code !== item.code && !singleInstance(officerOrgan.kind)) fail('AMBIGUOUS_ELECTOR');
      }
      if (entry.interimFrom?.some((name) => !item.functions.some((other) => other.code === name))) fail('UNKNOWN_RESPONSIBLE');
      const categories = entry.eligibility?.categories;
      if (categories) {
        const owner = organOf(categories.organ);
        if (!owner || owner.code !== item.code && !singleInstance(owner.kind) ||
          categories.codes.some((name) => !owner.categories.some((other) => other.code === name))) fail('UNKNOWN_CATEGORY');
      }
      // A section or commission office never carries a right over the whole organisation.
      if (!singleInstance(item.kind) && entry.permissions.some((right) => right.scope !== 'organ')) fail('SCOPE_EXCEEDS_ORGAN');
      // Over one organ, only a section bureau has a perimeter for activities; over the organisation, records are not
      // opened by statutes and figures are.
      for (const right of entry.permissions) {
        const figures = (statsPermissions as readonly string[]).includes(right.permission);
        const section = (sectionPermissions as readonly string[]).includes(right.permission);
        if (!figures && !section) continue;
        if (right.scope === 'organ' ? !section || item.kind !== 'section-bureau' : !figures) fail('SCOPE_UNAVAILABLE');
      }
    }
  }
  for (const item of value.obligations) {
    if (!holds(item.responsible) || !organOf(item.organ)) fail('UNKNOWN_RESPONSIBLE');
  }
  const used = value.organs.flatMap((item) => [item.source, item.meetings.source, ...item.functions.map((entry) => entry.source)])
    .concat(value.obligations.map((item) => item.source));
  if (used.some((item) => !sources.has(item.code))) fail('UNSOURCED_RULE');
});
export type FrameworkRules = z.infer<typeof frameworkRules>;
export type Framework = {
  version: number; reference: string; effectiveFrom: string; digest: string; publicationSequence: number | null;
  constraints: GovernanceConstraint[] | null; rules: FrameworkRules;
};

// Frameworks recorded before attributions were explicit only ever allow what they stated.
export function attributionsOf(rule: FunctionRule): Attribution[] {
  return rule.attributions ?? (rule.electedBy ? [{ mode: 'election', organ: rule.electedBy }] : []);
}

type Row = RowDataPacket & {
  version: number; reference: string; effective_from: string; rules: unknown; digest: string;
  publication_sequence: number | null; constraints_snapshot: unknown;
};
export const json = (value: unknown): unknown => typeof value === 'string' ? JSON.parse(value) : value;
const columns = 'version,reference,effective_from,rules,digest,publication_sequence,constraints_snapshot';
const framework = (row: Row): Framework => ({
  version: row.version, reference: row.reference, effectiveFrom: row.effective_from, digest: row.digest,
  publicationSequence: row.publication_sequence,
  constraints: json(row.constraints_snapshot) as GovernanceConstraint[] | null,
  rules: frameworkRules.parse(json(row.rules)),
});

export async function findFramework(db: PoolConnection, organisation: string, today: string): Promise<Framework | undefined> {
  const [rows] = await db.execute<Row[]>(
    `SELECT ${columns} FROM governance_framework
     WHERE organisation_id=? AND effective_from<=? AND effect_state='effective'
     ORDER BY effective_from DESC,version DESC LIMIT 1`,
    [organisation, today],
  );
  return rows[0] && framework(rows[0]);
}

export async function requireFramework(db: PoolConnection, organisation: string, today: string) {
  const current = await findFramework(db, organisation, today);
  if (!current) throw new RequestError(409, 'GOVERNANCE_FRAMEWORK_REQUIRED');
  return current;
}

export async function frameworkVersion(db: PoolConnection, organisation: string, version: number) {
  const [rows] = await db.execute<Row[]>(
    `SELECT ${columns} FROM governance_framework WHERE organisation_id=? AND version=?`, [organisation, version],
  );
  if (!rows[0]) throw new RequestError(409, 'GOVERNANCE_FRAMEWORK_REQUIRED');
  return framework(rows[0]);
}

export function organRule(rules: FrameworkRules, organCode: string) {
  const found = rules.organs.find((item) => item.code === organCode);
  if (!found) throw new RequestError(409, 'GOVERNANCE_RULE_UNKNOWN');
  return found;
}

export function functionRule(rules: FrameworkRules, organCode: string, functionCode: string) {
  const found = organRule(rules, organCode).functions.find((item) => item.code === functionCode);
  if (!found) throw new RequestError(422, 'GOVERNANCE_RULE_UNKNOWN');
  return found;
}
