// Declaring and verifying what exists. The technical account may only prepare the governance part while it is open:
// it declares, never verifies, and receives no right. Everything else needs the nominal right of the domain.
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { coversOrgan, individualActor, liveGrants, reference } from '../identity/access.ts';
import type { Permission } from '../identity/access.ts';
import { journalIdentity, requireMutationContext } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import { requireSession, requireTechnicalAdmin } from '../session.ts';
import { domainCodes, takeoverDomains } from './domains.ts';
import type { TakeoverDomain } from './domains.ts';
import { domainReady, domainStates, originInput, recordOrigin, requireRecord, setDomainState, takeoverState,
  verifyRecord } from './records.ts';
import type { Author } from './records.ts';

const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('takeover.declare'), foundedOn: z.iso.date().optional(),
    approvedOn: z.iso.date().optional(), operatingFrom: z.iso.date(), reference }),
  originInput.extend({ action: z.literal('takeover.record') }),
  z.strictObject({ action: z.literal('takeover.verify'), recordId: z.uuid(),
    verdict: z.enum(['verified', 'disputed', 'rejected']), reference }),
  z.strictObject({ action: z.literal('takeover.domain'), domain: z.enum(domainCodes), state: z.enum(domainStates),
    reference }),
]);
export type TakeoverChannel = { channel: 'http'; session?: string } | { channel: 'local'; evidence: string };

export async function operateTakeover(pool: Pool, config: AssociationConfig, input: unknown, channel: TakeoverChannel) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  const account = channel.channel === 'http' ? await requireSession(pool, channel.session) : undefined;
  const technical = account?.role === 'technical-admin';
  if (technical && channel.channel === 'http') {
    await requireTechnicalAdmin(pool, channel.session, Boolean(config.identityKey));
  }
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const organisation = context.organisationId;
    let author: Author;
    let held: Awaited<ReturnType<typeof liveGrants>> = [];
    if (channel.channel === 'local') {
      const proof = reference.safeParse(channel.evidence);
      if (!proof.success) throw new RequestError(422, 'OPERATOR_PROOF_REQUIRED');
      author = { operator: proof.data };
      await journalIdentity(db, context, { action: 'operator.authorized', reference: proof.data });
    } else if (technical) {
      author = { account: account!.id };
    } else {
      const actor = await individualActor(db, channel.session);
      held = await liveGrants(db, actor.personId);
      author = { account: actor.accountId };
    }
    // The initial window: open until the governance of the organisation has been verified and closed.
    const preparing = async (domain: TakeoverDomain) => domain === 'governance' &&
      (await takeoverState(db, organisation)).mode === 'existing' && !await domainReady(db, organisation, 'governance');
    const require = async (domain: TakeoverDomain, permission: Permission, prepare: boolean) => {
      if (channel.channel === 'local') return;
      if (technical ? prepare && await preparing(domain) : coversOrgan(held, permission)) return;
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    };
    const log = (subject: string, proof: string) => journalIdentity(db, context, {
      actor: account?.id, action: command.action, subject, reference: proof,
    });

    switch (command.action) {
      case 'takeover.declare': {
        const state = await takeoverState(db, organisation);
        if (channel.channel === 'http' && (technical ? state.mode === 'existing' && await domainReady(db, organisation, 'governance')
          : !coversOrgan(held, 'governance.manage'))) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
        const today = civilToday();
        const dates = [command.foundedOn, command.approvedOn, command.operatingFrom].filter((date) => date !== undefined);
        if (dates.some((date) => date > today) || command.foundedOn && command.foundedOn > command.operatingFrom) {
          throw new RequestError(422, 'INVALID_DATE_RANGE');
        }
        await db.execute(
          `INSERT INTO takeover (organisation_id,mode,founded_on,approved_on,operating_from) VALUES (?,'existing',?,?,?)
           ON DUPLICATE KEY UPDATE mode='existing',founded_on=VALUES(founded_on),approved_on=VALUES(approved_on),
             operating_from=VALUES(operating_from)`,
          [organisation, command.foundedOn ?? null, command.approvedOn ?? null, command.operatingFrom],
        );
        await log(organisation, command.reference);
        return { done: true };
      }
      case 'takeover.record': {
        await require(command.domain, takeoverDomains[command.domain].record, true);
        const id = await recordOrigin(db, organisation, command, author);
        await log(id, command.evidence);
        return { id };
      }
      case 'takeover.verify': {
        const record = await requireRecord(db, organisation, command.recordId);
        await require(record.domain, takeoverDomains[record.domain].verify, false);
        await verifyRecord(db, organisation, record.id, command.verdict, command.reference, author);
        await log(record.id, command.reference);
        return { done: true };
      }
      case 'takeover.domain': {
        await require(command.domain, takeoverDomains[command.domain].verify, false);
        await setDomainState(db, organisation, command.domain, command.state, command.reference, author);
        await log(organisation, command.reference);
        return { done: true };
      }
    }
  });
}
