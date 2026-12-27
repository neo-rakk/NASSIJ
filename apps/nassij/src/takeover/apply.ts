// Turns a verified mandate declaration into the governance records of the existing engine, then issues the initial
// rights asked for. Run by the operator of the server; each step is the ordinary command, with its own controls, so an
// interrupted or refused run can be resumed.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { operateGovernance } from '../governance/commands.ts';
import { organRule, findFramework } from '../governance/framework.ts';
import { permission, reference } from '../identity/access.ts';
import { operatePeople } from '../identity/people.ts';
import { civilToday } from '../profile.ts';
import { detailsOf, mandateDetails, sameName } from './records.ts';

const input = z.strictObject({
  recordId: z.uuid(), permissions: z.array(permission).max(12).default([]), reference,
  // Given when the person, or the instance of the organ, is already recorded.
  personId: z.uuid().optional(), organId: z.uuid().optional(), organLabel: z.string().trim().min(1).max(120).optional(),
  category: z.string().max(40).optional(),
});

export async function applyMandate(pool: Pool, config: AssociationConfig, body: unknown, evidence: string) {
  const parsed = input.safeParse(body);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  const channel = { channel: 'local', evidence } as const;
  const found = await transaction(pool, async (db) => {
    const [records] = await db.execute<(RowDataPacket & {
      organisation_id: string; subject_id: string | null; status: string; details: unknown;
    })[]>(
      `SELECT organisation_id,subject_id,status,details FROM takeover_record
       WHERE id=? AND domain='governance' AND subject_type='mandate'`, [command.recordId],
    );
    const record = records[0];
    if (!record) throw new RequestError(404, 'NOT_FOUND');
    if (record.status !== 'verified') throw new RequestError(409, 'TAKEOVER_VERIFICATION_REQUIRED');
    const details = mandateDetails.parse(detailsOf(record.details));
    if (command.personId) {
      const [persons] = await db.execute<(RowDataPacket & { name: string })[]>(
        'SELECT name FROM identity_person WHERE id=? AND organisation_id=?', [command.personId, record.organisation_id],
      );
      if (!persons[0] || !sameName(details.person, persons[0].name)) throw new RequestError(409, 'TAKEOVER_MISMATCH');
    }
    const framework = await findFramework(db, record.organisation_id, civilToday());
    if (!framework) throw new RequestError(409, 'GOVERNANCE_FRAMEWORK_REQUIRED');
    const [organs] = await db.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM governance_organ WHERE organisation_id=? AND code=?', [record.organisation_id, details.organ],
    );
    return { record, details, rule: organRule(framework.rules, details.organ), organs };
  });
  const { details, rule } = found;
  let officeId = found.record.subject_id;
  if (!officeId) {
    if (!command.organId && found.organs.length > 1) throw new RequestError(409, 'ORGAN_INSTANCE_REQUIRED');
    const personId = command.personId ?? ((await operatePeople(pool, config,
      { action: 'person.create', name: details.person, reference: command.reference }, channel)) as { id: string }).id;
    const organId = command.organId ?? found.organs[0]?.id ?? ((await operateGovernance(pool, config,
      { action: 'organ.create', code: rule.code, label: command.organLabel ?? rule.label.fr.slice(0, 120),
        reference: command.reference }, channel)) as { id: string }).id;
    try {
      await operateGovernance(pool, config, { action: 'member.add', organId, personId,
        category: command.category ?? rule.categories[0]!.code, reference: command.reference }, channel);
    } catch (error) {
      if (!(error instanceof RequestError && error.code === 'MEMBER_EXISTS')) throw error;
    }
    officeId = ((await operateGovernance(pool, config, { action: 'office.record', organId, personId,
      functionCode: details.function, basis: 'existing', startsAt: details.startsOn + 'T00:00:00.000Z',
      endsAt: details.endsOn + 'T22:59:59.000Z', reference: command.reference }, channel)) as { id: string }).id;
    await pool.execute('UPDATE takeover_record SET subject_id=? WHERE id=?', [officeId, command.recordId]);
  }
  if (command.permissions.length) {
    await operateGovernance(pool, config,
      { action: 'office.habilitate', officeId, permissions: command.permissions, reference: command.reference }, channel);
  }
  return { officeId };
}
