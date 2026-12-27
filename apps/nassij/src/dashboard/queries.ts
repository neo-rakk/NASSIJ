// What a person in charge has to follow. Read only: every list is computed from the records and limited to their rights.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { retentionDue, sectionScope } from '../activities/queries.ts';
import type { AssociationConfig } from '../config.ts';
import { readSetting } from '../configuration/settings.ts';
import { governanceAgenda } from '../governance/agenda.ts';
import { individualActor, liveGrants } from '../identity/access.ts';
import { civilToday } from '../profile.ts';
import { financeAggregates, membershipAggregates, sectionAggregates } from './aggregates.ts';
import { contestedIdentities, financeIndicators, membershipIndicators, pendingFamilyRequests, sectionIndicators }
  from './indicators.ts';

type Row = RowDataPacket & Record<string, string | number | null>;
// Lists are short; the total of what matches is kept so that nothing looks complete when it is cut.
const shown = 8;
const bounded = (rows: Row[]) => ({ rows, total: Number(rows[0]?.total ?? 0) });

async function followUp(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    const holds = (permission: string) => grants.some((grant) => grant.permission === permission &&
      grant.family_id === null && grant.organ_id === null);
    const manage = holds('activities.manage');
    const rows = async (sql: string, values: (string | number)[]) => (await db.execute<Row[]>(sql, values))[0];
    const list = async (sql: string, values: (string | number)[]) => bounded(await rows(sql + ' LIMIT ' + shown, values));
    const [org] = await rows('SELECT id FROM organisation', []);
    const organisation = String(org!.id);
    const lead = (await readSetting(db, config, organisation, 'reminder-lead-days')).value;
    const today = civilToday();
    const horizon = new Date(Date.parse(today) + lead * 86_400_000).toISOString().slice(0, 10);

    // A coach follows their own groups; an activity manager follows them all.
    const coached = await rows(`SELECT 1 FROM activity_assignment WHERE person_id=? AND role='coach' AND ended_at IS NULL LIMIT 1`,
      [actor.personId]);
    const mine = manage ? '' : ` AND g.id IN (SELECT group_id FROM activity_assignment
      WHERE person_id=? AND role='coach' AND ended_at IS NULL)`;
    const scope = manage ? [organisation] : [organisation, actor.personId];
    const sessions = `SELECT x.id,x.group_id,x.starts_at,x.place,g.label,COUNT(*) OVER() AS total FROM activity_session x
      JOIN activity_group g ON g.id=x.group_id JOIN activity_section s ON s.id=g.section_id
      WHERE s.organisation_id=? AND g.archived_at IS NULL AND x.cancelled_at IS NULL` + mine;
    const activity = manage || coached.length ? {
      upcoming: await list(sessions + ` AND x.ends_at>UTC_TIMESTAMP(3) AND x.starts_at<UTC_TIMESTAMP(3)+INTERVAL 7 DAY
        ORDER BY x.starts_at`, scope),
      // Held in the last 30 days with members at the time, and no roll call at all.
      unrecorded: await list(sessions + ` AND x.ends_at<=UTC_TIMESTAMP(3) AND x.starts_at>UTC_TIMESTAMP(3)-INTERVAL 30 DAY
        AND EXISTS(SELECT 1 FROM activity_assignment a WHERE a.group_id=g.id AND a.role='member' AND a.starts_at<=x.starts_at
          AND (a.ended_at IS NULL OR a.ended_at>=x.starts_at))
        AND NOT EXISTS(SELECT 1 FROM activity_attendance t WHERE t.session_id=x.id)
        ORDER BY x.starts_at`, scope),
    } : undefined;

    // An expired or expiring qualification counts until a later one of the same kind and label is recorded.
    const management = manage ? {
      renewals: await list(`SELECT q.id,q.label,q.valid_until,p.name,COUNT(*) OVER() AS total FROM activity_qualification q
        JOIN identity_person p ON p.id=q.person_id WHERE p.organisation_id=? AND q.withdrawn_at IS NULL AND q.valid_until<=?
        AND NOT EXISTS(SELECT 1 FROM activity_qualification n WHERE n.person_id=q.person_id AND n.kind=q.kind AND n.label=q.label
          AND n.withdrawn_at IS NULL AND (n.valid_until IS NULL OR n.valid_until>q.valid_until))
        ORDER BY q.valid_until,p.name`, [organisation, horizon]),
      closing: await list(`SELECT id,title_fr,title_ar,closes_on,COUNT(*) OVER() AS total FROM activity_offer
        WHERE organisation_id=? AND state='published' AND closes_on BETWEEN ? AND ? ORDER BY closes_on`,
        [organisation, today, horizon]),
    } : undefined;

    const applications = holds('registration.decide') ? {
      states: await rows(`SELECT a.state,COUNT(*) AS total FROM registration_application a
        JOIN activity_offer o ON o.id=a.offer_id WHERE o.organisation_id=?
        AND a.state IN ('submitted','needs-info','accepted','waitlisted') GROUP BY a.state`, [organisation]),
      // The queue lists these files and purging stays a human act.
      retention: (await retentionDue(db, organisation)).length,
    } : undefined;

    // Figures of the business engines, each under the right that already opens the matching screen. Without it, a
    // statistics right gives the same figures with small groups withheld (D-085).
    const detail = {
      books: holds('finance.read') || holds('finance.record') || holds('finance.approve'),
      members: holds('members.read') || holds('membership.manage') || holds('people.manage'),
      sections: manage || holds('activities.read'),
    };
    // Held over a section bureau only, the same rights give that section alone.
    const readable = detail.sections ? [] : await sectionScope(db, grants, 'activities.read');
    const counted = holds('activities.stats') ? [] : await sectionScope(db, grants, 'activities.stats');
    const books = detail.books ? await financeIndicators(db, organisation)
      : holds('finance.stats') ? await financeAggregates(db, organisation) : undefined;
    const registry = {
      members: detail.members ? await membershipIndicators(db, organisation)
        : holds('members.stats') ? await membershipAggregates(db, organisation) : undefined,
      familyRequests: holds('family.decide') ? await pendingFamilyRequests(db, organisation) : undefined,
      contested: holds('people.manage') ? await contestedIdentities(db, organisation) : undefined,
    };
    let sections = detail.sections ? await sectionIndicators(db, organisation)
      : holds('activities.stats') ? await sectionAggregates(db, organisation) : undefined;
    if (!detail.sections && (readable.length || counted.length)) {
      const full = readable.length ? (await sectionIndicators(db, organisation)).filter((line) => readable.includes(line.id)) : [];
      const masked = sections?.filter((line) => !readable.includes(line.id)) ??
        (counted.length ? (await sectionAggregates(db, organisation)).filter((line) => counted.includes(line.id) &&
          !readable.includes(line.id)) : []);
      sections = [...full, ...masked];
      detail.sections = !masked.length;
    }

    return {
      today, lead, activity, management, applications, books, registry, sections, detail,
      finance: detail.books,
      people: holds('people.manage') || holds('membership.manage') || holds('family.manage') || holds('members.read'),
      activities: manage || holds('registration.decide') || holds('activities.read') || readable.length > 0 || coached.length > 0,
    };
  });
}

export async function dashboard(
  pool: Pool, config: AssociationConfig, session: string | undefined, language: 'fr' | 'ar',
) {
  const follow = await followUp(pool, config, session);
  const agenda = await governanceAgenda(pool, config, session, language);
  // What is only planned stays in the full agenda.
  const due = agenda.items.filter((item) => item.state !== 'planned');
  return { ...follow, governance: { rows: due.slice(0, shown), total: due.length } };
}
