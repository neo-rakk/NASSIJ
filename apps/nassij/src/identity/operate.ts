import { open, realpath, rename, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { openDatabase, requireMigrations } from '../../../../packages/shared/src/database.ts';
import { RequestError, verifyPrivateStorage } from '../../../../packages/shared/src/runtime.ts';
import { associationConfig, associationDatabase, associationSecuritySettings } from '../config.ts';
import { login, logout } from '../session.ts';
import { installed } from '../setup.ts';
import { applyMandate } from '../takeover/apply.ts';
import { operateTakeover } from '../takeover/commands.ts';
import { identityArchive } from './archive.ts';
import { beginEnrolment, completeEnrolment, recoverAccount } from './enrol.ts';
import { operateIdentifiers } from './nin.ts';
import { operatePeople } from './people.ts';
import { operateGovernance } from '../governance/commands.ts';

const request = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('operate'), operatorEvidence: z.string(), command: z.unknown() }),
  z.strictObject({ mode: z.literal('identifiers'), operatorEvidence: z.string(), command: z.unknown() }),
  z.strictObject({ mode: z.literal('governance'), operatorEvidence: z.string(), command: z.unknown() }),
  z.strictObject({ mode: z.literal('takeover'), operatorEvidence: z.string(), command: z.unknown() }),
  z.strictObject({ mode: z.literal('takeover-apply'), operatorEvidence: z.string(), command: z.unknown() }),
  z.strictObject({ mode: z.literal('recover'), operatorEvidence: z.string(), accountId: z.uuid(), reference: z.string() }),
  z.strictObject({ mode: z.literal('recover-start'), invitation: z.string() }),
  z.strictObject({ mode: z.literal('recover-complete'), invitation: z.string(), password: z.string(), otp: z.string() }),
  z.strictObject({ mode: z.literal('archive'), incident: z.string().min(1).max(120),
    credentials: z.strictObject({ email: z.email(), password: z.string().min(1).max(128), otp: z.string().regex(/^\d{6}$/) }) }),
]);

async function stdin() {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of process.stdin) {
    const buffer = Buffer.from(part);
    size += buffer.length;
    if (size > 8192) throw new Error('INPUT_TOO_LARGE');
    parts.push(buffer);
  }
  return request.parse(JSON.parse(Buffer.concat(parts).toString('utf8')));
}

async function main() {
  const command = await stdin();
  const pool = openDatabase(associationDatabase());
  try {
    await requireMigrations(pool, 'nassij', new URL('../../migrations/', import.meta.url));
    if (command.mode === 'operate') {
      const data = await operatePeople(pool, await associationConfig(), command.command,
        { channel: 'local', evidence: command.operatorEvidence });
      console.log(JSON.stringify(data));
    } else if (command.mode === 'identifiers') {
      const data = await operateIdentifiers(pool, await associationConfig(), command.command,
        { channel: 'local', evidence: command.operatorEvidence });
      console.log(JSON.stringify(data));
    } else if (command.mode === 'governance') {
      const data = await operateGovernance(pool, await associationConfig(), command.command,
        { channel: 'local', evidence: command.operatorEvidence });
      console.log(JSON.stringify(data));
    } else if (command.mode === 'takeover') {
      const data = await operateTakeover(pool, await associationConfig(), command.command,
        { channel: 'local', evidence: command.operatorEvidence });
      console.log(JSON.stringify(data));
    } else if (command.mode === 'takeover-apply') {
      const data = await applyMandate(pool, await associationConfig(), command.command, command.operatorEvidence);
      console.log(JSON.stringify(data));
    } else {
      const config = associationSecuritySettings();
      if (command.mode === 'recover') {
        console.log(JSON.stringify(await recoverAccount(pool, config,
          { accountId: command.accountId, reference: command.reference }, command.operatorEvidence)));
        return;
      }
      if (command.mode === 'recover-start' || command.mode === 'recover-complete') {
        if (!config.identityKey) throw new Error('IDENTITY_KEY_REQUIRED');
        const channel = { kind: 'local-recovery', config } as const;
        if (command.mode === 'recover-start') {
          console.log(JSON.stringify(await beginEnrolment(pool, config.identityKey, { invitation: command.invitation }, channel)));
        } else {
          await completeEnrolment(pool, config.identityKey,
            { invitation: command.invitation, password: command.password, otp: command.otp }, channel);
        }
        return;
      }
      const state = await installed(pool);
      if (!state || state.id !== config.installationId || state.mode !== config.mode) {
        throw new Error('INSTALLATION_CONFIGURATION_MISMATCH');
      }
      const privatePath = await realpath(z.string().min(1).parse(process.env.NASSIJ_PRIVATE_STORAGE));
      await verifyPrivateStorage(privatePath, fileURLToPath(new URL('../../', import.meta.url)));
      const token = await login(pool, command.credentials, config.setupSecret, undefined, config.identityKey);
      try {
        const data = await identityArchive(pool, token, command.incident);
        const path = join(privatePath, 'identity-archive-' + randomUUID() + '.json');
        const temporary = path + '.part';
        const file = await open(temporary, 'wx', 0o600);
        try {
          try {
            await file.writeFile(JSON.stringify(data) + '\n');
            await file.sync();
          } finally {
            await file.close();
          }
          await rename(temporary, path);
        } catch (error) {
          await unlink(temporary).catch(() => undefined);
          throw error;
        }
        console.log(path);
      } finally {
        await logout(pool, token);
      }
    }
  } finally {
    await pool.end();
  }
}

try {
  await main();
} catch (error) {
  const code = error instanceof RequestError ? error.code
    : error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'IDENTITY_OPERATION_FAILED';
  console.error(code);
  process.exitCode = 1;
}
