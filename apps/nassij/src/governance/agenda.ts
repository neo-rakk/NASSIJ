// What waits for a person, computed from the records each time it is read: nothing is applied or sent on its own.
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import type { AssociationConfig } from '../config.ts';
import { readSetting } from '../configuration/settings.ts';
import { coversOrgan, individualActor, liveGrants } from '../identity/access.ts';
import { civilToday } from '../profile.ts';
import { beneficialDeadlines } from './beneficiaries.ts';
import { personRecords } from './persons.ts';
import { suspension } from './recount.ts';
import { fromSql } from './rules.ts';
import { officerWorkspace, ruleRegister } from './workspace.ts';

export type AgendaKind = 'rule-due' | 'rule-scheduled' | 'proposal-undecided' | 'proposal-not-applied' | 'proposal-lapsed'
  | 'beneficial' | 'obligation' | 'office-ending' | 'office-effect' | 'minutes' | 'dependency' | 'eligibility' | 'suspended';
// Overdue: a date has passed. Action: a person can act now. Soon: within the reminder delay. Planned: later.
export type AgendaState = 'overdue' | 'action' | 'soon' | 'planned';
export type AgendaItem = {
  kind: AgendaKind; state: AgendaState; day: string | null; subject: string; detail: string | null; href: string;
};
type Bilingual = { fr: string; ar: string };

type AgendaInput = {
  today: string; lead: number; patience: number;
  proposals: readonly { organ: Bilingual | string; parameter: string; state: string; effective_from: string;
    proposedDay: string; decidedDay: string | null }[];
  obligations: readonly { title: Bilingual; holder: string | null; state: string; dueDay: string }[];
  beneficial?: readonly { kind: string; day: string }[];
  offices: readonly { organ: string; person: string; endDay: string }[];
  effects: readonly { organ: string; person: string; startDay: string }[];
  minutes: readonly { organ: string; meetingId: string; day: string }[];
  dependencies: readonly { organ: string; person: string; day: string }[];
  reviews: readonly { organ: string; person: string }[];
  suspended: readonly { organ: string; meetingId: string; text: string; day: string }[];
};

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const rank: Record<AgendaState, number> = { overdue: 0, action: 1, soon: 2, planned: 3 };

export function agendaItems(input: AgendaInput, language: 'fr' | 'ar'): AgendaItem[] {
  const { today, lead, patience } = input;
  const items: AgendaItem[] = [];
  const add = (kind: AgendaKind, state: AgendaState, day: string | null, subject: string, detail: string | null, href: string) =>
    items.push({ kind, state, day, subject, detail, href });
  // A deadline: the reminder delay only decides when the warning shows, never whether it is late.
  const deadline = (day: string): AgendaState => day < today ? 'overdue' : daysBetween(today, day) <= lead ? 'soon' : 'planned';
  const waiting = (since: string): AgendaState => daysBetween(since, today) >= patience ? 'overdue' : 'action';

  for (const item of input.proposals) {
    const organ = typeof item.organ === 'string' ? item.organ : item.organ[language];
    const rules = '/governance/rules';
    if (item.state === 'scheduled') {
      const reached = item.effective_from <= today;
      add(reached ? 'rule-due' : 'rule-scheduled', reached ? item.effective_from < today ? 'overdue' : 'action'
        : deadline(item.effective_from), item.effective_from, organ, item.parameter, rules);
    } else if (item.state === 'submitted') {
      add('proposal-undecided', waiting(item.proposedDay), item.proposedDay, organ, item.parameter, rules);
    } else if (item.state === 'approved') {
      // Past its date, an approved change can no longer be registered: it has to be cancelled or proposed again.
      if (item.effective_from < today) add('proposal-lapsed', 'overdue', item.effective_from, organ, item.parameter, rules);
      else add('proposal-not-applied', waiting(item.decidedDay ?? item.proposedDay), item.effective_from, organ,
        item.parameter, rules);
    }
  }
  for (const item of input.obligations.filter((entry) => entry.state === 'pending')) {
    add('obligation', deadline(item.dueDay), item.dueDay, item.title[language], item.holder, '/governance');
  }
  // Legal deadlines of the beneficial owner register: announced thirty days ahead, whatever the chosen reminder delay.
  for (const item of input.beneficial ?? []) {
    add('beneficial', item.day < today ? 'overdue' : daysBetween(today, item.day) <= 30 ? 'soon' : 'planned', item.day,
      item.kind === 'confirmation' ? { fr: 'Confirmation annuelle des bénéficiaires effectifs', ar: 'التأكيد السنوي للمستفيدين الحقيقيين' }[language]
        : { fr: 'Déclaration des bénéficiaires effectifs au CNRC', ar: 'التصريح بالمستفيدين الحقيقيين لدى المركز' }[language],
      null, '/governance/beneficiaries');
  }
  for (const item of input.offices) {
    if (daysBetween(today, item.endDay) <= lead) add('office-ending', deadline(item.endDay), item.endDay, item.organ, item.person,
      '/governance');
  }
  for (const item of input.effects) add('office-effect', item.startDay < today ? 'overdue' : 'action', item.startDay, item.organ,
    item.person, '/governance');
  for (const item of input.minutes) add('minutes', waiting(item.day), item.day, item.organ, null,
    '/governance/meetings/' + item.meetingId);
  for (const item of input.dependencies) add('dependency', waiting(item.day), item.day, item.organ, item.person, '/governance');
  for (const item of input.reviews) add('eligibility', 'action', null, item.organ, item.person, '/governance');
  for (const item of input.suspended) add('suspended', 'action', item.day, item.organ, item.text,
    '/governance/meetings/' + item.meetingId);
  return items.sort((a, b) => rank[a.state] - rank[b.state] || (a.day ?? '').localeCompare(b.day ?? ''));
}

const civil = (value: string) => civilToday(fromSql(value));

// Decisions that wait for a re-examination because one person may have counted twice.
async function suspendedDecisions(db: PoolConnection, organisation: string, concerns: (organ: string) => boolean) {
  const [rows] = await db.execute<(RowDataPacket & {
    id: string; meeting_id: string; organ_id: string; label: string; text: string; recorded_at: string;
  })[]>(
    `SELECT r.id,r.meeting_id,m.organ_id,o.label,r.text,r.recorded_at FROM governance_resolution r
     JOIN governance_meeting m ON m.id=r.meeting_id JOIN governance_organ o ON o.id=m.organ_id
     WHERE o.organisation_id=? AND r.outcome='adopted'
     AND NOT EXISTS(SELECT 1 FROM governance_invalidation i WHERE i.resolution_id=r.id)`, [organisation],
  );
  const visible = rows.filter((row) => concerns(row.organ_id));
  if (!visible.length) return [];
  const persons = await personRecords(db, organisation);
  const found = [];
  for (const row of visible) {
    const state = await suspension(db, row.id, persons);
    if (state && !state.confirmed) {
      found.push({ organ: { fr: row.label, ar: row.label }, meetingId: row.meeting_id, text: row.text,
        recordedAt: row.recorded_at });
    }
  }
  return found;
}

export async function governanceAgenda(
  pool: Pool, config: AssociationConfig, session: string | undefined, language: 'fr' | 'ar',
  loaded?: Awaited<ReturnType<typeof officerWorkspace>>,
) {
  // The workspace already limits every list to what this person may see; the register needs a right of its own.
  const workspace = loaded ?? await officerWorkspace(pool, session);
  const { settings, register, suspended, beneficial } = await transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    const [rows] = await db.query('SELECT id FROM organisation');
    const organisation = (rows as { id: string }[])[0]!.id;
    return {
      beneficial: coversOrgan(grants, 'governance.manage')
        ? await beneficialDeadlines(db, organisation, civilToday()) : [],
      suspended: await suspendedDecisions(db, organisation, (organ) =>
        coversOrgan(grants, 'meeting.certify', organ) || coversOrgan(grants, 'meeting.manage', organ)),
      register: coversOrgan(grants, 'governance.read') || coversOrgan(grants, 'governance.manage'),
      settings: {
        lead: (await readSetting(db, config, organisation, 'reminder-lead-days')).value,
        patience: (await readSetting(db, config, organisation, 'untreated-decision-days')).value,
      },
    };
  });
  const rules = register ? await ruleRegister(pool, config, session) : undefined;
  const organs = new Map(rules?.framework?.rules.organs.map((organ) => [organ.code, organ.label]));
  const items = agendaItems({
    today: civilToday(), ...settings, beneficial,
    proposals: (rules?.proposals ?? []).map((item) => ({
      organ: organs.get(item.organ_code) ?? item.organ_code, parameter: item.parameter, state: item.state,
      effective_from: item.effective_from, proposedDay: civil(item.proposed_at),
      decidedDay: item.decided_at ? civil(item.decided_at) : null,
    })),
    obligations: workspace.obligations.map((item) => ({
      title: item.title, holder: item.holder, state: item.state, dueDay: civil(item.dueAt),
    })),
    offices: workspace.ending.map((item) => ({ organ: item.organ, person: item.person, endDay: civil(item.endsAt) })),
    effects: workspace.awaiting.map((item) => ({ organ: item.organ, person: item.person, startDay: civil(item.startsAt) })),
    minutes: workspace.documents.map((item) => ({
      organ: item.organ, meetingId: item.meetingId, day: civil(item.scheduledAt),
    })),
    dependencies: workspace.dependencies.map((item) => ({ organ: item.organ, person: item.person, day: civil(item.detectedAt) })),
    reviews: workspace.reviews.map((item) => ({ organ: item.organ, person: item.person })),
    suspended: suspended.map((item) => ({ organ: item.organ[language], meetingId: item.meetingId, text: item.text,
      day: civil(item.recordedAt) })),
  }, language);
  return { ...settings, items };
}
