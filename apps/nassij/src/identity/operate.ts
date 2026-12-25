import { open, realpath, rename, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { openDatabase, requireMigrations } from '../../../../packages/shared/src/database.ts';
import { readMode, RequestError, verifyPrivateStorage } from '../../../../packages/shared/src/runtime.ts';
import { associationConfig, associationDatabase, parseIdentityKey } from '../config.ts';
import { login, logout } from '../session.ts';
import { installed } from '../setup.ts';
import { identityArchive } from './archive.ts';
import { operatePeople } from './people.ts';

const request = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('operate'), operatorEvidence: z.string(), command: z.unknown() }),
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

try {
  const command = await stdin();
  const pool = openDatabase(associationDatabase());
  try {
    await requireMigrations(pool, 'nassij', new URL('../../migrations/', import.meta.url));
    if (command.mode === 'operate') {
      const data = await operatePeople(pool, await associationConfig(), command.command,
        { channel: 'local', evidence: command.operatorEvidence });
      console.log(JSON.stringify(data));
    } else {
      const mode = readMode(process.env.NASSIJ_MODE);
      const state = await installed(pool);
      if (!state || state.id !== process.env.NASSIJ_INSTALLATION_ID || state.mode !== mode) {
        throw new Error('INSTALLATION_CONFIGURATION_MISMATCH');
      }
      const privatePath = await realpath(z.string().min(1).parse(process.env.NASSIJ_PRIVATE_STORAGE));
      await verifyPrivateStorage(privatePath, fileURLToPath(new URL('../../', import.meta.url)));
      const setupSecret = z.string().min(32).parse(process.env.NASSIJ_SETUP_SECRET);
      const token = await login(pool, command.credentials, setupSecret, undefined, parseIdentityKey(process.env.NASSIJ_IDENTITY_KEY));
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
} catch (error) {
  const code = error instanceof RequestError ? error.code
    : error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'IDENTITY_OPERATION_FAILED';
  console.error(code);
  process.exitCode = 1;
}
