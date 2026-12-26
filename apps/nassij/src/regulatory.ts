import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { profileFeature } from '../../../packages/contracts/src/features.ts';
import { fingerprint, publicationHeader } from './publisher.ts';

export const territories = z.enum(['commune', 'wilaya', 'inter-wilayas', 'national']);
export const purposes = z.enum(['culture', 'social', 'sport', 'other']);
const profileCode = z.string().regex(/^[a-z][a-z-]{2,39}$/);
const document = z.enum(['registration', 'statutes', 'approval']);
const rule = z.strictObject({
  feature: profileFeature,
  effect: z.enum(['required', 'forbidden', 'optional']),
  source: profileCode,
  article: z.string().trim().min(1).max(120),
  proof: z.url({ protocol: /^https$/ }).max(300),
});
// Constraints that a signed publication imposes on an organisation's statutory framework.
const organKind = z.enum(['assembly', 'executive', 'commission', 'section-bureau']);
const fraction = z.strictObject({ num: z.int().min(1).max(100), den: z.int().min(1).max(100) })
  .refine((value) => value.num <= value.den);
const amount = z.int().min(0).max(1200);
const grounding = { code: profileCode, source: profileCode, article: z.string().trim().min(1).max(120),
  proof: z.url({ protocol: /^https$/ }).max(300) };
const local = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
const meetingTarget = { ...grounding, organ: organKind };
const functionTarget = { ...meetingTarget, function: local };
export const governanceConstraint = z.discriminatedUnion('parameter', [
  z.strictObject({ ...meetingTarget, parameter: z.literal('notice-ordinary-days'), min: amount }),
  z.strictObject({ ...meetingTarget, parameter: z.literal('notice-extraordinary-days'), min: amount }),
  z.strictObject({ ...meetingTarget, parameter: z.literal('quorum'), min: fraction }),
  z.strictObject({ ...meetingTarget, parameter: z.literal('second-call-days'), max: amount }),
  z.strictObject({ ...meetingTarget, parameter: z.literal('second-call-quorum-waiver'), forbidden: z.literal(true) }),
  z.strictObject({ ...meetingTarget, parameter: z.literal('proxies'), max: amount }),
  z.strictObject({ ...meetingTarget, parameter: z.literal('casting-vote'), forbidden: z.literal(true) }),
  z.strictObject({ ...meetingTarget, parameter: z.literal('secret-ballot'), required: z.enum(['decision', 'accounts', 'election']) }),
  z.strictObject({ ...meetingTarget, parameter: z.literal('meetings'), min: z.strictObject({ count: amount, months: amount }) }),
  z.strictObject({ ...meetingTarget, parameter: z.literal('category-seats'), category: local, max: amount }),
  z.strictObject({ ...functionTarget, parameter: z.literal('function'), required: z.literal(true) }),
  z.strictObject({ ...functionTarget, parameter: z.literal('term-months'), min: amount.optional(), max: amount.optional() }),
  z.strictObject({ ...functionTarget, parameter: z.literal('seats'), min: amount.optional(), max: amount.optional() }),
  z.strictObject({ ...functionTarget, parameter: z.literal('interim-days'), max: amount }),
  z.strictObject({ ...functionTarget, parameter: z.literal('attribution'), required: z.enum(['election', 'designation']) }),
  z.strictObject({ ...meetingTarget, parameter: z.literal('obligation'), obligation: local, maxDelayDays: amount }),
]);
export type GovernanceConstraint = z.infer<typeof governanceConstraint>;
const source = z.strictObject({ code: profileCode, citation: z.string().min(1).max(160), url: z.url({ protocol: /^https$/ }).max(300) });
const profile = z.strictObject({
  code: profileCode,
  version: z.int().min(1).max(4_294_967_295),
  from: z.iso.date(),
  until: z.iso.date().nullable(),
  evidence: z.url({ protocol: /^https$/ }).max(240),
  nature: z.enum(['association', 'csa-unisport', 'csa-omnisports']),
  territory: territories.nullable(),
  documents: z.array(document).max(3),
  purposes: z.array(purposes).min(1).max(4),
  minDisciplines: z.int().min(0).max(30),
  maxDisciplines: z.int().min(0).max(30),
  rules: z.array(rule).min(1).max(80),
  // Optional so that earlier publications keep their digest; governance needs it in production.
  governance: z.strictObject({ constraints: z.array(governanceConstraint).max(300) }).optional(),
}).superRefine((value, context) => {
  if (value.until && value.until <= value.from || value.minDisciplines > value.maxDisciplines ||
    value.nature === 'association' && value.territory === null) {
    context.addIssue({ code: 'custom', message: 'INVALID_PROFILE_INTERVAL_OR_LIMITS' });
  }
  const effects = new Map<string, string>();
  for (const entry of value.rules) {
    if (effects.has(entry.feature) && effects.get(entry.feature) !== entry.effect) {
      context.addIssue({ code: 'custom', message: 'CONTRADICTORY_PROFILE_RULES' });
    }
    effects.set(entry.feature, entry.effect);
  }
  if (effects.get('disciplines') === 'required' && value.maxDisciplines === 0 ||
    effects.get('disciplines') === 'forbidden' && value.minDisciplines > 0) {
    context.addIssue({ code: 'custom', message: 'CONTRADICTORY_DISCIPLINE_LIMITS' });
  }
});
const schema = z.strictObject({
  ...publicationHeader,
  aud: z.literal('nassij-regulatory-v1'),
  sources: z.array(source).max(1000),
  profiles: z.array(profile).max(500),
}).superRefine((value, context) => {
  const sources = new Set(value.sources.map((entry) => entry.code));
  if (sources.size !== value.sources.length) context.addIssue({ code: 'custom', message: 'DUPLICATE_LEGAL_SOURCE' });
  const versions = new Set<string>();
  const lastByProfile = new Map<string, z.infer<typeof profile>>();
  const ordered = [...value.profiles].sort((a, b) => a.from.localeCompare(b.from));
  for (const entry of ordered) {
    const id = entry.code + ':' + entry.version;
    const last = lastByProfile.get(entry.code);
    if (versions.has(id) || (last && (!last.until || last.until > entry.from)) ||
      [...entry.rules, ...entry.governance?.constraints ?? []].some((item) => !sources.has(item.source))) {
      context.addIssue({ code: 'custom', message: 'AMBIGUOUS_OR_UNSOURCED_PROFILE' });
    }
    versions.add(id);
    lastByProfile.set(entry.code, entry);
  }
});

export function regulatoryPublication(payload: unknown) {
  const parsed = schema.parse(payload);
  const profiles = parsed.profiles.map((entry) => {
    const cited = [...entry.rules, ...entry.governance?.constraints ?? []];
    const snapshot = { ...entry, sources: parsed.sources.filter((item) => cited.some((ref) => ref.source === item.code))
      .sort((a, b) => a.code.localeCompare(b.code)) };
    return { ...snapshot, digest: fingerprint(snapshot) };
  });
  return { sequence: parsed.sequence, digest: fingerprint(parsed), profiles };
}
export type RegulatoryPublication = ReturnType<typeof regulatoryPublication>;

export async function publishProfiles(db: PoolConnection, publication: RegulatoryPublication | undefined) {
  for (const { digest, ...profile } of publication?.profiles ?? []) {
    const [known] = await db.execute<(RowDataPacket & { digest: string; snapshot: unknown })[]>(
      'SELECT digest,snapshot FROM regulatory_snapshot WHERE profile_code=? AND profile_version=?', [profile.code, profile.version],
    );
    if (known[0]) {
      const snapshot = typeof known[0].snapshot === 'string' ? JSON.parse(known[0].snapshot) : known[0].snapshot;
      if (known[0].digest !== digest || fingerprint(snapshot) !== digest) throw new Error('PROFILE_VERSION_IMMUTABLE');
      continue;
    }
    await db.execute('INSERT IGNORE INTO regulatory_profile VALUES (?,?,?)', [profile.code, profile.nature, profile.territory]);
    const [identity] = await db.execute<(RowDataPacket & { nature: string; territory: string | null })[]>(
      'SELECT nature, territory FROM regulatory_profile WHERE code=?', [profile.code],
    );
    if (identity[0]?.nature !== profile.nature || identity[0]?.territory !== profile.territory) {
      throw new Error('PROFILE_IDENTITY_IMMUTABLE');
    }
    const [occupied] = await db.execute<RowDataPacket[]>(
      'SELECT version FROM profile_version WHERE profile_code=? AND version=?', [profile.code, profile.version],
    );
    if (occupied.length) throw new Error('PROFILE_VERSION_RESERVED');
    // Legacy policy storage is preserved. Active production rules are evaluated from the authenticated publication.
    const policy = { capabilities: [], documents: profile.documents, purposes: profile.purposes,
      minDisciplines: profile.minDisciplines, maxDisciplines: profile.maxDisciplines };
    await db.execute('INSERT INTO profile_version VALUES (?,?,?,?,?,?,?)', [
      profile.code, profile.version, profile.from, profile.until, 'qualified', profile.evidence, JSON.stringify(policy),
    ]);
    for (const source of profile.sources) {
      await db.execute('INSERT IGNORE INTO legal_source VALUES (?,?,?)', [source.code, source.citation, source.url]);
      const [current] = await db.execute<(RowDataPacket & { citation: string; official_url: string })[]>(
        'SELECT citation,official_url FROM legal_source WHERE code=?', [source.code],
      );
      if (current[0]?.citation !== source.citation || current[0].official_url !== source.url) {
        throw new Error('LEGAL_SOURCE_ID_IMMUTABLE');
      }
    }
    for (const [index, rule] of profile.rules.entries()) {
      await db.execute('INSERT INTO profile_rule VALUES (?,?,?,?,?,?)',
        [profile.code, profile.version, 'published-' + (index + 1), rule.source, rule.article, 'verified']);
    }
    await db.execute('INSERT INTO regulatory_snapshot VALUES (?,?,?,?)',
      [profile.code, profile.version, digest, JSON.stringify(profile)]);
  }
}
