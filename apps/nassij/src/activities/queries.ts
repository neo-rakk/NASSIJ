import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { individualActor, liveGrants } from '../identity/access.ts';
import type { AssociationConfig } from '../config.ts';
import { hasFeature, installedEdition, journalIdentity, requireSecurityContext } from '../identity/context.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';
import { openOffers, publicOfferColumns } from './public.ts';
import type { PublicOfferRow } from './public.ts';
import { conditionList, documentList, fieldList, isSportsClub, json, registrationFeature, seatsTaken, unmetCriteria } from './rules.ts';
import type { GroupCriteria } from './rules.ts';
import { holderOf } from '../identity/nin.ts';
import { mask, open } from '../identity/nin-vault.ts';

type Named = { id: string; label: string };
type Row = RowDataPacket & Record<string, string | number | null>;
const rows = async (db: PoolConnection, sql: string, values: (string | number)[] = []) =>
  (await db.execute<Row[]>(sql, values))[0];

async function organisation(db: PoolConnection) {
  const [current] = await rows(db, 'SELECT id,profile_code FROM organisation');
  if (!current) throw new RequestError(409, 'INSTALLATION_REQUIRED');
  return { id: String(current.id), club: isSportsClub(String(current.profile_code)) };
}

export async function publicOffers(pool: Pool, config: AssociationConfig, id?: string) {
  return transaction(pool, async (db) => {
    const today = civilToday();
    const { rights } = await installedEdition(db, config);
    if (!hasFeature(rights, 'ED-022')) return [];
    const [offers] = await db.execute<PublicOfferRow[]>('SELECT ' + publicOfferColumns + openOffers + ` AND (kind='membership' OR ?)
      AND (kind<>'grade-exam' OR ?) AND ${id ? 'id=?' : "(audience_kind IS NULL OR audience_kind<>'invited')"}
      ORDER BY closes_on,title_fr LIMIT 100`,
      [today, today, hasFeature(rights, 'ED-053') ? 1 : 0, hasFeature(rights, 'ED-030') ? 1 : 0, ...(id ? [id] : [])]);
    const list = [];
    for (const offer of offers) {
      const full = offer.capacity !== null && await seatsTaken(db, offer.id) >= offer.capacity;
      list.push({ ...offer, full, fields: fieldList.parse(json(offer.fields)), documents: documentList.parse(json(offer.documents)) });
    }
    return list;
  });
}
export type PublicOffer = Awaited<ReturnType<typeof publicOffers>>[number];

// The sections a right held over their bureau reaches. An organ that follows no section reaches nothing.
export async function sectionScope(db: PoolConnection, grants: Awaited<ReturnType<typeof liveGrants>>, permission: string) {
  const organs = grants.filter((grant) => grant.permission === permission && grant.family_id === null && grant.organ_id)
    .map((grant) => String(grant.organ_id));
  if (!organs.length) return [];
  const found = await rows(db, `SELECT DISTINCT section_id FROM governance_organ WHERE section_id IS NOT NULL
    AND id IN (${organs.map(() => '?').join(',')})`, organs);
  return found.map((row) => String(row.section_id));
}

async function staff(db: PoolConnection, session: string | undefined) {
  const actor = await individualActor(db, session);
  const grants = await liveGrants(db, actor.personId);
  const holds = (permission: string) => grants.some((grant) => grant.permission === permission &&
    grant.family_id === null && grant.organ_id === null);
  return { ...actor, manage: holds('activities.manage'), decide: holds('registration.decide'),
    invite: holds('people.manage'),
    read: holds('activities.read'), readSections: await sectionScope(db, grants, 'activities.read') };
}

const groupList = `SELECT g.id,g.label,g.season,g.level,g.min_age,g.max_age,g.capacity,g.archived_at,s.label AS section,
  g.age_rule,g.required_discipline,g.required_grade,g.members_required,g.enrolment_required,g.required_category,g.required_level,
  g.required_conditions,g.section_id,
  (SELECT COUNT(*) FROM activity_assignment a WHERE a.group_id=g.id AND a.role='member' AND a.ended_at IS NULL) AS members
  FROM activity_group g JOIN activity_section s ON s.id=g.section_id`;

export async function activityHome(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await staff(db, session);
    const org = await organisation(db);
    // Without a mandate, only the groups one coaches and those of the sections whose bureau one reads are listed.
    const inSections = actor.readSections.length ? ` OR g.section_id IN (${actor.readSections.map(() => '?').join(',')})` : '';
    const own = actor.manage || actor.decide || actor.read ? '' : ` AND (g.id IN (SELECT group_id FROM activity_assignment
      WHERE person_id=? AND role='coach' AND ended_at IS NULL)${inSections})`;
    const groups = await rows(db, groupList + ' WHERE s.organisation_id=?' + own + ' ORDER BY g.archived_at,s.label,g.season,g.label LIMIT 300',
      own ? [org.id, actor.personId, ...actor.readSections] : [org.id]);
    if (own && !groups.length) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const sections = actor.manage ? await rows(db,
      'SELECT id,label,discipline FROM activity_section WHERE organisation_id=? AND archived_at IS NULL ORDER BY label', [org.id]) : [];
    return { actor, club: org.club, groups, sections };
  });
}

export async function resourceDesk(
  pool: Pool, session: string | undefined, config: AssociationConfig, period: { from: string; to: string } | undefined,
) {
  return transaction(pool, async (db) => {
    const actor = await staff(db, session);
    if (!actor.manage) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const { rights } = await installedEdition(db, config);
    if (!hasFeature(rights, 'ED-026')) throw new RequestError(403, 'PRO_FEATURE_REQUIRED');
    const org = await organisation(db);
    const resources = await rows(db,
      'SELECT id,label FROM activity_resource WHERE organisation_id=? AND archived_at IS NULL ORDER BY label', [org.id]);
    const closures = await rows(db,
      `SELECT c.resource_id,c.starts_at,c.ends_at,c.reference FROM activity_resource_closure c
       JOIN activity_resource r ON r.id=c.resource_id WHERE r.organisation_id=? AND c.ends_at>UTC_TIMESTAMP(3)
       ORDER BY c.starts_at LIMIT 500`, [org.id]);
    const free = period ? (await rows(db,
      `SELECT r.label FROM activity_resource r WHERE r.organisation_id=? AND r.archived_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM activity_resource_closure c WHERE c.resource_id=r.id AND c.starts_at<? AND c.ends_at>?)
       AND NOT EXISTS (SELECT 1 FROM activity_session x WHERE x.place=r.label AND x.cancelled_at IS NULL
         AND x.starts_at<? AND x.ends_at>?) ORDER BY r.label`,
      [org.id, period.to, period.from, period.to, period.from])).map((row) => String(row.label)) : undefined;
    return { resources, closures, free };
  });
}

export async function batchDesk(pool: Pool, session: string | undefined, config: AssociationConfig) {
  return transaction(pool, async (db) => {
    const actor = await staff(db, session);
    if (!actor.manage) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const { rights } = await installedEdition(db, config);
    if (!hasFeature(rights, 'ED-012')) throw new RequestError(403, 'PRO_FEATURE_REQUIRED');
    const org = await organisation(db);
    const groups = await rows(db, groupList + ' WHERE s.organisation_id=? AND g.archived_at IS NULL ORDER BY s.label,g.label', [org.id]);
    const batches = await rows(db,
      `SELECT b.id,b.run_on,b.reference,b.executed_at,b.moved,b.refused,b.failure,s.label AS source,d.label AS target
       FROM activity_batch b JOIN activity_group s ON s.id=b.source_group_id JOIN activity_group d ON d.id=b.target_group_id
       WHERE b.organisation_id=? AND b.cancelled_at IS NULL ORDER BY b.executed_at IS NOT NULL,b.run_on DESC LIMIT 50`, [org.id]);
    return { groups, batches };
  });
}

// Who may put a record on the public site sees the way to it on the record.
const isPublisher = async (db: PoolConnection, person: string) =>
  (await liveGrants(db, person)).some((grant) => grant.permission === 'site.publish' && !grant.family_id && !grant.organ_id);

export async function groupDetail(pool: Pool, session: string | undefined, group: string, config: AssociationConfig) {
  return transaction(pool, async (db) => {
    const actor = await staff(db, session);
    const org = await organisation(db);
    const [detail] = await rows(db, groupList + ' WHERE g.id=? AND s.organisation_id=?', [group, org.id]);
    if (!detail) throw new RequestError(404, 'NOT_FOUND');
    const assignments = await rows(db,
      `SELECT a.id,a.person_id,a.role,a.starts_at,a.ended_at,p.name FROM activity_assignment a
       JOIN identity_person p ON p.id=a.person_id WHERE a.group_id=? ORDER BY a.ended_at IS NOT NULL,a.role,p.name LIMIT 500`, [group]);
    const coach = assignments.some((item) => item.person_id === actor.personId && item.role === 'coach' && !item.ended_at);
    // Replacing a coach opens the group for that session only.
    const substituting = (await rows(db,
      `SELECT u.session_id FROM activity_session_substitute u JOIN activity_session x ON x.id=u.session_id
       WHERE u.person_id=? AND x.group_id=? AND x.cancelled_at IS NULL AND x.ends_at>UTC_TIMESTAMP(3)-INTERVAL 7 DAY`,
      [actor.personId, group])).map((row) => String(row.session_id));
    if (!actor.manage && !actor.read && !coach && !substituting.length && !actor.readSections.includes(String(detail.section_id))) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const sessions = await rows(db,
      `SELECT x.id,x.starts_at,x.ends_at,x.place,x.cancelled_at,l.offer_id,o.title_fr,o.title_ar,
         DATE(x.starts_at+INTERVAL 1 HOUR) AS civil_start,DATE(x.ends_at+INTERVAL 1 HOUR) AS civil_end,x.starts_at<=UTC_TIMESTAMP(3) AS started,
         (SELECT COUNT(*) FROM activity_attendance t WHERE t.session_id=x.id AND t.status='present') AS present,
         (SELECT COUNT(*) FROM activity_attendance t WHERE t.session_id=x.id) AS recorded
       FROM activity_session x LEFT JOIN activity_session_offer l ON l.session_id=x.id LEFT JOIN activity_offer o ON o.id=l.offer_id
       WHERE x.group_id=? AND x.starts_at>UTC_TIMESTAMP(3)-INTERVAL 60 DAY
       ORDER BY x.starts_at LIMIT 120`, [group]);
    const attendance = await rows(db,
      `SELECT t.session_id,t.person_id,t.status,p.name FROM activity_attendance t JOIN activity_session x ON x.id=t.session_id
       JOIN identity_person p ON p.id=t.person_id
       WHERE x.group_id=?`, [group]);
    const persons = actor.manage ? await rows(db,
      'SELECT id,name AS label FROM identity_person WHERE organisation_id=? ORDER BY name LIMIT 1000', [org.id]) : [];
    const groups = actor.manage ? await rows(db, groupList + ' WHERE s.organisation_id=? AND g.archived_at IS NULL ORDER BY s.label,g.label', [org.id]) : [];
    const club = org.club;
    // Members who no longer meet a criterion are shown to the manager; nobody is removed automatically.
    const unmet: Record<string, string[]> = {};
    for (const item of assignments) {
      // Criteria and roll calls stay with those who act on the group: reading it gives the roster and the totals.
      if ((actor.manage || coach) && item.role === 'member' && !item.ended_at) {
        unmet[String(item.person_id)] = await unmetCriteria(db, detail as unknown as GroupCriteria, String(item.person_id));
      }
    }
    const qualifications = actor.manage ? await rows(db,
      `SELECT q.id,q.kind,q.label,q.valid_until,p.name FROM activity_qualification q JOIN identity_person p ON p.id=q.person_id
       WHERE p.organisation_id=? AND q.withdrawn_at IS NULL ORDER BY p.name,q.kind,q.label LIMIT 500`, [org.id]) : [];
    const { rights, edition } = await installedEdition(db, config);
    const campaignBinding=hasFeature(rights,'ED-025')&&hasFeature(rights,'ED-053');
    const neutral=!detail.members_required&&!detail.enrolment_required&&detail.capacity===null&&detail.min_age===null&&detail.max_age===null&&
      !detail.required_grade&&!detail.required_category&&!detail.required_level&&!conditionList(detail.required_conditions).length;
    const campaigns=actor.manage&&campaignBinding?await rows(db,`SELECT o.id,o.title_fr,o.title_ar,b.starts_on,b.ends_on FROM activity_offer o
      JOIN ticket_policy b ON b.offer_id=o.id WHERE o.organisation_id=? AND o.kind<>'membership' AND o.state<>'draft'
      AND b.cancelled_at IS NULL AND (o.group_id=? OR (? AND o.group_id IS NULL)) ORDER BY o.title_fr`,[org.id,group,neutral?1:0]):[];
    const linked=[...new Set(sessions.flatMap(s=>s.offer_id?[String(s.offer_id)]:[]))];
    const campaignParticipants=(actor.manage||coach)&&linked.length?await rows(db,`SELECT DISTINCT a.offer_id,a.person_id,p.name
      FROM registration_application a JOIN identity_person p ON p.id=a.person_id
      WHERE a.state='confirmed' AND p.organisation_id=? AND a.offer_id IN (${linked.map(()=>'?').join(',')}) ORDER BY p.name`,[org.id,...linked]):[];
    return { publisher: await isPublisher(db, actor.personId), actor, coach, club, edition, campaignBinding,campaigns,campaignParticipants,advancedPlanning: hasFeature(rights, 'ED-026'), group: detail, conditions: conditionList(detail.required_conditions), unmet, qualifications,
      assignments, sessions, substituting,
      attendance: actor.manage || coach ? attendance : attendance.filter((row) => substituting.includes(String(row.session_id))), persons: persons as unknown as Named[], groups };
  });
}

export async function offerAdmin(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await staff(db, session);
    if (!actor.manage) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const org = await organisation(db);
    const offers = await rows(db,
      `SELECT o.id,o.kind,o.title_fr,o.title_ar,o.opens_on,o.closes_on,o.capacity,o.state,o.audience_kind,
         (SELECT COUNT(*) FROM registration_application a WHERE a.offer_id=o.id) AS applications
       FROM activity_offer o WHERE o.organisation_id=? ORDER BY o.created_at DESC LIMIT 200`, [org.id]);
    const groups = await rows(db, groupList + ' WHERE s.organisation_id=? AND g.archived_at IS NULL ORDER BY s.label,g.label', [org.id]);
    const { rights, edition } = await installedEdition(db, config);
    const sections = await rows(db, 'SELECT id,label FROM activity_section WHERE organisation_id=? AND archived_at IS NULL ORDER BY label', [org.id]);
    return { publisher: await isPublisher(db, actor.personId), club: org.club, offers, groups, sections, edition, activityRegistration: hasFeature(rights, 'ED-053') };
  });
}

// Closed files whose pieces have passed the duration decided for their category.
export const retentionDue = (db: PoolConnection, organisation: string) => rows(db,
  `SELECT a.id,a.applicant_name,a.state,c.closed_at,COUNT(*) AS pieces FROM registration_application a
   JOIN activity_offer o ON o.id=a.offer_id
   JOIN (SELECT application_id,state,MAX(occurred_at) AS closed_at FROM registration_event GROUP BY application_id,state) c
     ON c.application_id=a.id AND c.state=a.state
   JOIN registration_document d ON d.application_id=a.id AND d.purged_at IS NULL
   JOIN document_retention r ON r.organisation_id=o.organisation_id AND r.category=d.category
   WHERE o.organisation_id=? AND a.state IN ('rejected','withdrawn') AND c.closed_at<=UTC_TIMESTAMP(3)-INTERVAL r.days DAY
   GROUP BY a.id,a.applicant_name,a.state,c.closed_at ORDER BY c.closed_at LIMIT 100`, [organisation]);

export async function applicationQueue(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await staff(db, session);
    if (!actor.decide) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const org = await organisation(db);
    const files = await rows(db,
      `SELECT a.id,a.applicant_name,a.state,a.submitted_at,o.title_fr,o.title_ar FROM registration_application a
       JOIN activity_offer o ON o.id=a.offer_id WHERE o.organisation_id=?
       ORDER BY FIELD(a.state,'submitted','accepted','needs-info','waitlisted','confirmed','rejected','withdrawn'),a.submitted_at
       LIMIT 300`, [org.id]);
    // Closed files holding pieces that have passed the duration decided for their category. Purging stays a human act.
    const rules = await rows(db,
      "SELECT category,days,reference FROM document_retention WHERE organisation_id=? AND category IN ('identity','medical','authorization','other') ORDER BY category", [org.id]);
    const due = rules.length ? await retentionDue(db, org.id) : [];
    // A piece whose content no longer matches its recorded fingerprint, for instance after a faulty restoration.
    const [altered] = await rows(db,
      `SELECT COUNT(*) AS total FROM registration_document WHERE purged_at IS NULL
       AND (LENGTH(content)<>size OR SHA2(content,256)<>sha256)`);
    return { files, due, rules, manage: actor.manage, altered: Number(altered!.total) };
  });
}

// Reading a file or a piece is sensitive: who, which one and when are kept.
async function logAccess(db: PoolConnection, config: AssociationConfig, account: string, action: string, subject: string) {
  await journalIdentity(db, await requireSecurityContext(db, config), { actor: account, action, subject });
}

// Numbers are only ever shown masked, with the record that already holds the applicant's.
async function fileNumbers(db: PoolConnection, config: AssociationConfig, organisation: string, application: string) {
  const sealed = await rows(db,
    'SELECT subject,key_id,sealed FROM registration_identifier WHERE application_id=? ORDER BY subject', [application]);
  const keys = config.ninKeys;
  const numbers: { subject: 'applicant' | 'representative'; masked: string; holder?: string }[] = [];
  for (const row of sealed) {
    const subject = row.subject === 'representative' ? 'representative' : 'applicant';
    if (!keys?.keys.has(String(row.key_id))) {
      numbers.push({ subject, masked: '' });
      continue;
    }
    const nin = open(keys, String(row.key_id), row.sealed as Buffer, application + ':' + subject);
    const holder = subject === 'applicant' ? await holderOf(db, keys, organisation, nin) : undefined;
    const [named] = holder ? await rows(db, 'SELECT name FROM identity_person WHERE id=?', [holder]) : [];
    numbers.push({ subject, masked: mask(nin), ...(named ? { holder: String(named.name) } : {}) });
  }
  return numbers;
}

export async function applicationDetail(pool: Pool, config: AssociationConfig, session: string | undefined,
  application: string) {
  return transaction(pool, async (db) => {
    const actor = await staff(db, session);
    if (!actor.decide) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const org = await organisation(db);
    const [file] = await rows(db,
      `SELECT a.id,a.state,a.applicant_name,a.birth_date,a.representative_name,a.representative_relation,a.answers,
         a.person_id,a.decision_reference,a.payment_reference,a.representation_verified_at,h.email,h.phone,o.kind,o.title_fr,o.title_ar,o.fields,
         o.documents,o.members_only,o.fee_required,o.renewal
       FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id
       JOIN registration_household h ON h.id=a.household_id WHERE a.id=? AND o.organisation_id=?`, [application, org.id]);
    if (!file) throw new RequestError(404, 'NOT_FOUND');
    await logAccess(db, config, actor.accountId, 'application.file-read', application);
    const identifiers = await fileNumbers(db, config, org.id, application);
    const documents = await rows(db,
      'SELECT id,code,mime,size,uploaded_at,purged_at FROM registration_document WHERE application_id=? ORDER BY uploaded_at',
      [application]);
    const events = await rows(db,
      'SELECT state,message,occurred_at FROM registration_event WHERE application_id=? ORDER BY id', [application]);
    const { rights } = await installedEdition(db, config);
    const canProcess = hasFeature(rights, registrationFeature(String(file.kind))) &&
      (file.kind !== 'grade-exam' || hasFeature(rights, 'ED-030'));
    const persons = canProcess ? await rows(db, file.person_id
      ? 'SELECT id,name AS label FROM identity_person WHERE organisation_id=? AND id=?'
      : 'SELECT id,name AS label FROM identity_person WHERE organisation_id=? ORDER BY name LIMIT 1000',
    file.person_id ? [org.id, String(file.person_id)] : [org.id]) : [];
    const claims=await rows(db,`SELECT c.id,c.state,c.requested_at,c.reference,p.name,requester.name AS requester_name
      FROM registration_claim c JOIN identity_person p ON p.id=c.person_id JOIN identity_person requester ON requester.id=c.requester_person_id WHERE c.application_id=? ORDER BY c.requested_at DESC`,[application]);
    let participantAccount: 'none' | 'pending' | 'active' | 'unavailable' = 'none';
    if (file.person_id && file.kind !== 'membership') {
      const [existing] = await rows(db,
        `SELECT a.enabled,a.password_hash,a.role,c.participant_application_id,
         c.invitation_digest IS NOT NULL AS has_invitation,r.account_id AS recovery
         FROM account_person ap JOIN account a ON a.id=ap.account_id
         LEFT JOIN identity_credential c ON c.account_id=a.id LEFT JOIN identity_recovery r ON r.account_id=a.id
         WHERE ap.person_id=?`, [String(file.person_id)]);
      if (existing) {
        participantAccount = Number(existing.enabled) ? 'active' : existing.password_hash === 'pending-enrolment' && existing.role === 'individual'
          && Number(existing.has_invitation) && existing.participant_application_id === application && !existing.recovery
          ? 'pending' : 'unavailable';
      }
    }
    return { club: org.club, file, canProcess, canInvite: actor.invite, participantAccount, claims, identifiers, documents, events, persons: persons as unknown as Named[],
      answers: json(file.answers) as Record<string, string>, fields: fieldList.parse(json(file.fields)),
      pieces: documentList.parse(json(file.documents)) };
  });
}

export async function applicationDocument(pool: Pool, config: AssociationConfig, session: string | undefined,
  document: string) {
  return transaction(pool, async (db) => {
    const actor = await staff(db, session);
    if (!actor.decide) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const org = await organisation(db);
    const [found] = await db.execute<(RowDataPacket & { code: string; mime: string; content: Buffer })[]>(
      `SELECT d.code,d.mime,d.content FROM registration_document d JOIN registration_application a ON a.id=d.application_id
       JOIN activity_offer o ON o.id=a.offer_id WHERE d.purged_at IS NULL AND d.id=? AND o.organisation_id=?`, [document, org.id]);
    if (!found[0]) throw new RequestError(404, 'NOT_FOUND');
    await logAccess(db, config, actor.accountId, 'application.document-read', document);
    return found[0];
  });
}

export async function gradeAdmin(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await staff(db, session);
    if (!actor.manage) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const org = await organisation(db);
    if (!org.club) throw new RequestError(409, 'PROFILE_ACTIVITY_FORBIDDEN');
    const grades = await rows(db,
      `SELECT g.id,g.discipline,g.grade,g.awarded_on,g.authority,g.withdrawn_at,p.name FROM activity_grade g
       JOIN identity_person p ON p.id=g.person_id WHERE p.organisation_id=? ORDER BY g.awarded_on DESC LIMIT 300`, [org.id]);
    const persons = await rows(db,
      'SELECT id,name AS label FROM identity_person WHERE organisation_id=? ORDER BY name LIMIT 1000', [org.id]);
    return { grades, persons: persons as unknown as Named[] };
  });
}

// An individual (member or external participant) sees only their own schedule and that of people
// they may currently represent or consult. A confirmed campaign is not a group assignment.
export async function myActivities(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const [self] = await rows(db, 'SELECT id,name FROM identity_person WHERE id=?', [actor.personId]);
    const members = await authorisedFamilyMembers(db, actor.personId);
    const people = [{ id: actor.personId, name: String(self?.name ?? '') },
      ...members.filter((person) => person.canRepresent || person.canConsult)
        .map((person) => ({ id: person.id, name: person.name }))];
    const result = [];
    for (const person of people) {
      const groups = await rows(db,
        `SELECT g.id,g.label,g.season,a.role,s.label AS section FROM activity_assignment a
         JOIN activity_group g ON g.id=a.group_id JOIN activity_section s ON s.id=g.section_id
         WHERE a.person_id=? AND a.ended_at IS NULL ORDER BY s.label,g.label`, [person.id]);
      const sessions = await rows(db,
        `SELECT x.starts_at,x.ends_at,x.place,x.cancelled_at,g.label,o.title_fr,o.title_ar,b.cancelled_at AS event_cancelled_at
         FROM activity_session x JOIN activity_group g ON g.id=x.group_id
         LEFT JOIN activity_session_offer l ON l.session_id=x.id LEFT JOIN activity_offer o ON o.id=l.offer_id
         LEFT JOIN ticket_policy b ON b.offer_id=o.id
         WHERE x.ends_at>UTC_TIMESTAMP(3) AND (
           EXISTS(SELECT 1 FROM activity_assignment a WHERE a.group_id=g.id AND a.person_id=? AND a.ended_at IS NULL
             AND (l.session_id IS NULL OR a.role='coach'))
           OR EXISTS(SELECT 1 FROM registration_application a WHERE a.offer_id=l.offer_id AND a.person_id=? AND a.state='confirmed')
         ) ORDER BY x.starts_at,x.id LIMIT 20`, [person.id,person.id]);
      const applications=await rows(db,
        `SELECT a.id,a.state,a.submitted_at,o.kind,o.title_fr,o.title_ar,b.starts_on,b.ends_on,b.cancelled_at,
          b.venue_fr,b.venue_ar,b.formula_fr,b.formula_ar
         FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id
         LEFT JOIN ticket_policy b ON b.offer_id=o.id
         WHERE a.person_id=? AND o.kind<>'membership' ORDER BY a.submitted_at DESC,a.id LIMIT 200`,[person.id]);
      const attendance=await rows(db,
        `SELECT x.starts_at,x.place,g.label,o.title_fr,o.title_ar,a.status,x.cancelled_at,b.cancelled_at AS event_cancelled_at
         FROM activity_attendance a JOIN activity_session x ON x.id=a.session_id JOIN activity_group g ON g.id=x.group_id
         LEFT JOIN activity_session_offer l ON l.session_id=x.id LEFT JOIN activity_offer o ON o.id=l.offer_id
         LEFT JOIN ticket_policy b ON b.offer_id=o.id
         WHERE a.person_id=? ORDER BY x.starts_at DESC,x.id LIMIT 100`,[person.id]);
      const entries=await rows(db,
        `SELECT o.title_fr,o.title_ar,e.entered_at,b.cancelled_at FROM ticket_event_entry e
         JOIN activity_offer o ON o.id=e.offer_id JOIN ticket_policy b ON b.offer_id=o.id
         WHERE e.person_id=? ORDER BY e.entered_at DESC,e.offer_id,e.slot_key LIMIT 100`,[person.id]);
      const [presence] = await rows(db,
        `SELECT COUNT(*) AS recorded, SUM(status='present') AS present FROM activity_attendance WHERE person_id=?`, [person.id]);
      const grades = await rows(db,
        `SELECT discipline,grade,awarded_on,authority FROM activity_grade WHERE person_id=? AND withdrawn_at IS NULL
         ORDER BY awarded_on DESC`, [person.id]);
      result.push({ ...person, groups, sessions, applications, attendance, entries, grades,
        recorded: Number(presence?.recorded ?? 0), present: Number(presence?.present ?? 0) });
    }
    return result;
  });
}
