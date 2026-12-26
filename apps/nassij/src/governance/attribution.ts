// What a mandate must satisfy to be recorded, and to satisfy again on the day it takes effect.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { admissionBlock } from '../identity/civil.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { organInstances } from './context.ts';
import { assertReviewed } from './dependencies.ts';
import type { Operation, Organ } from './context.ts';
import { assertDecisionEvidence } from './dossier.ts';
import { eligibilityIssues, exercisable, running } from './eligibility.ts';
import { attributionsOf, frameworkVersion, functionRule, json } from './framework.ts';
import { personRecords } from './persons.ts';
import { assertCountStands } from './recount.ts';
import type { Framework, FunctionRule } from './framework.ts';
import { addDays, addMonths, canonical, civilDate, fromSql } from './rules.ts';

const id = z.uuid();

type Attribution = {
  personId: string; basis: 'existing' | 'election' | 'designation' | 'interim' | 'replacement';
  startsAt: string; endsAt: string; replacesId?: string | undefined; resolutionId?: string | undefined;
  decidedByOfficeId?: string | undefined; eligibilityReference?: string | undefined; reviewReference?: string | undefined;
};
// The mandate already recorded, when it is examined again: it never conflicts with itself.
type Recorded = { officeId: string; frameworkVersion: number; reviewReference: string | undefined };
type OrganRecord = Organ & { created_at: string };

export type Office = RowDataPacket & {
  id: string; organ_id: string; person_id: string; function_code: string; framework_version: number;
  starts_at: string; ends_at: string; ended_at: string | null; end_reason: string | null; access_suspended_at: string | null;
  effect_pending: number; effect_permissions: unknown; resolution_id: string | null;
  decision_office_id: string | null; replaces_id: string | null; eligibility_reference: string | null;
  review_reference: string | null; basis: Attribution['basis'];
};

export async function requireOffice(db: PoolConnection, organisation: string, office: string) {
  const [rows] = await db.execute<(Office & { organ_code: string })[]>(
    `SELECT f.*,o.code AS organ_code FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id
     WHERE f.id=? AND o.organisation_id=? FOR UPDATE`, [office, organisation],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

const waysOf = (basis: Attribution['basis'], rule: FunctionRule) =>
  basis === 'interim' ? rule.interimBy ?? [] : attributionsOf(rule);

async function changedSince(
  operation: Operation, version: number, basis: Attribution['basis'], organ: Organ, rule: FunctionRule, current: Framework,
) {
  if (version === current.version) return false;
  const then = await frameworkVersion(operation.db, operation.context.organisationId, version);
  return canonical(waysOf(basis, functionRule(then.rules, organ.code, rule.code))) !== canonical(waysOf(basis, rule));
}

// When the mandate was first recorded, which is when an individual designation was taken.
async function recordedAt(operation: Operation, officeId: string) {
  const [rows] = await operation.db.execute<(RowDataPacket & { occurred_at: string })[]>(
    `SELECT occurred_at FROM identity_event WHERE subject_id=? AND action='governance.office-recorded'
     ORDER BY id LIMIT 1`, [officeId],
  );
  if (!rows[0]) throw new RequestError(409, 'DECISION_EVIDENCE_MISSING');
  return rows[0].occurred_at;
}

// A later adopted decision on a single seat replaces the earlier one.
async function assertNotSuperseded(operation: Operation, organ: Organ, rule: FunctionRule, since: string) {
  if (rule.seats !== 1) return;
  const { db, context } = operation;
  const single = (await organInstances(db, context.organisationId, organ.code)).length === 1;
  const [later] = await db.execute<RowDataPacket[]>(
    `SELECT r.id FROM governance_resolution r WHERE (r.target_organ_id=? OR r.target_organ_id IS NULL AND ?=1)
     AND r.function_code=? AND r.outcome='adopted' AND r.recorded_at>?
     AND NOT EXISTS(SELECT 1 FROM governance_invalidation i WHERE i.resolution_id=r.id)`,
    [organ.id, single ? 1 : 0, organ.code + '.' + rule.code, since],
  );
  if (later.length) throw new RequestError(409, 'DECISION_SUPERSEDED');
}

// The collective decision must be final, competent for this very instance, unused and not superseded.
async function requireDecision(
  operation: Operation, command: Attribution, organ: Organ, rule: FunctionRule, framework: Framework, recorded?: Recorded,
) {
  const { db, context } = operation;
  const [rows] = await db.execute<(RowDataPacket & {
    elected: unknown; function_code: string | null; mode: 'election' | 'designation' | null; target_organ_id: string | null;
    meeting_id: string; meeting_organ: string; meeting_code: string; framework_version: number; closed_at: string;
    state: string; quorum_met: number; recorded_at: string; invalid: number; approved: number;
  })[]>(
    `SELECT r.elected,r.function_code,r.mode,r.target_organ_id,r.recorded_at,m.id AS meeting_id,m.organ_id AS meeting_organ,
       o.code AS meeting_code,m.framework_version,m.closed_at,m.state,m.quorum_met,
       EXISTS(SELECT 1 FROM governance_invalidation i WHERE i.resolution_id=r.id) AS invalid,
       EXISTS(SELECT 1 FROM governance_minutes x WHERE x.meeting_id=m.id AND x.state='approved') AS approved
     FROM governance_resolution r JOIN governance_meeting m ON m.id=r.meeting_id
     JOIN governance_organ o ON o.id=m.organ_id WHERE r.id=? AND r.outcome='adopted' AND o.organisation_id=? FOR UPDATE`,
    [command.resolutionId!, context.organisationId],
  );
  const decision = rows[0];
  const elected = z.array(id).safeParse(json(decision?.elected ?? null));
  if (!decision || decision.function_code !== organ.code + '.' + rule.code || !elected.success ||
    !elected.data.includes(command.personId)) throw new RequestError(409, 'ELECTION_MISMATCH');
  // Resolutions recorded before instances were stored only identify an organ that has a single instance.
  const target = decision.target_organ_id ??
    ((await organInstances(db, context.organisationId, organ.code)).length === 1 ? organ.id : null);
  if (target !== organ.id) throw new RequestError(409, 'ELECTION_MISMATCH');
  const mode = decision.mode ?? 'election';
  const competent = (ways: ReturnType<typeof attributionsOf>) => ways.some((way) => way.mode === mode &&
    way.organ === decision.meeting_code && (decision.meeting_code !== organ.code || decision.meeting_organ === organ.id));
  if ((command.basis === 'election' || command.basis === 'designation') && command.basis !== mode) {
    throw new RequestError(409, 'ATTRIBUTION_MODE_FORBIDDEN');
  }
  if (!competent(waysOf(command.basis, rule))) throw new RequestError(409, 'ORGAN_NOT_COMPETENT');
  if (decision.invalid || decision.state !== 'closed' || !decision.quorum_met || !decision.approved) {
    throw new RequestError(409, 'DECISION_NOT_FINAL');
  }
  // A change of competence or mode since the decision requires an explicit, recorded re-examination.
  if (!command.reviewReference &&
    await changedSince(operation, decision.framework_version, command.basis, organ, rule, framework)) {
    throw new RequestError(409, 'GOVERNANCE_REVIEW_REQUIRED');
  }
  const decided = civilDate(fromSql(decision.closed_at));
  const starts = new Date(command.startsAt);
  const latest = rule.effectWithinDays === undefined ? addMonths(fromSql(decision.closed_at), rule.termMonths)
    : addDays(fromSql(decision.closed_at), rule.effectWithinDays);
  if (civilDate(starts) < decided || civilDate(starts) > civilDate(latest)) {
    throw new RequestError(409, 'DECISION_DATE_MISMATCH');
  }
  const [uses] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM governance_office WHERE resolution_id=? AND person_id=? AND id<>?
     AND (end_reason IS NULL OR end_reason<>'error')`,
    [command.resolutionId!, command.personId, recorded?.officeId ?? ''],
  );
  if (uses.length) throw new RequestError(409, 'DECISION_ALREADY_USED');
  await assertNotSuperseded(operation, organ, rule, decision.recorded_at);
  await assertReviewed(db, 'resolution', command.resolutionId!);
  await assertCountStands(db, context.organisationId, command.resolutionId!);
  return { decided, meetingId: decision.meeting_id };
}

// An individual designation is taken by the holder of the competent office, in the right instance. Competence is
// judged at the date of the designation; on the day of effect, the function must still be attributed that way.
async function requireDecider(
  operation: Operation, command: Attribution, organ: Organ, rule: FunctionRule, recorded?: Recorded,
) {
  const { db, context, actor } = operation;
  const office = await requireOffice(db, context.organisationId, command.decidedByOfficeId!);
  if (command.basis === 'election') throw new RequestError(409, 'ATTRIBUTION_MODE_FORBIDDEN');
  const competent = waysOf(command.basis, rule).some((way) => way.mode === 'designation' &&
    way.officer?.organ === office.organ_code && way.officer.function === office.function_code &&
    (office.organ_code !== organ.code || office.organ_id === organ.id));
  const persons = await personRecords(db, context.organisationId);
  // Nobody designates themselves, under another record either.
  if (!competent || persons.concerns(command.personId, office.person_id)) {
    throw new RequestError(409, 'ORGAN_NOT_COMPETENT');
  }
  if (!recorded) {
    if (!exercisable(office) || actor && actor.personId !== office.person_id) {
      throw new RequestError(409, 'ORGAN_NOT_COMPETENT');
    }
  } else {
    const since = await recordedAt(operation, recorded.officeId);
    const taken = fromSql(since);
    // A decider whose mandate was later ended in the normal course keeps what was validly decided before.
    if (office.effect_pending || office.end_reason === 'error' || fromSql(office.starts_at) > taken ||
      fromSql(office.ends_at) <= taken || office.ended_at && fromSql(office.ended_at) < taken) {
      throw new RequestError(409, 'ORGAN_NOT_COMPETENT');
    }
    if (office.resolution_id) {
      const [invalid] = await db.execute<RowDataPacket[]>(
        'SELECT resolution_id FROM governance_invalidation WHERE resolution_id=?', [office.resolution_id],
      );
      if (invalid.length) throw new RequestError(409, 'ORGAN_NOT_COMPETENT');
    }
    await assertNotSuperseded(operation, organ, rule, since);
  }
  operation.note(office.id);
}

async function assertSeats(
  db: PoolConnection, organisation: string, command: Attribution, organ: Organ, rule: FunctionRule, recorded?: Recorded,
) {
  const persons = await personRecords(db, organisation);
  const own = (row: Office) => persons.key(row.person_id) === persons.key(command.personId);
  const [rows] = await db.execute<Office[]>(
    `SELECT * FROM governance_office WHERE organ_id=? AND function_code=?
     AND id<>? AND (end_reason IS NULL OR end_reason<>'error') ORDER BY starts_at`,
    [organ.id, rule.code, recorded?.officeId ?? ''],
  );
  const starts = new Date(command.startsAt);
  const ends = new Date(command.endsAt);
  const overlapping = rows.filter((row) => fromSql(row.starts_at) < ends && (row.ended_at
    // Ending and replacing on the same civil day is a succession, not an overlap.
    ? civilDate(starts) < civilDate(fromSql(row.ended_at)) : fromSql(row.ends_at) > starts));
  if (overlapping.length >= rule.seats || overlapping.some(own)) throw new RequestError(409, 'SEATS_FILLED');
  if (!rule.maxConsecutiveTerms || command.basis === 'interim') return;
  let from = starts;
  let consecutive = 0;
  // Examined again, a mandate is only counted against the ones that precede it.
  const earlier = rows.filter((item) => own(item) && item.basis !== 'interim' &&
    (!recorded || fromSql(item.starts_at) < starts));
  for (const row of earlier.reverse()) {
    if (addDays(fromSql(row.ended_at ?? row.ends_at), 1) < from) break;
    consecutive += 1;
    from = fromSql(row.starts_at);
  }
  if (consecutive >= rule.maxConsecutiveTerms) throw new RequestError(409, 'TERM_LIMIT');
}

async function assertSubstitution(
  operation: Operation, command: Attribution, organ: Organ, rule: FunctionRule, recorded?: Recorded,
) {
  const { db, context } = operation;
  const previous = await requireOffice(db, context.organisationId, command.replacesId!);
  if (previous.organ_id !== organ.id || previous.function_code !== rule.code || !previous.ended_at ||
    !['resignation', 'revocation', 'vacancy'].includes(previous.end_reason ?? '')) {
    throw new RequestError(409, 'VACANCY_REQUIRED');
  }
  const vacant = fromSql(previous.ended_at);
  const limit = command.basis === 'replacement' ? fromSql(previous.ends_at)
    : rule.interimMaxDays ? addDays(vacant, rule.interimMaxDays) : undefined;
  if (!limit) throw new RequestError(422, 'GOVERNANCE_RULE_UNKNOWN');
  if (new Date(command.endsAt) > limit) throw new RequestError(422, 'TERM_EXCEEDED');
  if (civilDate(new Date(command.startsAt)) < civilDate(vacant)) throw new RequestError(422, 'INVALID_DATE_RANGE');
  if (command.basis === 'replacement') {
    const [filled] = await db.execute<RowDataPacket[]>(
      `SELECT id FROM governance_office WHERE replaces_id=? AND basis='replacement' AND id<>?
       AND (end_reason IS NULL OR end_reason<>'error')`, [previous.id, recorded?.officeId ?? ''],
    );
    if (filled.length) throw new RequestError(409, 'VACANCY_FILLED');
  }
  if (command.basis === 'interim' && rule.interimFrom) {
    const [held] = await db.execute<Office[]>(
      'SELECT * FROM governance_office WHERE organ_id=? AND person_id=? AND ended_at IS NULL', [organ.id, command.personId],
    );
    if (!held.some((office) => running(office) && rule.interimFrom!.includes(office.function_code))) {
      throw new RequestError(409, 'NOT_ELIGIBLE');
    }
  }
  return vacant;
}

// A mandate that predates the application is recorded from its proof; it is never a way to create a new one.
function assertHistorical(command: Attribution, organ: OrganRecord) {
  const starts = new Date(command.startsAt);
  if (command.resolutionId || command.decidedByOfficeId || command.replacesId) throw new RequestError(422, 'INVALID_INPUT');
  if (starts >= fromSql(organ.created_at) || new Date(command.endsAt) <= new Date()) {
    throw new RequestError(409, 'HISTORICAL_OFFICE_REQUIRED');
  }
}

export async function assertAttribution(
  operation: Operation, command: Attribution, organ: OrganRecord, rule: FunctionRule, framework: Framework,
  recorded?: Recorded,
) {
  const { db, context } = operation;
  const [member] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM governance_member WHERE organ_id=? AND person_id=? AND ended_at IS NULL', [organ.id, command.personId],
  );
  if (!member.length) throw new RequestError(409, 'MEMBER_REQUIRED');
  const starts = new Date(command.startsAt);
  const ends = new Date(command.endsAt);
  if (ends <= starts) throw new RequestError(422, 'INVALID_DATE_RANGE');
  if (ends > addMonths(starts, rule.termMonths)) throw new RequestError(422, 'TERM_EXCEEDED');
  const substitute = command.basis === 'interim' || command.basis === 'replacement';
  if (substitute !== Boolean(command.replacesId)) throw new RequestError(422, 'INVALID_INPUT');
  // A further change of the ways of attributing the function since the recording needs its own re-examination.
  if (recorded && !recorded.reviewReference &&
    await changedSince(operation, recorded.frameworkVersion, command.basis, organ, rule, framework)) {
    throw new RequestError(409, 'GOVERNANCE_REVIEW_REQUIRED');
  }

  let decided: string | undefined;
  let meetingId: string | undefined;
  if (command.basis === 'existing') {
    assertHistorical(command, organ);
  } else {
    // A new attribution waits until a dispute over the holder's identification is settled.
    const blocked = await admissionBlock(db, context.organisationId, command.personId);
    if (blocked) throw new RequestError(409, blocked);
    if ((command.basis === 'election' || command.basis === 'designation') &&
      !attributionsOf(rule).some((way) => way.mode === command.basis)) {
      throw new RequestError(409, 'ATTRIBUTION_MODE_FORBIDDEN');
    }
    const vacant = command.replacesId
      ? await assertSubstitution(operation, command, organ, rule, recorded) : undefined;
    if (Boolean(command.resolutionId) === Boolean(command.decidedByOfficeId)) {
      throw new RequestError(409, 'DECISION_REQUIRED');
    }
    if (command.resolutionId) {
      ({ decided, meetingId } = await requireDecision(operation, command, organ, rule, framework, recorded));
    }
    else await requireDecider(operation, command, organ, rule, recorded);
    // A decision taken before a seat became vacant cannot fill it.
    if (vacant && decided && decided < civilDate(vacant)) throw new RequestError(409, 'DECISION_DATE_MISMATCH');
    if ((await eligibilityIssues(db, context.organisationId, rule, organ, command.personId)).length ||
      rule.eligibility?.attestation && !command.eligibilityReference) throw new RequestError(409, 'NOT_ELIGIBLE');
  }
  await assertSeats(db, context.organisationId, command, organ, rule, recorded);
  // Last gate before the decision produces an act: its evidence is still there and unchanged.
  return meetingId ? await assertDecisionEvidence(db, meetingId, command.resolutionId!) : undefined;
}
