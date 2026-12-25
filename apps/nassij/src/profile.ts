import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { capabilitySchema, environmentSchema } from '../../../packages/contracts/src/licence-v1.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';

export const territories = z.enum(['commune', 'wilaya', 'inter-wilayas', 'national']);
export const purposes = z.enum(['culture', 'social', 'sport', 'other']);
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
  registration: reference,
  approval: reference.optional(),
  statutes: reference,
  statutesDate: z.iso.date(),
  disciplines: z.array(z.string().trim().min(1).max(80)).max(30)
    .refine((items) => new Set(items.map((item) => item.normalize('NFC').toLowerCase())).size === items.length),
  season: period.optional(),
  fiscalYear: period.optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#14645c'),
  capabilities: z.array(capabilitySchema).max(capabilitySchema.options.length)
    .refine((items) => new Set(items).size === items.length),
  administrator: z.string().trim().min(1).max(120),
  email: z.email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(15).max(128),
  licence: z.string().min(1).max(6000),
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

export function civilToday(instant = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers' }).format(instant);
}

export async function listProfiles(pool: Pool | PoolConnection, today: string, mode: z.infer<typeof environmentSchema>) {
  const [rows] = await pool.execute<ProfileRow[]>(
    `SELECT p.code, p.nature, p.territory, v.version, v.qualification, v.policy,
       (SELECT COUNT(*) FROM profile_rule r WHERE r.profile_code=p.code AND r.profile_version=v.version) AS rule_count,
       (SELECT COUNT(*) FROM profile_rule r WHERE r.profile_code=p.code AND r.profile_version=v.version
        AND r.verification <> ?) AS incomplete_rules
     FROM regulatory_profile p JOIN profile_version v ON v.profile_code=p.code
     WHERE v.effective_from <= ? AND (v.effective_until IS NULL OR v.effective_until > ?)
       AND v.qualification <> ?
     ORDER BY p.code, v.version DESC`,
    [mode === 'recette' ? 'fixture' : 'verified', today, today, mode === 'production' ? 'fixture' : 'qualified'],
  );
  const candidates = new Map<string, { row: ProfileRow; ambiguous: boolean }>();
  for (const row of rows) {
    const candidate = candidates.get(row.code);
    if (!candidate) candidates.set(row.code, { row, ambiguous: false });
    else if (row.qualification !== 'pending') candidate.ambiguous = true;
  }
  const expected = mode === 'recette' ? 'fixture' : 'qualified';
  return [...candidates.values()].map(({ row, ambiguous }) => ({
    code: row.code,
    version: row.version,
    nature: row.nature,
    territory: row.territory,
    available: !ambiguous && row.qualification === expected && row.rule_count > 0 && Number(row.incomplete_rules) === 0,
    policy: policySchema.parse(typeof row.policy === 'string' ? JSON.parse(row.policy) : row.policy),
  }));
}

export function validatePolicy(
  profile: Awaited<ReturnType<typeof listProfiles>>[number],
  input: z.infer<typeof installationInput>,
  rights: readonly z.infer<typeof capabilitySchema>[],
  today: string,
) {
  if (!profile.available) throw new RequestError(422, 'PROFILE_UNQUALIFIED');
  if ((profile.territory !== null && input.territory !== profile.territory) ||
    input.statutesDate > today ||
    profile.policy.purposes && !profile.policy.purposes.includes(input.purpose) ||
    input.disciplines.length < (profile.policy.minDisciplines ?? 0) ||
    input.disciplines.length > (profile.policy.maxDisciplines ?? 30) ||
    profile.policy.documents.some((document) => !input[document])) {
    throw new RequestError(422, 'PROFILE_INCONSISTENT');
  }
  if ((input.season || input.fiscalYear) && !input.capabilities.includes('periods') ||
    input.capabilities.some((value) => !profile.policy.capabilities.includes(value) || !rights.includes(value))) {
    throw new RequestError(422, 'CAPABILITY_UNAVAILABLE');
  }
}
