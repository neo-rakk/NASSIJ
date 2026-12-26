// Turns the server-rendered forms into the same commands as the JSON API.
type Form = Record<string, string>;
const lines = (value = '') => value.split('\n').map((line) => line.trim()).filter(Boolean);
const number = (value: string | undefined) => value === undefined || value === '' ? undefined : Number(value);
const present = (entries: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined && value !== ''));
const prefixed = (form: Form, prefix: string) => Object.entries(form)
  .filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key.slice(prefix.length), value] as const);

// Civil time in Algeria has no daylight saving: UTC+01:00.
function algiersInstant(value: string) {
  const instant = new Date(value.length === 10 ? value + 'T00:00+01:00' : value + '+01:00');
  return Number.isNaN(instant.getTime()) ? value : instant.toISOString();
}

export function formCommand(form: Form): Record<string, unknown> {
  const { action, ...fields } = form;
  delete fields.returnTo;
  const times: Record<string, unknown> = {};
  for (const key of ['scheduledAt', 'startsAt', 'endsAt']) {
    if (fields[key]) times[key] = algiersInstant(fields[key]);
  }
  switch (action) {
    case 'meeting.create':
      return present({ action, ...fields, ...times, agenda: lines(fields.agenda).map((line) => {
        const [kind, ...title] = line.split('|');
        return title.length ? { kind: kind!.trim(), title: title.join('|').trim() } : { kind: 'decision', title: line };
      }) });
    case 'meeting.notice':
      return { action, meetingId: fields.meetingId, channel: fields.channel, reference: fields.reference,
        personIds: prefixed(form, 'notify_').map(([id]) => id) };
    case 'meeting.attendance':
      return { action, meetingId: fields.meetingId, reference: fields.reference,
        entries: prefixed(form, 'attendance_').filter(([, status]) => status).map(([personId, status]) =>
          present({ personId, status, proxyHolderId: status === 'proxy' ? form['holder_' + personId] : undefined })) };
    case 'meeting.resolve': {
      const tallies = prefixed(form, 'tally_').filter(([, votes]) => votes !== '')
        .map(([personId, votes]) => ({ personId, votes: Number(votes) }));
      const [organ, role] = (fields.electedFunction ?? '').split('.');
      const [executor, executorRole] = (fields.executionFunction ?? '').split('.');
      return present({ action, meetingId: fields.meetingId, position: number(fields.position), text: fields.text,
        method: fields.method, votesFor: number(fields.votesFor), votesAgainst: number(fields.votesAgainst),
        abstentions: number(fields.abstentions), castingVote: fields.castingVote,
        election: role ? { organ, function: role, seats: number(fields.seats), tallies } : undefined,
        execution: executorRole && fields.dueAt ? { organ: executor, function: executorRole,
          dueAt: algiersInstant(fields.dueAt), evidence: fields.evidence } : undefined });
    }
    case 'minutes.approve':
      return { action, meetingId: fields.meetingId, version: number(fields.version) };
    default:
      return present({ action, ...fields, ...times });
  }
}
