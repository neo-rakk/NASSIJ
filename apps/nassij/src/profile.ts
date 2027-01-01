import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { capabilitySchema, environmentSchema } from '../../../packages/contracts/src/licence-v1.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';

import { purposes, territories } from './regulatory.ts';
import type { RegulatoryPublication } from './regulatory.ts';
export { purposes, territories };
const reference = z.string().trim().min(1).max(100);
const period = z.strictObject({
  start: z.iso.date(),
  end: z.iso.date(),
}).refine(({ start, end }) => end >= start);

export const installationInput = z.strictObject({
  profile: z.string().regex(/^[a-z][a-z-]{2,39}$/),
  territory: territories,
  purpose: purposes,
  statutoryObject: z.string().trim().min(1).max(300),
  legalName: z.string().trim().min(1).max(160),
  seat: z.string().trim().min(1).max(240),
  registration: reference.optional(),
  approval: reference.optional(),
  statutes: reference.optional(),
  statutesDate: z.iso.date().optional(),
  // A structure still being constituted: it has no proof to give yet, and does nothing until it records them.
  preparing: z.literal(true).optional(),
  disciplines: z.array(z.string().trim().min(1).max(80)).max(30)
    .refine((items) => new Set(items.map((item) => item.normalize('NFC').toLowerCase())).size === items.length),
  season: period.optional(),
  fiscalYear: period.optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#14645c'),
  capabilities: z.array(capabilitySchema).max(capabilitySchema.options.length)
    .refine((items) => new Set(items).size === items.length).default([]),
  administrator: z.string().trim().min(1).max(120),
  email: z.email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(15).max(128),
  licence: z.string().min(1).max(6000),
  // Present when an organisation already in activity takes over: its installation founds and elects nothing.
  takeover: z.strictObject({ foundedOn: z.iso.date(), approvedOn: z.iso.date().optional(),
    operatingFrom: z.iso.date() }).optional(),
});
const policySchema = z.strictObject({
  capabilities: z.array(capabilitySchema),
  documents: z.array(z.enum(['registration', 'statutes', 'approval'])),
  purposes: z.array(purposes).optional(),
  minDisciplines: z.number().int().nonnegative().max(30).optional(),
  maxDisciplines: z.number().int().nonnegative().max(30).optional(),
}).refine((policy) => (policy.maxDisciplines ?? 30) >= (policy.minDisciplines ?? 0));

type ProfileRow = RowDataPacket & {
  code: string;
  nature: 'association' | 'csa-unisport' | 'csa-omnisports';
  territory: z.infer<typeof territories> | null;
  version: number;
  qualification: 'pending' | 'qualified' | 'fixture';
  rule_count: number;
  incomplete_rules: number;
  policy: unknown;
};

export const constitutionInput = z.strictObject({
  registration: reference,
  approval: reference.optional(),
  statutes: reference,
  statutesDate: z.iso.date(),
  confirmation: z.literal('yes'),
});

export function civilToday(instant = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers' }).format(instant);
}

type FeatureRule = RegulatoryPublication['profiles'][number]['rules'][number];
type Profile = {
  code: string;
  version: number;
  nature: ProfileRow['nature'];
  territory: ProfileRow['territory'];
  available: boolean;
  policy: z.infer<typeof policySchema>;
  rules?: FeatureRule[];
};

export async function listProfiles(
  pool: Pool | PoolConnection, today: string, mode: z.infer<typeof environmentSchema>, publication?: RegulatoryPublication,
): Promise<Profile[]> {
  if (mode === 'production') {
    const [catalogue] = await pool.query<(RowDataPacket & Pick<ProfileRow, 'code' | 'nature' | 'territory'>)[]>(
      'SELECT code, nature, territory FROM regulatory_profile ORDER BY code',
    );
    const active = new Map(publication?.profiles.filter((item) =>
      item.from <= today && (!item.until || today < item.until)).map((item) => [item.code, item]));
    return catalogue.map((row) => {
      const approved = active.get(row.code);
      return {
        ...row, version: approved?.version ?? 0, available: approved !== undefined &&
          approved.nature === row.nature && approved.territory === row.territory,
        policy: approved ? {
          capabilities: [], documents: approved.documents, purposes: approved.purposes,
          minDisciplines: approved.minDisciplines, maxDisciplines: approved.maxDisciplines,
        } : { capabilities: [], documents: [] },
        rules: approved?.rules,
      };
    });
  }
  const [rows] = await pool.execute<ProfileRow[]>(
    `SELECT p.code, p.nature, p.territory, v.version, v.qualification, v.policy,
       (SELECT COUNT(*) FROM profile_rule r WHERE r.profile_code=p.code AND r.profile_version=v.version) AS rule_count,
       (SELECT COUNT(*) FROM profile_rule r WHERE r.profile_code=p.code AND r.profile_version=v.version
        AND r.verification <> 'fixture') AS incomplete_rules
     FROM regulatory_profile p JOIN profile_version v ON v.profile_code=p.code
     WHERE v.effective_from <= ? AND (v.effective_until IS NULL OR v.effective_until > ?)
       AND v.qualification <> 'qualified'
     ORDER BY p.code, v.version DESC`,
    [today, today],
  );
  const candidates = new Map<string, { row: ProfileRow; ambiguous: boolean }>();
  for (const row of rows) {
    const candidate = candidates.get(row.code);
    if (!candidate) candidates.set(row.code, { row, ambiguous: false });
    else if (row.qualification !== 'pending') candidate.ambiguous = true;
  }
  return [...candidates.values()].map(({ row, ambiguous }) => ({
    code: row.code,
    version: row.version,
    nature: row.nature,
    territory: row.territory,
    available: !ambiguous && row.qualification === 'fixture' && row.rule_count > 0 && Number(row.incomplete_rules) === 0,
    policy: policySchema.parse(typeof row.policy === 'string' ? JSON.parse(row.policy) : row.policy),
  }));
}

export function validatePolicy(profile: Profile, input: Omit<z.infer<typeof installationInput>, 'licence' | 'password'>, today: string) {
  if (!profile.available) throw new RequestError(422, 'PROFILE_UNQUALIFIED');
  const proofs = [input.registration, input.statutes, input.statutesDate];
  if (input.preparing ? [...proofs, input.approval, input.takeover].some(Boolean) : !proofs.every(Boolean)) {
    throw new RequestError(422, 'PROFILE_INCONSISTENT');
  }
  if ((profile.territory !== null && input.territory !== profile.territory) ||
    (input.statutesDate ?? today) > today ||
    profile.policy.purposes && !profile.policy.purposes.includes(input.purpose) ||
    input.disciplines.length < (profile.policy.minDisciplines ?? 0) ||
    input.disciplines.length > (profile.policy.maxDisciplines ?? 30) ||
    !input.preparing && profile.policy.documents.some((document) => !input[document])) {
    throw new RequestError(422, 'PROFILE_INCONSISTENT');
  }
  const rules = new Map(profile.rules?.map((rule) => [rule.feature, rule.effect]));
  const seasonRule = rules.get('seasons') ?? (profile.policy.capabilities.includes('periods') ? 'optional' : 'forbidden');
  const fiscalRule = rules.get('fiscal-periods') ?? 'optional';
  const disciplineRule = rules.get('disciplines') ?? 'optional';
  for (const [effect, present] of [
    [seasonRule, Boolean(input.season)], [fiscalRule, Boolean(input.fiscalYear)],
    [disciplineRule, input.disciplines.length > 0],
  ] as const) {
    if (effect === 'forbidden' && present) throw new RequestError(422, 'PROFILE_FEATURE_FORBIDDEN');
    if (effect === 'required' && !present) throw new RequestError(422, 'PROFILE_FEATURE_REQUIRED');
  }
}
