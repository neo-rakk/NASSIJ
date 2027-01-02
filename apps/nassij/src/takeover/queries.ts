// What the takeover centre shows. The technical account only sees the governance part it may prepare: no record of
// another domain, which may name members or families.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { civilToday } from '../profile.ts';
import { findFramework } from '../governance/framework.ts';
import { coversOrgan, individualActor, liveGrants } from '../identity/access.ts';
import { requireSession } from '../session.ts';
import { domainCodes, takeoverDomains } from './domains.ts';
import type { TakeoverDomain } from './domains.ts';
import { domainReady, domainStatesOf, takeoverState } from './records.ts';
import type { DomainState, TakeoverRecord } from './records.ts';

export type DomainRow = {
  code: TakeoverDomain; state: DomainState; declared: number; verified: number; disputed: number;
  record: boolean; verify: boolean;
};

export async function takeoverRegister(pool: Pool, session: string | undefined, selected?: TakeoverDomain) {
  const account = await requireSession(pool, session);
  return transaction(pool, async (db) => {
    const [organisations] = await db.query<(RowDataPacket & { id: string })[]>('SELECT id FROM organisation');
    const organisation = organisations[0]!.id;
    const takeover = await takeoverState(db, organisation);
    const technical = account.role === 'technical-admin';
    const grants = technical ? [] : await liveGrants(db, (await individualActor(db, session)).personId);
    const preparing = takeover.mode === 'existing' && !await domainReady(db, organisation, 'governance');
    const rights = (code: TakeoverDomain) => technical
      ? { record: code === 'governance' && preparing, verify: false }
      : { record: coversOrgan(grants, takeoverDomains[code].record), verify: coversOrgan(grants, takeoverDomains[code].verify) };
    const overview = technical || domainCodes.some((code) => rights(code).record || rights(code).verify);
    if (!overview) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const [counts] = await db.execute<(RowDataPacket & { domain: string; status: string; total: number })[]>(
      'SELECT domain,status,COUNT(*) AS total FROM takeover_record WHERE organisation_id=? GROUP BY domain,status',
      [organisation],
    );
    const count = (domain: string, status: string) =>
      Number(counts.find((row) => row.domain === domain && row.status === status)?.total ?? 0);
    const states = await domainStatesOf(db, organisation);
    const domains: DomainRow[] = domainCodes.map((code) => ({
      code, state: states.get(code) ?? 'todo', declared: count(code, 'declared'), verified: count(code, 'verified'),
      disputed: count(code, 'disputed'), ...rights(code),
    }));
    const open = domains.find((row) => row.code === selected && (row.record || row.verify));
    const [records] = open ? await db.execute<TakeoverRecord[]>(
      `SELECT * FROM takeover_record WHERE organisation_id=? AND domain=?
       ORDER BY status<>'declared',status<>'disputed',recorded_at DESC LIMIT 200`, [organisation, open.code],
    ) : [[] as TakeoverRecord[]];
    // The dates of the organisation are declared by whoever prepares or manages its governance.
    const declare = technical ? preparing || takeover.mode === 'new' : coversOrgan(grants, 'governance.manage');
    const framework = await findFramework(db, organisation, civilToday());
    // The functions the statutes provide for, by name: nobody has to know their codes.
    const offices = (framework?.rules.organs ?? []).flatMap((organ) => organ.functions.map((item) => ({
      value: organ.code + '|' + item.code, fr: organ.label.fr + ' — ' + item.label.fr, ar: organ.label.ar + ' — ' + item.label.ar,
    })));
    return {
      offices, takeover, domains, selected: open, records, declare };
  });
}
