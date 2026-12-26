// A decision taken while two records of one person sat in the meeting is suspended: no act may rest on it. It is counted
// again, one person once. It is lifted when the records are told apart, or by a recorded re-examination when the double
// presence could not have changed the result. The list of electors and the recorded votes are never rewritten.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { json, meetingRules } from './framework.ts';
import { personRecords } from './persons.ts';
import type { PersonRecords } from './persons.ts';
import { electedCandidates, quorumMet, voteOutcome } from './rules.ts';

type Resolution = RowDataPacket & {
  id: string; votes_for: number; votes_against: number; casting_vote: 'for' | 'against' | null;
  tallies: unknown; elected: unknown;
};
type Sitting = RowDataPacket & { rules: unknown; previous_id: string | null };

export async function sitting(db: PoolConnection, meetingId: string, persons: PersonRecords) {
  const [meetings] = await db.execute<Sitting[]>('SELECT rules,previous_id FROM governance_meeting WHERE id=?', [meetingId]);
  const meeting = meetings[0]!;
  const rules = meetingRules.parse(json(meeting.rules));
  const [list] = await db.execute<(RowDataPacket & { person_id: string; attendance: string | null; proxy_holder: string | null })[]>(
    'SELECT person_id,attendance,proxy_holder FROM governance_elector WHERE meeting_id=? AND voting=1 ORDER BY person_id',
    [meetingId],
  );
  const present = list.filter((entry) => entry.attendance === 'present' || entry.attendance === 'proxy');
  const distinct = (entries: typeof list) => new Set(entries.map((entry) => persons.key(entry.person_id))).size;
  const electors = distinct(list);
  const represented = distinct(present);
  // Proxies given to the two records of one holder do not add up either.
  const held = new Map<string, Set<string>>();
  for (const entry of present.filter((item) => item.attendance === 'proxy' && item.proxy_holder)) {
    const holder = persons.key(entry.proxy_holder!);
    held.set(holder, (held.get(holder) ?? new Set()).add(persons.key(entry.person_id)));
  }
  const excess = [...held.values()].reduce((sum, set) => sum + Math.max(0, set.size - rules.maxProxiesPerHolder), 0);
  const doubled = present.length - represented + excess;
  const second = meeting.previous_id ? rules.secondCall : undefined;
  const quorum = quorumMet(represented, electors, second?.quorum ?? rules.quorum, Boolean(second?.quorumWaived));
  const signature = present.map((entry) => entry.person_id + ':' + persons.key(entry.person_id)).join(',');
  return { rules, electors, represented, doubled, quorum, signature };
}

// The result as if every extra voice had gone to what was adopted.
async function recount(db: PoolConnection, meetingId: string, resolution: Resolution, persons: PersonRecords) {
  const state = await sitting(db, meetingId, persons);
  const tallies = json(resolution.tallies ?? null) as { personId: string; votes: number }[] | null;
  const elected = (json(resolution.elected ?? null) as string[] | null) ?? [];
  const candidates = tallies?.map((entry) => entry.personId) ?? elected;
  const twice = new Set(candidates.map((id) => persons.key(id))).size !== candidates.length;
  const affected = state.doubled > 0 || twice;
  let holds = state.quorum && !twice;
  if (holds && tallies) {
    const worst = tallies.map((entry) => ({ personId: entry.personId,
      votes: elected.includes(entry.personId) ? Math.max(0, entry.votes - state.doubled) : entry.votes }));
    const result = electedCandidates(worst, elected.length);
    holds = Boolean(result) && result!.every((id) => elected.includes(id));
  } else if (holds) {
    holds = voteOutcome({ for: Math.max(0, resolution.votes_for - state.doubled), against: resolution.votes_against,
      casting: resolution.casting_vote ?? undefined }, state.represented, state.electors, state.rules.majority) === 'adopted';
  }
  return { ...state, affected, holds };
}

export async function adoptedResolution(db: PoolConnection, resolutionId: string) {
  const [rows] = await db.execute<(Resolution & { meeting_id: string })[]>(
    `SELECT id,meeting_id,votes_for,votes_against,casting_vote,tallies,elected FROM governance_resolution
     WHERE id=? AND outcome='adopted'`, [resolutionId],
  );
  return rows[0];
}

export async function suspension(db: PoolConnection, resolutionId: string, persons: PersonRecords) {
  const resolution = await adoptedResolution(db, resolutionId);
  if (!resolution) return undefined;
  const state = await recount(db, resolution.meeting_id, resolution, persons);
  if (!state.affected) return undefined;
  const [reviews] = await db.execute<(RowDataPacket & { basis: unknown })[]>(
    `SELECT basis FROM governance_evidence WHERE subject_id=? AND action='governance.resolution-recounted'
     ORDER BY id DESC LIMIT 1`, [resolutionId],
  );
  // A further duplicate since the re-examination needs a new one.
  const confirmed = state.holds && reviews[0] !== undefined &&
    (json(reviews[0].basis) as { signature: string }).signature === state.signature;
  return { ...state, confirmed };
}

export async function assertCountStands(db: PoolConnection, organisation: string, resolutionId: string) {
  const state = await suspension(db, resolutionId, await personRecords(db, organisation));
  if (state && !state.confirmed) throw new RequestError(409, 'DECISION_SUSPENDED');
}
