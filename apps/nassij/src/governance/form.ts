// Turns the server-rendered forms into the same commands as the JSON API.
type Form = Record<string, string>;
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
  for (const key of ['scheduledAt', 'startsAt', 'endsAt', 'sentAt', 'receivedAt']) {
    if (fields[key]) times[key] = algiersInstant(fields[key]);
  }
  switch (action) {
    case 'meeting.create':
      return present({ action, ...Object.fromEntries(Object.entries(fields).filter(([key]) => !key.startsWith('agenda_'))),
        ...times, agenda: prefixed(form, 'agenda_title_').filter(([, title]) => title.trim())
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([index, title]) => ({ title: title.trim(), kind: form['agenda_kind_' + index] ?? 'decision' })) });
    case 'meeting.notice':
      return { action, meetingId: fields.meetingId, channel: fields.channel, reference: fields.reference, ...times,
        personIds: prefixed(form, 'notify_').map(([id]) => id) };
    case 'meeting.attendance':
      return { action, meetingId: fields.meetingId, reference: fields.reference,
        entries: prefixed(form, 'attendance_').filter(([, status]) => status).map(([personId, status]) =>
          present({ personId, status, proxyHolderId: status === 'proxy' ? form['holder_' + personId] : undefined })) };
    case 'meeting.resolve': {
      const tallies = prefixed(form, 'tally_').filter(([, votes]) => votes !== '')
        .map(([personId, votes]) => present({ personId, votes: Number(votes), eligibilityReference: form['proof_' + personId] }));
      // Function choices are "type.function.instance": the instance travels with the type.
      const target = (value = '') => {
        const [organ, role, organId] = value.split('.');
        return role ? present({ organ, function: role, organId }) : undefined;
      };
      const elected = target(fields.electedFunction);
      const designated = target(fields.designatedFunction);
      const executor = target(fields.executionFunction);
      const people = prefixed(form, 'designate_').map(([personId]) =>
        present({ personId, eligibilityReference: form['proof_' + personId] }));
      return present({ action, meetingId: fields.meetingId, position: number(fields.position), text: fields.text,
        method: fields.method, votesFor: number(fields.votesFor), votesAgainst: number(fields.votesAgainst),
        abstentions: number(fields.abstentions), castingVote: fields.castingVote,
        election: elected ? { ...elected, seats: number(fields.seats), tallies } : undefined,
        designation: designated && people.length ? { ...designated, people } : undefined,
        execution: executor && fields.dueAt ? { ...executor, dueAt: algiersInstant(fields.dueAt), evidence: fields.evidence }
          : undefined });
    }
    case 'rule.propose': {
      const { target = '', ...rest } = fields;
      const [organCode, functionCode, parameter] = target.split('.');
      return present({ ...rest, action, organCode, functionCode, parameter });
    }
    case 'minutes.approve':
      return { action, meetingId: fields.meetingId, version: number(fields.version) };
    default:
      return present({ action, ...fields, ...times });
  }
}
