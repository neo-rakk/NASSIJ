// Versioned evidence file of a collective decision. Its digest detects changes; it is not a qualified signature.
import { createHash } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { json } from './framework.ts';
import { canonical } from './rules.ts';

export const dossierFormat = 'nassij.decision-dossier/1';
export const sha256 = (content: string) => createHash('sha256').update(content).digest('hex');

type Row = RowDataPacket & Record<string, unknown>;
const parsed = (row: Row, ...fields: string[]) =>
  Object.fromEntries(Object.entries(row).map(([key, value]) => [key, fields.includes(key) ? json(value) : value]));

// Only totals are kept for votes: nothing links a voter to a ballot.
export async function buildDossier(db: PoolConnection, meetingId: string, version: number, evidenceUpTo?: number) {
  const rows = async (sql: string, ...values: (string | number)[]) => (await db.execute<Row[]>(sql, values))[0];
  const [meeting] = await rows(
    `SELECT m.id,m.organ_id AS organId,o.code AS organCode,o.label AS organLabel,o.organisation_id AS organisationId,
      m.framework_version AS frameworkVersion,m.kind,m.previous_id AS previousId,m.scheduled_at AS scheduledAt,m.place,
      m.agenda,m.rules,m.quorum_met AS quorumMet,m.convened_at AS convenedAt,m.opened_at AS openedAt,
      m.closed_at AS closedAt,m.reference FROM governance_meeting m JOIN governance_organ o ON o.id=m.organ_id
     WHERE m.id=?`, meetingId,
  );
  const [framework] = await rows(
    `SELECT version,reference,effective_from AS effectiveFrom,digest,rules,profile_code AS profileCode,
      profile_version AS profileVersion,publication_sequence AS publicationSequence,constraints_snapshot AS constraints
     FROM governance_framework WHERE organisation_id=? AND version=?`,
    String(meeting!.organisationId), Number(meeting!.frameworkVersion),
  );
  const listed = await rows(
    `SELECT person_id AS personId,category,voting,notice_sent_at AS sentAt,notice_received_at AS receivedAt,
      notice_at AS recordedAt,notice_channel AS channel,notice_ref AS noticeReference,attendance,
      proxy_holder AS proxyHolder,attendance_ref AS attendanceReference,notice_received_channel AS receiptChannel,
      notice_received_ref AS receiptReference,notice_received_recorded_at AS receiptRecordedAt
     FROM governance_elector WHERE meeting_id=? ORDER BY person_id`, meetingId,
  );
  // A receipt completed separately is covered; its absence leaves earlier evidence files unchanged.
  const electors = listed.map((entry) => Object.fromEntries(Object.entries(entry)
    .filter(([key, value]) => !key.startsWith('receipt') || value !== null)));
  const resolutions = await rows(
    `SELECT id,position,text,method,votes_for AS votesFor,votes_against AS votesAgainst,abstentions,
      casting_vote AS castingVote,mode,function_code AS functionCode,target_organ_id AS targetOrganId,tallies,eligibility,
      elected,outcome,recorded_at AS recordedAt FROM governance_resolution WHERE meeting_id=? ORDER BY position`, meetingId,
  );
  const [minutes] = await rows(
    `SELECT version,body,author_account AS authorAccount,approver_account AS approverAccount,approved_at AS approvedAt,
      rectifies_version AS rectifiesVersion,correction_reason AS correctionReason
     FROM governance_minutes WHERE meeting_id=? AND version=?`, meetingId, version,
  );
  const subjects = [meetingId, ...resolutions.map((item) => String(item.id))];
  const marks = subjects.map(() => '?').join(',');
  const [last] = await rows(`SELECT MAX(id) AS id FROM governance_evidence WHERE subject_id IN (${marks})`, ...subjects);
  const upTo = evidenceUpTo ?? Number(last?.id ?? 0);
  const operations = await rows(
    `SELECT id,subject_id AS subjectId,action,account_id AS accountId,basis,reference,recorded_at AS recordedAt
     FROM governance_evidence WHERE subject_id IN (${marks}) AND id<=? ORDER BY id`, ...subjects, upTo,
  );
  const voting = electors.filter((entry) => entry.voting);
  return canonical({
    format: dossierFormat,
    nature: 'Empreinte d’intégrité ; ne constitue pas une signature électronique qualifiée.',
    meeting: parsed(meeting!, 'agenda', 'rules'),
    framework: parsed(framework!, 'rules', 'constraints'),
    electors,
    quorum: {
      electors: voting.length,
      represented: voting.filter((entry) => entry.attendance === 'present' || entry.attendance === 'proxy').length,
      met: meeting!.quorumMet,
    },
    resolutions: resolutions.map((item) => parsed(item, 'tallies', 'elected', 'eligibility')),
    minutes,
    operations: operations.map((item) => parsed(item, 'basis')),
    evidenceUpTo: upTo,
  });
}

export async function readDossier(db: PoolConnection, meetingId: string, version: number) {
  const [rows] = await db.execute<(RowDataPacket & {
    content: string; digest: string; state: string; minutes_digest: string | null; journal: number;
  })[]>(
    `SELECT d.content,d.digest,m.state,m.digest AS minutes_digest,
      EXISTS(SELECT 1 FROM identity_event e WHERE e.subject_id=m.meeting_id AND e.action='governance.minutes-approved'
        AND e.reference=d.digest) AS journal
     FROM governance_dossier d JOIN governance_minutes m ON m.meeting_id=d.meeting_id AND m.version=d.minutes_version
     WHERE d.meeting_id=? AND d.minutes_version=?`, [meetingId, version],
  );
  const stored = rows[0];
  if (!stored) return undefined;
  const { evidenceUpTo } = JSON.parse(stored.content) as { evidenceUpTo: number };
  const intact = sha256(stored.content) === stored.digest && stored.minutes_digest === stored.digest && Boolean(stored.journal);
  // The live records must still say what was approved.
  const consistent = await buildDossier(db, meetingId, version, evidenceUpTo) === stored.content;
  return { format: dossierFormat, digest: stored.digest, intact, consistent, content: stored.content };
}

export type EvidenceStatus = { status: 'verified' | 'reviewed'; digest: string } |
  { status: 'inconsistent' | 'review-required' };

// State of the records at the time of a re-examination. It is never presented as the original evidence.
export async function recordsDigest(db: PoolConnection, meetingId: string) {
  const [rows] = await db.execute<(RowDataPacket & { version: number })[]>(
    "SELECT MAX(version) AS version FROM governance_minutes WHERE meeting_id=? AND state='approved'", [meetingId],
  );
  return sha256(await buildDossier(db, meetingId, rows[0]!.version, 0));
}

// Every approved version of the minutes must still be provable before a decision is acted upon.
export async function decisionEvidence(db: PoolConnection, meetingId: string, resolutionId: string): Promise<EvidenceStatus> {
  const [versions] = await db.execute<(RowDataPacket & { version: number; digest: string })[]>(
    "SELECT version,digest FROM governance_minutes WHERE meeting_id=? AND state='approved' ORDER BY version", [meetingId],
  );
  let missing = 0;
  for (const { version } of versions) {
    const dossier = await readDossier(db, meetingId, version);
    if (!dossier) missing += 1;
    else if (!dossier.intact || !dossier.consistent) return { status: 'inconsistent' };
  }
  if (!missing) return { status: 'verified', digest: versions.at(-1)!.digest };
  // An approval that built a file and no longer has it is a removal, not a historical gap.
  const [built] = await db.execute<(RowDataPacket & { total: number })[]>(
    "SELECT COUNT(*) AS total FROM governance_evidence WHERE subject_id=? AND action='governance.minutes-approval'",
    [meetingId],
  );
  if (Number(built[0]!.total) > versions.length - missing) return { status: 'inconsistent' };
  const [reviews] = await db.execute<(RowDataPacket & { basis: unknown })[]>(
    `SELECT basis FROM governance_evidence WHERE subject_id=? AND action='governance.resolution-reviewed'
     ORDER BY id DESC LIMIT 1`, [resolutionId],
  );
  const reviewed = reviews[0] ? (json(reviews[0].basis) as { recordsDigest: string }).recordsDigest : undefined;
  return reviewed && reviewed === await recordsDigest(db, meetingId)
    ? { status: 'reviewed', digest: reviewed } : { status: 'review-required' };
}

export async function assertDecisionEvidence(db: PoolConnection, meetingId: string, resolutionId: string) {
  const evidence = await decisionEvidence(db, meetingId, resolutionId);
  if (evidence.status === 'inconsistent') throw new RequestError(409, 'DECISION_EVIDENCE_INCONSISTENT');
  if (evidence.status === 'review-required') throw new RequestError(409, 'DECISION_EVIDENCE_MISSING');
  return evidence;
}
