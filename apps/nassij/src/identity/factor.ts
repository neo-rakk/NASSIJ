import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { readFactor, totpStep } from '../../../../packages/shared/src/totp.ts';

export { authenticator, encryptFactor, readFactor, totpStep } from '../../../../packages/shared/src/totp.ts';

export async function consumeSecondFactor(db: PoolConnection, account: string, key: Buffer | undefined, code: string | undefined) {
  const [rows] = await db.execute<(RowDataPacket & { factor: Buffer | null; last_step: number | null })[]>(
    'SELECT factor,last_step FROM identity_credential WHERE account_id=? FOR UPDATE', [account],
  );
  const state = rows[0];
  if (!state?.factor || !key || !code) throw new RequestError(401, 'LOGIN_DENIED');
  let step: number | null;
  try {
    step = totpStep(readFactor(state.factor, key, account), code, state.last_step === null ? null : Number(state.last_step));
  } catch {
    throw new RequestError(401, 'LOGIN_DENIED');
  }
  if (step === null) throw new RequestError(401, 'LOGIN_DENIED');
  await db.execute('UPDATE identity_credential SET last_step=? WHERE account_id=?', [step, account]);
}
