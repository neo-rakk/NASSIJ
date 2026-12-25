import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { activationRequestV2, signLicenceV2 } from '../../../packages/contracts/src/licence-v2.ts';
import { activationRequest, signLicence } from '../../../packages/contracts/src/licence-v1.ts';
import { requireMigrations } from '../../../packages/shared/src/database.ts';
import { createHttpApp, RequestError, secretMatches } from '../../../packages/shared/src/runtime.ts';
import type { licenceConfig } from './config.ts';

type Config = Awaited<ReturnType<typeof licenceConfig>>;

export async function createLicenceApp(pool: Pool, config: Config, migrations: URL) {
  await requireMigrations(pool, 'licence', migrations);
  await pool.execute('INSERT IGNORE INTO licence_environment VALUES (1,?)', [config.mode]);
  const [store] = await pool.query<(RowDataPacket & { environment: string })[]>(
    'SELECT environment FROM licence_environment WHERE singleton=1',
  );
  if (store[0]?.environment !== config.mode) throw new Error('LICENCE_ENVIRONMENT_MISMATCH');
  const app = await createHttpApp();
  app.get('/health', async () => {
    await pool.query('SELECT 1');
    return { status: 'ready', application: 'licence-server' };
  });
  if (config.mode === 'recette') {
    for (const version of [1, 2] as const) {
      app.post('/api/v' + version + '/recette/licences', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
        async (request, reply) => {
          if (!secretMatches(request.headers.authorization, 'Bearer ' + config.issueSecret)) {
            throw new RequestError(403, 'ISSUANCE_DENIED');
          }
          const parsed = (version === 1 ? activationRequest : activationRequestV2).safeParse(request.body);
          if (!parsed.success) throw new RequestError(422, 'INVALID_ACTIVATION_REQUEST');
          const id = randomUUID();
          const now = Math.floor(Date.now() / 1000);
          const expiry = now + 86400;
          const claims = {
            environment: 'recette', iss: 'urn:nassij:licences:recette', aud: 'nassij-installation',
            sub: parsed.data.installationId, jti: id, iat: now, nbf: now, exp: expiry,
          } as const;
          const token = parsed.data.version === 1
            ? await signLicence({ ...parsed.data, ...claims }, config.privateKey, config.keyId)
            : await signLicenceV2({ ...parsed.data, ...claims }, config.privateKey, config.keyId);
          await pool.execute(
            `INSERT INTO licence_issuance VALUES (?,?,'recette',?,
              TIMESTAMPADD(SECOND,?,'1970-01-01'),TIMESTAMPADD(SECOND,?,'1970-01-01'))`,
            [id, parsed.data.installationId, config.keyId, now, expiry],
          );
          return reply.code(201).send({ version, environment: 'recette', token });
        });
    }
  }
  return app;
}
