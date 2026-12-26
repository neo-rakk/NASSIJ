// Conditions of a function that the recorded data can check; other criteria rest on a referenced attestation.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { revokePersonSessions } from '../identity/access.ts';
import { journalIdentity } from '../identity/context.ts';
import type { Context } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import { targetOrgan } from './context.ts';
import { findFramework } from './framework.ts';
import type { FunctionRule } from './framework.ts';
import { fromSql } from './rules.ts';

type Held = {
  starts_at: string; ends_at: string; ended_at: string | null; access_suspended_at: string | null;
  effect_pending: number;
};

// The mandate in force: its dates cover today and, if it was recorded ahead of them, its effect has been verified.
// Statutory conditions look at it whatever the state of computer access.
export const running = (office: Omit<Held, 'access_suspended_at'>) => !office.ended_at && !office.effect_pending &&
  fromSql(office.starts_at) <= new Date() && fromSql(office.ends_at) > new Date();

// Every operational right drawn from holding a function goes through this test: access must not be suspended either.
export const exercisable = (office: Held) => running(office) && !office.access_suspended_at;

export async function eligibilityIssues(
  db: PoolConnection, organisation: string, rule: FunctionRule, organ: { id: string; code: string }, person: string,
) {
  const issues: ('membership' | 'category')[] = [];
  const conditions = rule.eligibility;
  if (conditions?.membership) {
    const [rows] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM identity_membership WHERE person_id=? AND ended_at IS NULL', [person],
    );
    if (!rows.length) issues.push('membership');
  }
  if (conditions?.categories) {
    const { organ: code, codes } = conditions.categories;
    const owner = code === organ.code ? organ : await targetOrgan(db, organisation, code);
    const [rows] = await db.execute<(RowDataPacket & { category: string })[]>(
      'SELECT category FROM governance_member WHERE organ_id=? AND person_id=? AND ended_at IS NULL', [owner.id, person],
    );
    if (!rows.some((row) => codes.includes(row.category))) issues.push('category');
  }
  return issues;
}

// Suspends the computer access that an office opened. The mandate itself is untouched.
export async function suspendOfficeAccess(db: PoolConnection, office: { id: string; person_id: string }, reference: string) {
  await db.execute(
    'UPDATE governance_office SET access_suspended_at=UTC_TIMESTAMP(3),suspension_reference=? WHERE id=?',
    [reference, office.id],
  );
  const [revoked] = await db.execute<(RowDataPacket & { permission: string; organ_id: string | null })[]>(
    `SELECT g.permission,g.organ_id FROM identity_grant g JOIN governance_office_grant l ON l.grant_id=g.id
     WHERE l.office_id=? AND g.revoked_at IS NULL`, [office.id],
  );
  const [delegates] = await db.execute<(RowDataPacket & { person_id: string })[]>(
    `SELECT g.person_id FROM identity_grant g JOIN governance_office_grant l ON g.parent_id=l.grant_id
     WHERE l.office_id=? AND g.revoked_at IS NULL`, [office.id],
  );
  await db.execute(
    `UPDATE identity_grant g JOIN governance_office_grant l ON l.grant_id=g.id OR l.grant_id=g.parent_id
     SET g.revoked_at=UTC_TIMESTAMP(3) WHERE l.office_id=? AND g.revoked_at IS NULL`, [office.id],
  );
  await revokePersonSessions(db, office.person_id, ...delegates.map((item) => item.person_id));
  return revoked.map((item) => ({ permission: item.permission, organId: item.organ_id }));
}

// Called when a membership or a seat ends: only rules that require it suspend anything automatically.
export async function applyEligibility(
  db: PoolConnection, context: Context, actor: string | undefined, person: string, reference: string,
) {
  const organisation = context.organisationId;
  const framework = await findFramework(db, organisation, civilToday());
  if (!framework) return;
  const [offices] = await db.execute<(RowDataPacket & {
    id: string; person_id: string; organ_id: string; code: string; function_code: string;
  })[]>(
    `SELECT f.id,f.person_id,f.organ_id,o.code,f.function_code FROM governance_office f
     JOIN governance_organ o ON o.id=f.organ_id WHERE f.person_id=? AND o.organisation_id=? AND f.ended_at IS NULL
     AND f.ends_at>UTC_TIMESTAMP(3) AND f.access_suspended_at IS NULL`, [person, organisation],
  );
  for (const office of offices) {
    const rule = framework.rules.organs.find((item) => item.code === office.code)?.functions
      .find((item) => item.code === office.function_code);
    if (rule?.eligibility?.onLoss !== 'suspend-access') continue;
    const issues = await eligibilityIssues(db, organisation, rule, { id: office.organ_id, code: office.code }, person);
    if (!issues.length) continue;
    const revoked = await suspendOfficeAccess(db, office, reference);
    const action = 'governance.office-access-suspended';
    await journalIdentity(db, context, { actor, action, subject: office.id, reference });
    await db.execute(
      `INSERT INTO governance_evidence (organisation_id,subject_id,action,account_id,basis,reference) VALUES (?,?,?,?,?,?)`,
      [organisation, office.id, action, actor ?? null, JSON.stringify({ version: 1, cause: issues,
        frameworkVersion: framework.version, revoked }), reference],
    );
  }
}
