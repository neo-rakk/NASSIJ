// Declaring and verifying what exists. The technical account may only prepare the governance part while it is open:
// it declares, never verifies, and receives no right. Everything else needs the nominal right of the domain.
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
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
import { organInstances } from '../governance/context.ts';
import { suspendOfficeAccess } from '../governance/eligibility.ts';
import { functionRule, requireFramework } from '../governance/framework.ts';
import { addObligation } from '../governance/obligations.ts';
import type { TakeoverDomain } from './domains.ts';
import { detailsOf, domainReady, domainStates, obligationDetails, originInput, provenances, recordOrigin, requireRecord, setDomainState, takeoverState,
  verifyRecord } from './records.ts';
import type { Author, TakeoverRecord } from './records.ts';

const code = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
const provenance = z.enum(provenances);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('takeover.declare'), foundedOn: z.iso.date().optional(),
    approvedOn: z.iso.date().optional(), operatingFrom: z.iso.date(), reference }),
  originInput.extend({ action: z.literal('takeover.record') }),
  // A mandate in progress, as the documents show it. It is a declaration: nothing enters the governance before it is
  // verified and applied.
  z.strictObject({ action: z.literal('takeover.mandate'), person: z.string().trim().min(1).max(120), organ: code,
    function: code, startsOn: z.iso.date(), endsOn: z.iso.date(), electedOn: z.iso.date().optional(),
    nature: z.enum(['elected', 'designated', 'interim', 'replacement']).default('elected'), provenance, evidence: reference }),
  // An obligation or a decision not yet carried out. Its original due date stays, however late it is.
  z.strictObject({ action: z.literal('takeover.obligation'), title: z.string().trim().min(1).max(200), organ: code,
    function: code, dueOn: z.iso.date(), originDate: z.iso.date().optional(), provenance, evidence: reference }),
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
        // A mandate is declared with everything the later rights are checked against (takeover.mandate).
        if (command.subjectType === 'mandate') throw new RequestError(422, 'INVALID_INPUT');
        const id = await recordOrigin(db, organisation, command, author);
        await log(id, command.evidence);
        return { id };
      }
      case 'takeover.mandate': {
        await require('governance', takeoverDomains.governance.record, true);
        if (command.startsOn > civilToday() || command.endsOn <= command.startsOn) {
          throw new RequestError(422, 'INVALID_DATE_RANGE');
        }
        const { person, organ, function: role, startsOn, endsOn, electedOn, nature } = command;
        const id = await recordOrigin(db, organisation, {
          domain: 'governance', subjectType: 'mandate', label: `${person} · ${organ}/${role}`,
          originDate: electedOn ?? startsOn, provenance: command.provenance, evidence: command.evidence,
          details: { person, organ, function: role, startsOn, endsOn, nature, ...(electedOn ? { electedOn } : {}) },
        }, author);
        await log(id, command.evidence);
        return { id };
      }
      case 'takeover.obligation': {
        await require('obligations', takeoverDomains.obligations.record, false);
        const framework = await requireFramework(db, organisation, civilToday());
        functionRule(framework.rules, command.organ, command.function);
        // It enters the obligations of the governance once verified, with this due date.
        const id = await recordOrigin(db, organisation, {
          domain: 'obligations', subjectType: 'obligation', label: command.title, originDate: command.originDate,
          provenance: command.provenance, evidence: command.evidence,
          details: { organ: command.organ, function: command.function, dueOn: command.dueOn },
        }, author);
        await log(id, command.evidence);
        return { id };
      }
      case 'takeover.verify': {
        const record = await requireRecord(db, organisation, command.recordId);
        await require(record.domain, takeoverDomains[record.domain].verify, false);
        await verifyRecord(db, organisation, record.id, command.verdict, command.reference, author);
        await log(record.id, command.reference);
        if (command.verdict === 'verified' && record.subject_type === 'obligation') {
          await enterObligation(db, organisation, record);
        }
        // A mandate no longer held as verified keeps none of the rights issued on it.
        if (command.verdict !== 'verified' && record.subject_type === 'mandate' && record.subject_id) {
          await suspendMandateRights(db, organisation, record.subject_id, command.reference, account?.id);
        }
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

async function enterObligation(db: PoolConnection, organisation: string, record: TakeoverRecord) {
  const parsed = obligationDetails.safeParse(detailsOf(record.details));
  if (!parsed.success) return;
  const { organ, function: role, dueOn } = parsed.data;
  const framework = await requireFramework(db, organisation, civilToday());
  const holder = functionRule(framework.rules, organ, role);
  const instances = await organInstances(db, organisation, organ);
  await addObligation(db, {
    organisationId: organisation, code: 'takeover', trigger: 'takeover', triggerId: record.id,
    title: { fr: record.label, ar: record.label },
    source: { code: 'takeover', article: record.evidence, kind: 'internal' },
    responsible: { organ, function: holder.code, organId: instances.length === 1 ? instances[0]!.id : null },
    frameworkVersion: framework.version, dueAt: new Date(dueOn + 'T12:00:00Z'), evidence: record.label.slice(0, 200),
  });
}

async function suspendMandateRights(db: PoolConnection, organisation: string, officeId: string, proof: string,
  account: string | undefined) {
  const [offices] = await db.execute<(RowDataPacket & { id: string; person_id: string })[]>(
    `SELECT o.id,o.person_id FROM governance_office o JOIN governance_organ g ON g.id=o.organ_id
     WHERE o.id=? AND g.organisation_id=? AND o.ended_at IS NULL AND o.access_suspended_at IS NULL FOR UPDATE`,
    [officeId, organisation],
  );
  if (!offices[0]) return;
  const revoked = await suspendOfficeAccess(db, offices[0], proof);
  await db.execute(
    `INSERT INTO governance_evidence (organisation_id,subject_id,action,account_id,basis,reference) VALUES (?,?,?,?,?,?)`,
    [organisation, officeId, 'governance.office-access-suspended', account ?? null,
      JSON.stringify({ version: 1, cause: ['takeover-contested'], revoked }), proof],
  );
}
