// NC-02: one ordered hierarchy of rules. Only the parameters the application really reads are listed here.
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { maxFileBytes, maxFiles, maxPerHousehold, maxPerOffer } from '../activities/limits.ts';
import type { AssociationConfig } from '../config.ts';
import { governed } from '../governance/context.ts';
import type { Channel } from '../governance/context.ts';
import { knownConstraints } from '../governance/constraints.ts';
import { findFramework } from '../governance/framework.ts';
import { parameters } from '../governance/parameters.ts';
import { individualActor, liveGrants, reference } from '../identity/access.ts';
import { civilMajority } from '../identity/civil.ts';
import { ninProcessing } from '../identity/processing.ts';
import { civilToday } from '../profile.ts';

// From the strongest to the weakest: a lower level never lifts what a higher one imposes.
export const levels = ['legal', 'regulatory', 'statutory', 'assembly', 'administrative', 'technical'] as const;
export type Level = (typeof levels)[number];

const megabyte = 1024 * 1024;
const defaultInstallationMegabytes = 1024;
export const settingCodes = ['household-document-quota', 'installation-document-quota', 'reminder-lead-days',
  'untreated-decision-days', 'membership-fee-required'] as const;
export type SettingCode = (typeof settingCodes)[number];
export type Setting = { code: SettingCode; value: number; min: number; max: number; version: number };
// Reminder delays are a product preference: they move warnings, never a deadline or a legal delay.
const governanceSettings: readonly SettingCode[] = ['reminder-lead-days', 'untreated-decision-days'];
export const rightOver = (code: SettingCode) => governanceSettings.includes(code) ? 'governance.manage'
  : code === 'membership-fee-required' ? 'finance.approve' : 'activities.manage';

// The installation quota may only be lowered below the ceiling the operator set for the host.
function definition(config: AssociationConfig, code: SettingCode) {
  if (code === 'reminder-lead-days') return { fallback: 30, min: 1, max: 180 };
  // 0 : owed where the offer or campaign charges it; 1 : owed for every membership. A sports club always owes it.
  if (code === 'membership-fee-required') return { fallback: 0, min: 0, max: 1 };
  if (code === 'untreated-decision-days') return { fallback: 14, min: 1, max: 90 };
  const ceiling = config.documentQuotaBytes ? Math.floor(config.documentQuotaBytes / megabyte) : defaultInstallationMegabytes;
  return code === 'household-document-quota' ? { fallback: 20, min: 10, max: 200 }
    : { fallback: ceiling, min: Math.min(100, ceiling), max: ceiling };
}

export async function readSetting(
  db: PoolConnection, config: AssociationConfig, organisation: string, code: SettingCode,
): Promise<Setting> {
  const [rows] = await db.execute<(RowDataPacket & { value: number; version: number })[]>(
    'SELECT value,version FROM configuration_value WHERE organisation_id=? AND parameter=? ORDER BY version DESC LIMIT 1',
    [organisation, code],
  );
  const { fallback, min, max } = definition(config, code);
  return { code, min, max, value: Math.min(rows[0]?.value ?? fallback, max), version: rows[0]?.version ?? 0 };
}

export async function quotaBytes(db: PoolConnection, config: AssociationConfig, organisation: string) {
  return {
    household: (await readSetting(db, config, organisation, 'household-document-quota')).value * megabyte,
    installation: (await readSetting(db, config, organisation, 'installation-document-quota')).value * megabyte,
  };
}

const command = z.strictObject({
  action: z.literal('setting.change'), parameter: z.string().max(60), value: z.number().int().min(0).max(1_000_000),
  expectedVersion: z.number().int().min(0), reference,
});
const locked: readonly string[] = ['civil-majority', 'maximum-file-size', 'maximum-files', 'applications-per-household',
  'applications-per-offer', 'nin-purposes', 'nin-basis'];

export async function operateConfiguration(pool: Pool, config: AssociationConfig, input: unknown, channel: Channel) {
  const parsed = command.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const { parameter, value, expectedVersion } = parsed.data;
  return governed(pool, config, channel, false, async (operation) => {
    const { db, context, actor } = operation;
    const known = settingCodes.find((item) => item === parameter);
    if (known) await operation.require(rightOver(known));
    else if (!await operation.holds('activities.manage')) await operation.require('governance.manage');
    if (locked.includes(parameter)) throw new RequestError(403, 'CONFIGURATION_LOCKED');
    // Statutory values change only on a decision of the assembly, through the governance rules.
    if ((parameters as readonly string[]).includes(parameter)) throw new RequestError(409, 'DECISION_REQUIRED');
    if (!known) throw new RequestError(422, 'INVALID_INPUT');
    const code = known;
    const current = await readSetting(db, config, context.organisationId, code);
    if (current.version !== expectedVersion) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    if (value < current.min || value > current.max) throw new RequestError(422, 'CONFIGURATION_OUT_OF_BOUNDS');
    const version = current.version + 1;
    await db.execute(
      `INSERT INTO configuration_value (organisation_id,parameter,version,value,previous_value,reference,account_id)
       VALUES (?,?,?,?,?,?,?)`,
      [context.organisationId, code, version, value, current.value, parsed.data.reference, actor?.accountId ?? null],
    );
    await operation.log('configuration.changed', context.organisationId, parsed.data.reference,
      { parameter: code, previous: current.value, value, version });
    return { version };
  });
}

export async function configurationRegister(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    const holds = (action: string) => grants.some((entry) => entry.permission === action && entry.family_id === null &&
      entry.organ_id === null);
    const manage = settingCodes.filter((code) => holds(rightOver(code)));
    if (!manage.length && !holds('governance.read') && !holds('people.manage')) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
    const [rows] = await db.query<(RowDataPacket & { id: string; profile_code: string; profile_version: number })[]>(
      'SELECT id,profile_code,profile_version FROM organisation');
    const organisation = rows[0]!;
    const settings: Setting[] = [];
    for (const code of settingCodes) settings.push(await readSetting(db, config, organisation.id, code));
    const [history] = await db.execute<(RowDataPacket & {
      parameter: SettingCode; version: number; value: number; previous_value: number; reference: string; recorded_at: string;
    })[]>(
      `SELECT parameter,version,value,previous_value,reference,recorded_at FROM configuration_value
       WHERE organisation_id=? ORDER BY recorded_at DESC,version DESC LIMIT 100`, [organisation.id]);
    const framework = await findFramework(db, organisation.id, civilToday());
    return {
      manage, settings, history, framework: framework?.version, identifier: await ninProcessing(db, organisation.id),
      identifierRight: holds('people.manage'),
      constraints: knownConstraints(config, { profile: organisation.profile_code, version: organisation.profile_version }),
      fixed: {
        legal: { 'civil-majority': civilMajority },
        technical: {
          'maximum-file-size': maxFileBytes / megabyte, 'maximum-files': maxFiles,
          'applications-per-household': maxPerHousehold, 'applications-per-offer': maxPerOffer,
        },
      },
    };
  });
}
