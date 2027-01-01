import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { canonicalDomain } from '../../../packages/contracts/src/domain.ts';
import { editionSchema, signLease, thumbprint } from '../../../packages/contracts/src/licence-v3.ts';
import { activationRequestV2, signLicenceV2 } from '../../../packages/contracts/src/licence-v2.ts';
import { activationRequest, signLicence } from '../../../packages/contracts/src/licence-v1.ts';
import { requireMigrations } from '../../../packages/shared/src/database.ts';
import { createHttpApp, RequestError, secretMatches } from '../../../packages/shared/src/runtime.ts';
import { registerCommerce } from './commerce.ts';
import { registerEditor } from './editor.ts';
import { registerPortal } from './portal.ts';
import { registerPublicSite } from './public-site.ts';
import { registerPreinscription } from './preinscription.ts';
import type { Preinscription } from './preinscription.ts';
import { fetchDomainProof } from './domain-proof.ts';
import { dispatchMail, queueReminders } from './mail.ts';
import type { Mail } from './mail.ts';
import type { ProofFetcher } from './domain-proof.ts';
import type { licenceConfig } from './config.ts';
import { slickPay } from './slickpay.ts';

type Recette = Extract<Awaited<ReturnType<typeof licenceConfig>>, { mode: 'recette' }>;
type Config = { mode: 'production'; origin?: string; basePath?: string; proxyPeers?: ReadonlySet<string> }
  | Omit<Recette, 'leaseSeconds' | 'origin' | 'basePath' | 'distributionDirectory' | 'operatorKey' | 'mail' | 'proxyPeers' | 'slickPay'> &
    { leaseSeconds?: number; origin?: string; basePath?: string; distributionDirectory?: string; operatorKey?: Buffer;
      mail?: Mail; proxyPeers?: ReadonlySet<string>; slickPay?: Recette['slickPay'] };

// Sent shortly after the act that queued them, then retried every minute; no separate worker.
function deliverNotices(app: Awaited<ReturnType<typeof createHttpApp>>, pool: Pool, mail: Mail) {
  let running = Promise.resolve();
  const run = () => {
    running = running.then(() => queueReminders(pool)).then(() => dispatchMail(pool, mail))
      .catch(() => console.error('Serveur de licences : MAIL_DISPATCH_FAILED'));
  };
  const timer = setInterval(run, 60_000);
  timer.unref();
  app.addHook('onResponse', async (request) => {
    if (request.method === 'POST') run();
  });
  app.addHook('onClose', async () => {
    clearInterval(timer);
    await running;
  });
}

export async function createLicenceApp(pool: Pool, config: Config, migrations: URL,
  options: { verifyDomain?: ProofFetcher; preinscription?: Preinscription; slickPayTransport?: typeof fetch } = {}) {
  await requireMigrations(pool, 'licence', migrations);
  await pool.execute('INSERT IGNORE INTO licence_environment VALUES (1,?)', [config.mode]);
  const [store] = await pool.query<(RowDataPacket & { environment: string })[]>(
    'SELECT environment FROM licence_environment WHERE singleton=1',
  );
  if (store[0]?.environment !== config.mode) throw new Error('LICENCE_ENVIRONMENT_MISMATCH');
  const app = await createHttpApp(config.proxyPeers, config.basePath);
  app.get('/health', async () => {
    await pool.query('SELECT 1');
    return { status: 'ready', application: 'licence-server' };
  });
  if (options.preinscription && config.origin !== undefined) {
    registerPreinscription(app, () => config.origin!, options.preinscription);
    if (config.mode === 'production') registerPublicSite(app, { portal: false, preinscription: true });
  }
  // Production stays closed: no publisher key ceremony, terms or payment provider has been qualified.
  if (config.mode === 'recette') {
    const payment = config.slickPay ? slickPay(config.slickPay, options.slickPayTransport) : undefined;
    const sale = { termsVersion: 'recette-1', offerUnqualified: Boolean(payment) };
    const accounts = { factorKey: config.operatorKey, mail: config.mail,
      // Links in messages carry the folder of the site.
      origin: () => config.origin === undefined ? undefined : config.origin + (config.basePath ?? '') };
    registerCommerce(app, pool, { privateKey: config.privateKey, keyId: config.keyId,
      distributionDirectory: config.origin ? config.distributionDirectory : undefined,
      leaseSeconds: config.leaseSeconds ?? 7 * 86400, verifyDomain: options.verifyDomain ?? fetchDomainProof }, sale,
    accounts);
    if (config.mail) deliverNotices(app, pool, config.mail);
    // The pages need the public address of the site, to refuse forms sent from elsewhere.
    if (config.origin !== undefined) {
      registerPortal(app, pool, config, sale, accounts, Boolean(options.preinscription), payment);
      // The publisher area exists only with the key that protects its second factors.
      if (config.operatorKey) registerEditor(app, pool,
        { get origin() { return config.origin; }, basePath: config.basePath, operatorKey: config.operatorKey }, payment);
    }
    // Recette only: a lease without customer, order or domain proof, for tests of the instance alone.
    app.post('/api/v3/recette/leases', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
      if (!secretMatches(request.headers.authorization, 'Bearer ' + config.issueSecret)) {
        throw new RequestError(403, 'ISSUANCE_DENIED');
      }
      const parsed = z.strictObject({ installationId: z.uuid(), edition: editionSchema, domain: z.string().max(253),
        instanceKey: thumbprint }).safeParse(request.body);
      const domain = parsed.success ? canonicalDomain(parsed.data.domain, true) : undefined;
      if (!parsed.success || !domain) throw new RequestError(422, 'INVALID_ACTIVATION_REQUEST');
      const now = Math.floor(Date.now() / 1000);
      const token = await signLease({
        ...parsed.data, domain, version: 3, environment: 'recette', iss: 'urn:nassij:licences:recette',
        aud: 'nassij-installation', sub: parsed.data.installationId, jti: randomUUID(), iat: now, nbf: now, exp: now + 86400,
        titleId: randomUUID(), holderId: randomUUID(), term: 'annual', titleUntil: now + 86400, softwareVersion: '0.1.0',
        generation: 1,
      }, config.privateKey, config.keyId);
      return reply.code(201).send({ version: 3, environment: 'recette', token });
    });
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
