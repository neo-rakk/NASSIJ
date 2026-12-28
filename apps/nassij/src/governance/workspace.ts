import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../config.ts';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { coversOrgan, coversPermission, individualActor, liveGrants } from '../identity/access.ts';
import type { Permission } from '../identity/access.ts';
import { civilToday } from '../profile.ts';
import { knownConstraints } from './constraints.ts';
import { compositionIssues } from './composition.ts';
import { dependencyPerimeter, interested } from './dependencies.ts';
import type { DependencyType } from './dependencies.ts';
import { readDossier } from './dossier.ts';
import { eligibilityIssues, exercisable } from './eligibility.ts';
import { attributionsOf, findFramework, frameworkVersion, json } from './framework.ts';
import type { Framework } from './framework.ts';
import { attendanceCount, requireMeeting, reviewReason } from './meetings.ts';
import { personRecords } from './persons.ts';
import type { PersonRecords } from './persons.ts';
import { suspension } from './recount.ts';
import { addMonths, fromSql } from './rules.ts';
import type { Parameter } from './parameters.ts';

type Bilingual = { fr: string; ar: string };
type OfficeRow = RowDataPacket & {
  id: string; organ_id: string; organ_code: string; organ_label: string; person_id: string; person_name: string;
  function_code: string; basis: string; starts_at: string; ends_at: string; ended_at: string | null;
  access_suspended_at: string | null; effect_pending: number;
};
const officeSelect = `SELECT f.id,f.organ_id,o.code AS organ_code,o.label AS organ_label,f.person_id,p.name AS person_name,
  f.function_code,f.basis,f.starts_at,f.ends_at,f.ended_at,f.access_suspended_at,
  f.effect_pending
  FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id JOIN identity_person p ON p.id=f.person_id`;

type ObligationView = {
  id: string; title: Bilingual; source: { citation?: string; article?: string; verification?: string };
  dueAt: string; overdue: boolean; evidenceExpected: string; state: 'pending' | 'done';
  organ: string; organId: string | null; organLabel: string | null; function: string; holder: string | null;
  evidence: string | null;
};
type ObligationRow = RowDataPacket & {
  id: string; title: unknown; source: unknown; due_at: string; evidence_expected: string; state: 'pending' | 'done';
  organ_code: string; organ_id: string | null; organ_label: string | null; function_code: string; holder: string | null;
  evidence_ref: string | null;
};
const obligationSelect = `SELECT b.id,b.title,b.source,b.due_at,b.evidence_expected,b.state,b.organ_code,b.function_code,
  b.organ_id,(SELECT o.label FROM governance_organ o WHERE o.id=b.organ_id) AS organ_label,
  b.evidence_ref,(SELECT GROUP_CONCAT(DISTINCT p.name SEPARATOR ', ') FROM governance_office f
    JOIN identity_person p ON p.id=f.person_id WHERE f.organ_id=b.organ_id AND f.function_code=b.function_code
    AND f.ended_at IS NULL AND f.starts_at<=UTC_TIMESTAMP(3) AND f.ends_at>UTC_TIMESTAMP(3)) AS holder
  FROM governance_obligation b`;

const obligation = (row: ObligationRow): ObligationView => ({
  id: row.id, title: json(row.title) as Bilingual, source: json(row.source) as ObligationView['source'],
  dueAt: row.due_at, overdue: row.state === 'pending' && fromSql(row.due_at) < new Date(),
  evidenceExpected: row.evidence_expected, state: row.state, organ: row.organ_code, function: row.function_code,
  organId: row.organ_id, organLabel: row.organ_label, holder: row.holder, evidence: row.evidence_ref,
});

async function viewer(pool: Pool, session: string | undefined) {
  const actor = await individualActor(pool, session);
  const [organisations] = await pool.query<(RowDataPacket & { id: string })[]>('SELECT id FROM organisation');
  const organisation = organisations[0]?.id;
  if (!organisation) throw new RequestError(409, 'INSTALLATION_REQUIRED');
  const grants = await liveGrants(pool, actor.personId);
  const framework = await transaction(pool, (db) => findFramework(db, organisation, civilToday()));
  return { actor, organisation, framework,
    can: (action: Permission, organ?: string) => coversOrgan(grants, action, organ) };
}

function functionRule(framework: Framework | undefined, organ: string, code: string) {
  return framework?.rules.organs.find((item) => item.code === organ)?.functions.find((item) => item.code === code);
}

// Rules in force, their sources and limits, proposed changes and the history of versions.
export async function ruleRegister(pool: Pool, config: AssociationConfig, session: string | undefined) {
  const { actor, organisation, framework, can } = await viewer(pool, session);
  if (!can('governance.read') && !can('governance.manage')) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const [profiles] = await pool.query<(RowDataPacket & { profile_code: string; profile_version: number })[]>(
    'SELECT profile_code,profile_version FROM organisation');
  const [versions] = await pool.query<(RowDataPacket & {
    version: number; effective_from: string; reference: string; effect_state: string;
  })[]>(
    'SELECT version,effective_from,reference,effect_state FROM governance_framework WHERE organisation_id=? ORDER BY version DESC LIMIT 100',
    [organisation]);
  const [proposals] = await pool.query<(RowDataPacket & {
    id: string; organ_code: string; function_code: string | null; parameter: Parameter; previous_value: string; value: string;
    justification: string; effective_from: string; state: string; proposed_account: string | null; decision: string;
    applied_version: number | null; proposed_at: string; decided_at: string | null;
  })[]>(
    `SELECT p.id,p.organ_code,p.function_code,p.parameter,p.previous_value,p.value,p.justification,p.effective_from,p.state,
       p.proposed_account,p.applied_version,p.proposed_at,p.decided_at,r.text AS decision FROM governance_proposal p
     JOIN governance_resolution r ON r.id=p.resolution_id WHERE p.organisation_id=? ORDER BY p.proposed_at DESC LIMIT 100`,
    [organisation]);
  const [decisions] = await pool.query<(RowDataPacket & { id: string; code: string; text: string })[]>(
    `SELECT r.id,o.code,r.text FROM governance_resolution r JOIN governance_meeting m ON m.id=r.meeting_id
     JOIN governance_organ o ON o.id=m.organ_id WHERE o.organisation_id=? AND r.outcome='adopted'
     AND EXISTS(SELECT 1 FROM governance_minutes x WHERE x.meeting_id=m.id AND x.state='approved')
     AND NOT EXISTS(SELECT 1 FROM governance_invalidation i WHERE i.resolution_id=r.id)
     ORDER BY r.recorded_at DESC LIMIT 200`, [organisation]);
  const assemblies = new Set(framework?.rules.organs.filter((item) => item.kind === 'assembly').map((item) => item.code));
  const context = { profile: profiles[0]!.profile_code, version: profiles[0]!.profile_version };
  return { account: actor.accountId, today: civilToday(), manage: can('governance.manage'), framework, versions, proposals,
    decisions: decisions.filter((item) => assemblies.has(item.code)), constraints: knownConstraints(config, context) };
}

export async function officerWorkspace(pool: Pool, session: string | undefined) {
  const { actor, organisation, framework, can } = await viewer(pool, session);
  const [mine] = await pool.query<OfficeRow[]>(
    officeSelect + ` WHERE f.person_id=? AND o.organisation_id=? ORDER BY f.starts_at`, [actor.personId, organisation],
  );
  const now = new Date();
  const current = mine.filter((row) => !row.ended_at && fromSql(row.starts_at) <= now && fromSql(row.ends_at) > now);
  const [rows] = await pool.query<ObligationRow[]>(
    obligationSelect + ' WHERE b.organisation_id=? ORDER BY b.state,b.due_at,b.id LIMIT 500', [organisation],
  );
  const manager = can('governance.manage');
  // Holding a function opens nothing while its access is suspended; the mandate itself stays listed.
  const active = mine.filter(exercisable);
  const obligations = rows.map(obligation).filter((item) =>
    manager || item.organId !== null && (can('governance.manage', item.organId) ||
      active.some((office) => office.organ_id === item.organId && office.function_code === item.function)));
  // Offices whose holder no longer meets the recorded conditions wait for an explicit human decision.
  const [running] = await pool.query<OfficeRow[]>(
    officeSelect + ` WHERE o.organisation_id=? AND f.ended_at IS NULL AND f.ends_at>UTC_TIMESTAMP(3)`, [organisation],
  );
  const reviews = await transaction(pool, async (db) => {
    const found = [];
    for (const office of running.filter((row) => can('governance.manage', row.organ_id))) {
      const rule = functionRule(framework, office.organ_code, office.function_code);
      if (!rule) continue;
      const organ = { id: office.organ_id, code: office.organ_code };
      if ((await eligibilityIssues(db, organisation, rule, organ, office.person_id)).length) {
        found.push({ id: office.id, organ: office.organ_label, label: rule.label, person: office.person_name,
          suspended: Boolean(office.access_suspended_at) });
      }
    }
    return found;
  });

  // Mandates whose date has come and whose effect nobody has verified yet.
  const awaiting = running.filter((row) => row.effect_pending && fromSql(row.starts_at) <= now &&
    can('governance.manage', row.organ_id) && row.person_id !== actor.personId).map((row) => ({
    id: row.id, organ: row.organ_label, label: functionRule(framework, row.organ_code, row.function_code)?.label,
    person: row.person_name, startsAt: row.starts_at,
  }));
  // Terms of one's own functions, and of those one manages, so that renewals are prepared in time.
  const ending = running.filter((row) => row.person_id === actor.personId || can('governance.manage', row.organ_id))
    .map((row) => ({ organ: row.organ_label, person: row.person_name, endsAt: row.ends_at }));

  // Acts resting on a mandate that was never verified, still to be examined or contested.
  const [open] = await pool.query<(RowDataPacket & {
    office_id: string; subject_type: DependencyType; subject_id: string; finding: string | null; organ_id: string;
    organ_label: string; person_id: string; person_name: string; detail: string | null; detected_at: string;
  })[]>(
    `SELECT d.office_id,d.subject_type,d.subject_id,d.finding,d.detected_at,f.organ_id,o.label AS organ_label,f.person_id,
       p.name AS person_name,CASE d.subject_type
         WHEN 'office' THEN (SELECT CONCAT(x.name,' · ',y.function_code) FROM governance_office y
           JOIN identity_person x ON x.id=y.person_id WHERE y.id=d.subject_id)
         WHEN 'resolution' THEN (SELECT r.text FROM governance_resolution r WHERE r.id=d.subject_id)
         WHEN 'act' THEN (SELECT CONCAT(v.action,' · ',COALESCE(v.reference,'')) FROM governance_evidence v
           WHERE v.id=d.subject_id)
         ELSE d.subject_id END AS detail
     FROM governance_dependency d JOIN governance_office f ON f.id=d.office_id
     JOIN governance_organ o ON o.id=f.organ_id JOIN identity_person p ON p.id=f.person_id
     WHERE o.organisation_id=? AND d.subject_type<>'mandate' AND (d.finding IS NULL OR d.finding='contested')
     ORDER BY d.detected_at,d.office_id,d.subject_type,d.subject_id LIMIT 200`, [organisation],
  );
  // Listed only to whom the command would accept: every perimeter covered, and no interest in the matter.
  const grants = await transaction(pool, (db) => liveGrants(db, actor.personId));
  const dependencies = await transaction(pool, async (db) => {
    const found = [];
    for (const row of open.filter((item) => can('governance.manage', item.organ_id))) {
      const perimeter = await dependencyPerimeter(db, organisation, row, row.subject_type, row.subject_id);
      if (!perimeter.organs.every((organ) => can('governance.manage', organ ?? undefined)) ||
        perimeter.family && !coversPermission(grants, 'family.decide', perimeter.family.scopes) ||
        await interested(db, perimeter, actor)) continue;
      found.push({ officeId: row.office_id, type: row.subject_type, subjectId: row.subject_id,
        contested: row.finding === 'contested', organ: row.organ_label, person: row.person_name, detail: row.detail,
        detectedAt: row.detected_at });
    }
    return found;
  });

  const [meetings] = await pool.query<(RowDataPacket & {
    id: string; organ_id: string; organ_label: string; scheduled_at: string; place: string; state: string;
    quorum_met: number | null;
    elector: string | null; acknowledged_at: string | null; approved: number; draft: number;
  })[]>(
    `SELECT m.id,m.organ_id,o.label AS organ_label,m.scheduled_at,m.place,m.state,m.quorum_met,e.person_id AS elector,e.acknowledged_at,
      EXISTS(SELECT 1 FROM governance_minutes x WHERE x.meeting_id=m.id AND x.state='approved') AS approved,
      EXISTS(SELECT 1 FROM governance_minutes x WHERE x.meeting_id=m.id AND x.state='draft') AS draft
     FROM governance_meeting m JOIN governance_organ o ON o.id=m.organ_id
     LEFT JOIN governance_elector e ON e.meeting_id=m.id AND e.person_id=?
     WHERE o.organisation_id=? AND m.state<>'cancelled' ORDER BY m.scheduled_at DESC LIMIT 300`,
    [actor.personId, organisation],
  );
  const upcoming = meetings.filter((row) => (row.state === 'convened' || row.state === 'open') &&
    (row.elector || can('meeting.manage', row.organ_id)));
  const documents = meetings.filter((row) => row.state === 'closed' && !row.approved).flatMap((row) => {
    const task = row.draft ? can('meeting.certify', row.organ_id) && 'approve' as const
      : can('meeting.manage', row.organ_id) && 'write' as const;
    return task ? [{ meetingId: row.id, organ: row.organ_label, scheduledAt: row.scheduled_at, task }] : [];
  });

  const [handovers] = await pool.query<(RowDataPacket & {
    office_id: string; items: string; received_at: string | null; organ_id: string; function_code: string; person_name: string;
  })[]>(
    `SELECT h.office_id,h.items,h.received_at,f.organ_id,f.function_code,p.name AS person_name
     FROM governance_handover h JOIN governance_office f ON f.id=h.office_id
     JOIN identity_person p ON p.id=f.person_id JOIN governance_organ o ON o.id=f.organ_id
     WHERE o.organisation_id=?`, [organisation],
  );
  const prepared = new Set(handovers.map((row) => row.office_id));
  const toPrepare = mine.filter((row) => (row.ended_at || fromSql(row.ends_at) <= now) && !row.access_suspended_at &&
    !prepared.has(row.id));
  const toReceive = handovers.flatMap((row) => {
    const incoming = active.find((office) => office.organ_id === row.organ_id &&
      office.function_code === row.function_code && office.id !== row.office_id);
    return !row.received_at && incoming
      ? [{ officeId: row.office_id, incomingId: incoming.id, from: row.person_name, items: row.items }] : [];
  });

  // Indicators only: the software never declares an organisation non-compliant.
  const cadence: { organ: string; expected: number; months: number; held: number }[] = [];
  for (const organ of new Map(active.map((office) => [office.organ_id, office])).values()) {
    const rule = framework?.rules.organs.find((item) => item.code === organ.organ_code)?.meetings.cadence;
    if (!rule) continue;
    const since = addMonths(now, -rule.months);
    const held = meetings.filter((row) => row.organ_id === organ.organ_id && row.state === 'closed' && row.quorum_met &&
      fromSql(row.scheduled_at) >= since).length;
    cadence.push({ organ: organ.organ_label, expected: rule.count, months: rule.months, held });
  }
  return {
    offices: current.map((office) => {
      const rule = functionRule(framework, office.organ_code, office.function_code);
      return { id: office.id, organ: office.organ_label, organId: office.organ_id, label: rule?.label,
        mission: rule?.mission, code: office.function_code, endsAt: office.ends_at,
        suspended: Boolean(office.access_suspended_at), pending: Boolean(office.effect_pending) };
    }),
    obligations, reviews, awaiting, ending, dependencies, upcoming, documents, toPrepare: toPrepare.map((row) => ({
      id: row.id, organ: row.organ_label, label: functionRule(framework, row.organ_code, row.function_code)?.label,
      code: row.function_code,
    })), toReceive, cadence, manager, framework: framework && { version: framework.version, reference: framework.reference },
  };
}

export async function organDirectory(pool: Pool, session: string | undefined) {
  const { actor, organisation, framework, can } = await viewer(pool, session);
  const [organs] = await pool.query<(RowDataPacket & { id: string; code: string; label: string; member: number })[]>(
    `SELECT o.id,o.code,o.label,EXISTS(SELECT 1 FROM governance_member m WHERE m.organ_id=o.id AND m.person_id=?
      AND m.ended_at IS NULL) AS member FROM governance_organ o WHERE o.organisation_id=? ORDER BY o.label`,
    [actor.personId, organisation],
  );
  const manager = can('governance.manage');
  const visible = organs.filter((organ) => organ.member || can('governance.read', organ.id) ||
    can('governance.manage', organ.id) || can('meeting.manage', organ.id));
  return { organs: visible, manager, rules: manager ? framework?.rules.organs ?? [] : [] };
}

export async function organDetail(pool: Pool, session: string | undefined, organId: string) {
  const directory = await organDirectory(pool, session);
  const organ = directory.organs.find((item) => item.id === organId);
  if (!organ) throw new RequestError(404, 'NOT_FOUND');
  const { actor, framework, can, organisation } = await viewer(pool, session);
  const [members] = await pool.query<(RowDataPacket & {
    id: string; person_id: string; name: string; category: string; voting: number; starts_at: string; ended_at: string | null;
  })[]>(
    `SELECT m.id,m.person_id,p.name,m.category,m.voting,m.starts_at,m.ended_at FROM governance_member m
     JOIN identity_person p ON p.id=m.person_id WHERE m.organ_id=? ORDER BY m.ended_at IS NOT NULL,p.name`, [organId],
  );
  const [offices] = await pool.query<OfficeRow[]>(
    officeSelect + ' WHERE f.organ_id=? ORDER BY f.ended_at IS NOT NULL,f.starts_at DESC', [organId],
  );
  const [meetings] = await pool.query<(RowDataPacket & {
    id: string; scheduled_at: string; kind: string; state: string; quorum_met: number | null;
  })[]>(
    `SELECT id,scheduled_at,kind,state,quorum_met FROM governance_meeting WHERE organ_id=?
     ORDER BY scheduled_at DESC LIMIT 100`, [organId],
  );
  const rule = framework?.rules.organs.find((item) => item.code === organ.code);
  const [elections] = await pool.query<(RowDataPacket & { id: string; text: string })[]>(
    `SELECT r.id,r.text FROM governance_resolution r JOIN governance_meeting m ON m.id=r.meeting_id
     JOIN governance_organ o ON o.id=m.organ_id WHERE o.organisation_id=? AND r.outcome='adopted'
     AND (r.target_organ_id=? OR r.target_organ_id IS NULL AND r.function_code LIKE CONCAT(?,'.%'))
     ORDER BY r.recorded_at DESC LIMIT 50`, [organisation, organId, organ.code],
  );
  // The offices whose holder may take an individual designation, for the signed-in holder only.
  const deciders = await pool.query<OfficeRow[]>(
    officeSelect + ' WHERE o.organisation_id=? AND f.person_id=?', [organisation, actor.personId],
  ).then(([rows]) => rows.filter(exercisable));
  const now = new Date();
  const vacancies = (rule?.functions ?? []).map((entry) => ({ label: entry.label, missing: entry.seats - offices.filter((office) =>
    office.function_code === entry.code && !office.ended_at && fromSql(office.ends_at) > now).length }))
    .filter((entry) => entry.missing > 0);
  const manage = can('governance.manage', organId);
  const [people] = manage
    ? await pool.query<(RowDataPacket & { id: string; name: string })[]>('SELECT id,name FROM identity_person ORDER BY name LIMIT 500')
    : [[]];
  return { organ, rule, members, offices, meetings, vacancies, elections, deciders, manage,
    composition: rule ? compositionIssues(rule, members) : [],
    convene: can('meeting.manage', organId), people };
}

export async function decisionDossier(pool: Pool, session: string | undefined, meetingId: string, version: number) {
  const { organisation, can } = await viewer(pool, session);
  return transaction(pool, async (db) => {
    const meeting = await requireMeeting(db, organisation, meetingId);
    // The file holds names, attendance and rights: only those who prepare, approve or oversee the organ read it.
    if (!can('meeting.manage', meeting.organ_id) && !can('meeting.certify', meeting.organ_id) &&
      !can('governance.manage', meeting.organ_id) && !can('archives.read')) {
      throw new RequestError(404, 'NOT_FOUND');
    }
    const dossier = await readDossier(db, meetingId, version);
    // Minutes approved before the evidence file existed are reported as such, never rebuilt.
    if (!dossier) throw new RequestError(404, 'DOSSIER_UNAVAILABLE');
    return dossier;
  });
}

// What the responsible people are told when one person may hold two seats of a meeting.
async function irregularities(
  db: PoolConnection, persons: PersonRecords, electors: readonly { person_id: string; voting: number }[],
  resolutions: readonly { id: string; outcome: string }[],
) {
  const voting = electors.filter((entry) => entry.voting);
  const duplicate = new Set(voting.map((entry) => persons.key(entry.person_id))).size < voting.length;
  const suspended: Record<string, 'suspended' | 'confirmed'> = {};
  for (const item of resolutions.filter((entry) => entry.outcome === 'adopted')) {
    const state = await suspension(db, item.id, persons);
    if (state) suspended[item.id] = state.confirmed ? 'confirmed' : 'suspended';
  }
  return { duplicate, suspended };
}

export async function meetingDetail(
  pool: Pool, config: AssociationConfig, session: string | undefined, meetingId: string,
) {
  const { actor, organisation, can } = await viewer(pool, session);
  return transaction(pool, async (db) => {
    const meeting = await requireMeeting(db, organisation, meetingId);
    const [electors] = await db.query<(RowDataPacket & {
      person_id: string; name: string; category: string; voting: number; notice_at: string | null;
      notice_sent_at: string | null; notice_received_at: string | null;
      acknowledged_at: string | null; attendance: 'present' | 'proxy' | 'absent' | null; proxy_holder: string | null;
    })[]>(
      `SELECT e.person_id,p.name,e.category,e.voting,e.notice_at,e.notice_sent_at,e.notice_received_at,e.acknowledged_at,e.attendance,e.proxy_holder
       FROM governance_elector e JOIN identity_person p ON p.id=e.person_id WHERE e.meeting_id=? ORDER BY p.name`,
      [meetingId],
    );
    const manage = can('meeting.manage', meeting.organ_id);
    const record = can('meeting.record', meeting.organ_id);
    const certify = can('meeting.certify', meeting.organ_id);
    const entitled = electors.some((entry) => entry.person_id === actor.personId);
    if (!manage && !record && !certify && !entitled && !can('governance.read', meeting.organ_id) &&
      !can('governance.manage', meeting.organ_id)) throw new RequestError(404, 'NOT_FOUND');
    const [resolutions] = await db.query<(RowDataPacket & {
      id: string; position: number; text: string; method: string; votes_for: number; votes_against: number;
      abstentions: number; outcome: string; elected: unknown;
    })[]>('SELECT * FROM governance_resolution WHERE meeting_id=? ORDER BY position', [meetingId]);
    const [minutes] = await db.query<(RowDataPacket & {
      version: number; body: string; state: 'draft' | 'approved'; digest: string | null; author_account: string;
    })[]>('SELECT version,body,state,digest,author_account FROM governance_minutes WHERE meeting_id=? ORDER BY version DESC', [meetingId]);
    // Drafts are working documents: only those who prepare or approve them read them.
    const readable = minutes.filter((item) => item.state === 'approved' || manage || record || certify);
    const [profile] = await db.query<(RowDataPacket & { profile_code: string; profile_version: number })[]>(
      'SELECT profile_code,profile_version FROM organisation',
    );
    const review = await reviewReason(db, meeting, organisation, civilToday(), knownConstraints(config,
      { profile: profile[0]!.profile_code, version: profile[0]!.profile_version }));
    const framework = await frameworkVersion(db, organisation, meeting.framework_version);
    const [instances] = await db.query<(RowDataPacket & { id: string; code: string; label: string })[]>(
      'SELECT id,code,label FROM governance_organ WHERE organisation_id=? ORDER BY label', [organisation],
    );
    // What this organ may attribute, instance by instance, by the version that the meeting holds.
    const roles = instances.flatMap((instance) => (framework.rules.organs.find((item) => item.code === instance.code)
      ?.functions ?? []).map((item) => ({
      id: instance.code + '.' + item.code + '.' + instance.id, organ: instance.label, label: item.label,
      elect: attributionsOf(item).some((way) => way.mode === 'election' && way.organ === meeting.organ_code),
      designate: attributionsOf(item).some((way) => way.mode === 'designation' && way.organ === meeting.organ_code),
    })));
    const [people] = record
      ? await db.query<(RowDataPacket & { id: string; name: string })[]>('SELECT id,name FROM identity_person ORDER BY name LIMIT 500')
      : [[]];
    const persons = await personRecords(db, organisation);
    return {
      id: meeting.id, organId: meeting.organ_id, kind: meeting.kind, state: meeting.state, scheduledAt: meeting.scheduled_at,
      place: meeting.place, secondCall: Boolean(meeting.previous_id), quorumMet: meeting.quorum_met,
      agenda: json(meeting.agenda) as { title: string; kind: string }[],
      count: attendanceCount(electors, persons), ...await irregularities(db, persons, electors, resolutions), manage, record, certify, entitled, review,
      acknowledged: electors.some((entry) => entry.person_id === actor.personId && entry.acknowledged_at),
      electors: manage || record || certify ? electors : electors.map((entry) => ({ ...entry, acknowledged_at: null, proxy_holder: null })),
      resolutions,
      minutes: readable.map((item) => ({ version: item.version, body: item.body, state: item.state, digest: item.digest,
        own: item.author_account === actor.accountId })),
      functions: roles, people,
    };
  });
}
