// Pure decision rules. Thresholds always come from the organisation's recorded framework.
export type Fraction = { num: number; den: number };
export type Majority = 'votes-cast' | 'members-present' | 'members';

export function quorumMet(represented: number, electors: number, quorum: Fraction, waived: boolean) {
  return electors > 0 && represented > 0 && (waived || represented * quorum.den >= electors * quorum.num);
}

export function voteOutcome(
  votes: { for: number; against: number; casting?: 'for' | 'against' }, represented: number, electors: number, majority: Majority,
) {
  if (majority === 'votes-cast') {
    const adopted = votes.for > votes.against || votes.for === votes.against && votes.casting === 'for';
    return adopted ? 'adopted' as const : 'rejected' as const;
  }
  const base = majority === 'members-present' ? represented : electors;
  const adopted = votes.for * 2 > base || votes.for * 2 === base && votes.casting === 'for';
  return adopted ? 'adopted' as const : 'rejected' as const;
}

// A tie at the last seat is never broken by the software.
export function electedCandidates(tallies: readonly { personId: string; votes: number }[], seats: number) {
  const ranked = [...tallies].filter((entry) => entry.votes > 0).sort((a, b) => b.votes - a.votes);
  const last = ranked[seats - 1];
  if (!ranked.length || last && ranked[seats]?.votes === last.votes) return undefined;
  return ranked.slice(0, seats).map((entry) => entry.personId);
}

export function addDays(instant: Date, days: number) {
  return new Date(instant.getTime() + days * 86_400_000);
}

export function addMonths(instant: Date, months: number) {
  const result = new Date(instant);
  result.setUTCMonth(result.getUTCMonth() + months);
  if (result.getUTCDate() !== instant.getUTCDate()) result.setUTCDate(0);
  return result;
}

export const civilDate = (instant: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers' }).format(instant);

// Canonical form covered by evidence digests: object keys sorted, arrays in recorded order.
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.entries(value).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a < b ? -1 : 1)
      .map(([key, entry]) => JSON.stringify(key) + ':' + canonical(entry)).join(',') + '}';
  }
  return JSON.stringify(value ?? null);
}

export const fromSql = (value: string) => new Date(value.replace(' ', 'T') + 'Z');
