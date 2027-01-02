import type { FastifyRequest } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { platform } from '../../../packages/contracts/src/distribution-update-v1.ts';
import { transaction } from '../../../packages/shared/src/database.ts';
import { assessLicence } from './licensing.ts';
import { publisherCheckpoint } from './publisher.ts';
import { publishProfiles } from './regulatory.ts';
import { exportRecords, pendingConstitution, recordConstitution, renewLicence } from './records.ts';
import { requireMigrations } from '../../../packages/shared/src/database.ts';
import { createHttpApp, RequestError, verifyPrivateStorage } from '../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from './config.ts';
import { civilToday, listProfiles } from './profile.ts';
import { activateForSetup, activationStore, autoRenew } from './activate.ts';
import { availableUpdate } from './update-availability.ts';
import { prepareUpdate } from './update-stage.ts';
import { cancelScheduledUpdate, scheduleForm, scheduleUpdate, updateProgress } from './update-plan.ts';
import { ensureInstanceKey, readChallenge } from './instance.ts';
import { bindInstallationMode, installed, setup } from './setup.ts';
import { login, logout, readSession, requireSession, requireTechnicalAdmin, sessionCookie } from './session.ts';
import { registerImports } from './takeover/import-http.ts';
import { registerIdentity } from './identity/http.ts';
import { initialEnrolmentAccount } from './identity/enrol.ts';
import { initialSecurityCookie, registerInitialSecurity } from './initial-security.ts';
import { registerGovernance } from './governance/http.ts';
import { registerBeneficiaries } from './governance/beneficiaries-http.ts';
import { registerFinance } from './finance/http.ts';
import { registerConfiguration } from './configuration/http.ts';
import { registerActivities } from './activities/http.ts';
import { registerAttestations } from './activities/attestation-http.ts';
import { registerFamily } from './family/http.ts';
import { registerDashboard } from './dashboard/http.ts';
import { homePage, registerSite } from './site/http.ts';
import { registerCommunication } from './communication/http.ts';
import { registerDebts } from './debts/http.ts';
import { registerArchives } from './archives/http.ts';
import { registerRequests } from './requests/http.ts';
import { registerAssets } from './assets/http.ts';
import { registerDocuments } from './documents/http.ts';
import { registerDataRights } from './identity/rights.ts';
import { registerTakeover } from './takeover/http.ts';
import { registerUiAssets } from '../../../packages/ui/src/assets.ts';
import { stylesheet } from '../../../packages/ui/src/styles.ts';
import { registerCards } from './cards/http.ts';
import { registerOperator } from './operator/http.ts';
import { registerEdition } from './edition.ts';
import { registerFrame } from './shell/context.ts';
import { auditPage, consolePage, language, loginPage, notice, page, t } from './view.ts';
import { setupPage, wizardScript } from './setup-view.ts';

type Config = AssociationConfig;
const formSchema = z.record(z.string(), z.string());
const updateFailure = z.enum(['UPDATE_NOT_AVAILABLE', 'UPDATE_ALREADY_IN_PROGRESS', 'PACKAGE_ALTERED',
  'UPDATE_DATABASE_INCOMPATIBLE', 'UPDATE_SPACE_INSUFFICIENT', 'UPDATE_MEMORY_INSUFFICIENT', 'NODE_VERSION_UNSUPPORTED']);
const scheduleFailure = z.union([updateFailure, z.enum(['UPDATE_STAGE_REQUIRED', 'UPDATE_GUIDED_INSTALL_REQUIRED',
  'UPDATE_SCHEDULE_DATE', 'UPDATE_SOURCE_DATABASE_FORBIDDEN', 'UPDATE_PLATFORM_MISMATCH', 'UPDATE_TARGET_NOT_EMPTY'])]);

function installationForm(body: unknown) {
  const parsed = formSchema.safeParse(body);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INSTALLATION');
  const {
    setupSecret, licenceKey, disciplines, approval, seasonStart, seasonEnd, fiscalStart, fiscalEnd,
    'technical-audit': audit, periods, installationMode, foundedOn, approvedOn, operatingFrom,
    registration, statutes, statutesDate, ...fields
  } = parsed.data;
  // The wizard hides the proofs of a structure in constitution: whatever was typed there before is not a proof.
  const preparing = installationMode === 'preparing';
  return {
    setupSecret,
    licenceKey,
    input: {
      ...fields,
      ...(preparing ? { preparing } : {
        registration, statutes, statutesDate, approval: approval?.trim() || undefined,
      }),
      takeover: installationMode === 'existing' ? { foundedOn: foundedOn || undefined,
        approvedOn: approvedOn || undefined, operatingFrom: operatingFrom || undefined } : undefined,
      disciplines: (disciplines ?? '').split(/\r?\n/).map((item) => item.trim()).filter(Boolean),
      season: seasonStart || seasonEnd ? { start: seasonStart, end: seasonEnd } : undefined,
      fiscalYear: fiscalStart || fiscalEnd ? { start: fiscalStart, end: fiscalEnd } : undefined,
      capabilities: [audit === 'yes' ? 'technical-audit' : '', periods === 'yes' ? 'periods' : ''].filter(Boolean),
    },
  };
}

type Period = RowDataPacket & { kind: string; starts_on: string; ends_on: string };
type Audit = RowDataPacket & { action: string; occurred_at: string };

export async function createAssociationApp(pool: Pool, config: Config, options: {
  appRoot: string; migrations: URL; starting?: () => boolean; checkingStartup?: () => boolean; environment?: NodeJS.ProcessEnv;
}) {
  await requireMigrations(pool, 'nassij', options.migrations);
  await verifyPrivateStorage(config.privateStorage, options.appRoot);
  config.instanceKey = (await ensureInstanceKey(config.privateStorage)).thumbprint;
  const state = await installed(pool);
  if (state && (state.mode !== config.mode || state.id !== config.installationId)) {
    throw new Error('INSTALLATION_CONFIGURATION_MISMATCH');
  }

  await transaction(pool, async (db) => {
    await bindInstallationMode(db, config.mode);
    if (config.mode === 'production') {
      await publisherCheckpoint(db, 'nassij-licence-trust-v1', config.trust, true);
      await publisherCheckpoint(db, 'nassij-regulatory-v1', config.publication, true);
      await publishProfiles(db, config.publication);
    }
  });
  const app = await createHttpApp(config.proxyPeers, '', (url, code) => {
    const lang = language({ lang: new URL(url, 'http://local').searchParams.get('lang') ?? undefined });
    return page(lang, ['Page indisponible', 'الصفحة غير متاحة'], notice(lang, code) + '<p><a href="/dashboard?lang=' + lang + '">' +
      t(lang, ['Retour à l’accueil', 'العودة إلى الرئيسية']) + '</a></p>', config.mode === 'recette');
  });
  const starting = options.starting;
  if (starting) app.addHook('onRequest', async (request, reply) => {
    if (starting() && !(options.checkingStartup?.() && request.url === '/health')) {
      return reply.code(503).header('retry-after', '10').send({ status: 'updating' });
    }
  });
  const recette = config.mode === 'recette';
  const secure = config.origin.startsWith('https:');
  if (secure) app.addHook('onRequest', async (_request, reply) => {
    reply.header('strict-transport-security', 'max-age=31536000');
  });
  const token = (request: FastifyRequest) => readSession(request.headers.cookie, secure);
  const langPath = (path: string, request: FastifyRequest) => path + '?lang=' + language(request.query);
  const requireOrigin = async (request: FastifyRequest) => {
    if (request.headers.origin !== config.origin) throw new RequestError(403, 'ORIGIN_DENIED');
  };
  const rateLimit = { max: 8, timeWindow: '1 minute' };
  const updateHome = options.environment?.NASSIJ_INSTALL_HOME;
  const vps = options.environment?.NASSIJ_SYSTEMD_GUIDED === '1';
  const profiles = () => listProfiles(pool, civilToday(), config.mode, config.publication);
  const renewals = activationStore(config.privateStorage);
  const initialMfa = Boolean(config.guidedSetup && config.identityKey);

  registerUiAssets(app);
  registerFrame(app, pool, config, token);

  app.get('/health', async () => {
    await pool.query('SELECT singleton FROM installation_guard WHERE singleton=1');
    return { status: 'ready', application: 'nassij' };
  });
  // Domain proof of an activation in progress: the server reads here the key it was asked to bind.
  app.get('/.well-known/nassij-activation/:challenge', async (request, reply) => {
    const { challenge } = z.object({ challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).parse(request.params);
    const proof = await readChallenge(config.privateStorage);
    if (proof !== challenge) throw new RequestError(404, 'NOT_FOUND');
    return reply.type('text/plain; charset=utf-8').send(config.instanceKey);
  });
  app.get('/wizard.js', async (_request, reply) => reply.type('text/javascript; charset=utf-8').send(wizardScript));
  app.get('/base.css', async (_request, reply) => reply.type('text/css; charset=utf-8').send(stylesheet()));
  app.get('/install', async (request, reply) => {
    if (await installed(pool)) return reply.redirect(langPath(initialMfa && await initialEnrolmentAccount(pool, config.installationId)
      ? '/install/security' : '/login', request));
    return reply.type('text/html; charset=utf-8').send(setupPage(language(request.query), await profiles(), config, {}, '/install'));
  });
  app.get('/', async (request, reply) => {
    const lang = language(request.query);
    if (await installed(pool)) {
      if (initialMfa && await initialEnrolmentAccount(pool, config.installationId)) {
        return reply.redirect(langPath('/install/security', request));
      }
      const home = await homePage(pool, config, token(request), request.query, request.headers.cookie);
      if (home) return reply.header('content-security-policy', home.csp).type('text/html; charset=utf-8').send(home.html);
      if (token(request)) return reply.redirect(langPath('/private', request));
      return reply.type('text/html; charset=utf-8').send(loginPage(lang, recette, undefined, Boolean(config.identityKey)));
    }
    return reply.type('text/html; charset=utf-8').send(setupPage(lang, await profiles(), config));
  });

  // Once the public site holds "/", the sign-in form stays reachable here.
  app.get('/login', async (request, reply) => {
    if (!await installed(pool)) return reply.redirect(langPath('/', request));
    if (initialMfa && await initialEnrolmentAccount(pool, config.installationId)) {
      return reply.redirect(langPath('/install/security', request));
    }
    if (token(request)) return reply.redirect(langPath('/private', request));
    return reply.type('text/html; charset=utf-8').send(
      loginPage(language(request.query), recette, undefined, Boolean(config.identityKey), '/login'));
  });

  app.post('/api/v1/installation', { preHandler: requireOrigin, config: { rateLimit } }, async (request, reply) => {
    const secret = request.headers['x-nassij-setup'];
    await setup(pool, config, typeof secret === 'string' ? secret : undefined, request.body);
    return reply.code(201).send({ installed: true });
  });

  app.post('/setup', { preHandler: requireOrigin, config: { rateLimit } }, async (request, reply) => {
    try {
      const { setupSecret, licenceKey, input } = installationForm(request.body);
      const invite = await setup(pool, config, setupSecret, input, { initialMfa, obtainLicence: config.licenceServer
        ? (nature) => activateForSetup(config, renewals, licenceKey, nature) : undefined });
      if (invite) {
        return reply.header('set-cookie', initialSecurityCookie(secure, invite.invitation))
          .redirect(langPath('/install/security', request), 303);
      }
      return reply.redirect(langPath('/', request), 303);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      return reply.code(error.status).type('text/html; charset=utf-8').send(
        setupPage(language(request.query), await profiles(), config,
          { code: error.code, licence: formSchema.safeParse(request.body).data?.licence }),
      );
    }
  });

  app.post('/login', { preHandler: requireOrigin, config: { rateLimit } }, async (request, reply) => {
    try {
      const newToken = await login(pool, request.body, config.setupSecret, token(request), config.identityKey);
      return reply.header('set-cookie', sessionCookie(secure, newToken)).redirect(langPath('/private', request), 303);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      return reply.code(error.status).type('text/html; charset=utf-8').send(loginPage(language(request.query), recette, error.code, Boolean(config.identityKey), '/login'));
    }
  });

  app.post('/logout', { preHandler: requireOrigin }, async (request, reply) => {
    await logout(pool, token(request));
    return reply.header('set-cookie', sessionCookie(secure)).redirect(langPath('/', request), 303);
  });

  app.get('/private', async (request, reply) => {
    try {
      const account = await requireSession(pool, token(request));
      if (account.role === 'individual') return reply.redirect(langPath('/identity', request));
      if (account.role === 'scanner') return reply.redirect(langPath('/scan', request));
      await requireTechnicalAdmin(pool, token(request), Boolean(config.identityKey));
    } catch (error) {
      if (!(error instanceof RequestError) || error.status !== 401) throw error;
      return reply.header('set-cookie', sessionCookie(secure)).redirect(langPath('/login', request), 303);
    }
    const activation = await installed(pool);
    const licence = await assessLicence(activation?.licence_token, config);
    const update = licence.state === 'valid' || licence.state === 'expiring' ? await availableUpdate(config) : undefined;
    const [periods] = await pool.query<Period[]>(
      'SELECT kind, starts_on, ends_on FROM organisation_period ORDER BY starts_on, kind',
    );
    return reply.type('text/html; charset=utf-8').send(
      consolePage(language(request.query), recette, periods, licence.state,
        z.object({ licenceError: z.enum(['LICENCE_INVALID', 'LICENCE_RENEWAL_CONFLICT', 'LICENCE_EDITION_INCOMPATIBLE',
          'INVALID_INPUT', 'PROFILE_INCONSISTENT', 'ALREADY_EXISTS', 'LICENCE_MUTATIONS_UNAVAILABLE',
          'REGULATORY_CONTEXT_STALE']) }).safeParse(request.query).data?.licenceError,
        update && { ...update, portal: config.clientPortal, vps, schedulable: Boolean(updateHome) && process.platform === 'linux' },
        z.object({ updateStatus: z.string().max(80) }).safeParse(request.query).data?.updateStatus,
        updateHome ? await updateProgress(updateHome) : undefined, await pendingConstitution(pool, config)),
    );
  });

  app.post('/private/updates/prepare', { preHandler: requireOrigin, config: { rateLimit } }, async (request, reply) => {
    await requireTechnicalAdmin(pool, token(request), Boolean(config.identityKey));
    const parsed = z.strictObject({ platform }).safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
    const activation = await installed(pool);
    const licence = await assessLicence(activation?.licence_token, config);
    const go = (status: string) => reply.redirect(langPath('/private', request) + '&updateStatus=' + status, 303);
    if (licence.state !== 'valid' && licence.state !== 'expiring') return go('UPDATE_NOT_AVAILABLE');
    try {
      await prepareUpdate(pool, config, parsed.data.platform);
      return go('UPDATE_STAGED');
    } catch (error) {
      const message = error instanceof Error ? error.message : undefined;
      return go(updateFailure.safeParse(message).data ?? 'UPDATE_DOWNLOAD_FAILED');
    }
  });

  app.post('/private/updates/schedule', { preHandler: requireOrigin, config: { rateLimit } }, async (request, reply) => {
    const account = await requireTechnicalAdmin(pool, token(request), true);
    const parsed = scheduleForm.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
    const go = (status: string) => reply.redirect(langPath('/private', request) + '&updateStatus=' + status, 303);
    if (!updateHome || !options.environment) return go('UPDATE_GUIDED_INSTALL_REQUIRED');
    const activation = await installed(pool);
    const licence = await assessLicence(activation?.licence_token, config);
    if (licence.state !== 'valid' && licence.state !== 'expiring') return go('UPDATE_NOT_AVAILABLE');
    try {
      await scheduleUpdate(pool, config, options.environment, account, parsed.data);
      return go('UPDATE_SCHEDULED');
    } catch (error) {
      return go(scheduleFailure.safeParse(error instanceof Error ? error.message : undefined).data ?? 'UPDATE_TARGET_UNAVAILABLE');
    }
  });

  app.post('/private/updates/cancel', { preHandler: requireOrigin, config: { rateLimit } }, async (request, reply) => {
    await requireTechnicalAdmin(pool, token(request), true);
    const parsed = z.strictObject({ id: z.uuid() }).safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
    const path = langPath('/private', request) + '&updateStatus=';
    if (!updateHome || !options.environment) return reply.redirect(path + 'UPDATE_GUIDED_INSTALL_REQUIRED', 303);
    try {
      await cancelScheduledUpdate(options.environment, parsed.data.id);
      return reply.redirect(path + 'UPDATE_CANCELLED', 303);
    } catch {
      return reply.redirect(path + 'UPDATE_ALREADY_IN_PROGRESS', 303);
    }
  });

  app.post('/private/licence', { preHandler: requireOrigin, config: { rateLimit } }, async (request, reply) => {
    try {
      await renewLicence(pool, config, token(request), request.body);
      return reply.redirect(langPath('/private', request), 303);
    } catch (error) {
      if (!(error instanceof RequestError) || error.status === 401 || error.status === 403) throw error;
      return reply.redirect(langPath('/private', request) + '&licenceError=' + error.code, 303);
    }
  });

  app.post('/private/constitution', { preHandler: requireOrigin, config: { rateLimit } }, async (request, reply) => {
    try {
      const form = formSchema.safeParse(request.body).data ?? {};
      await recordConstitution(pool, config, token(request), { ...form, approval: form.approval?.trim() || undefined });
      return reply.redirect(langPath('/private', request), 303);
    } catch (error) {
      if (!(error instanceof RequestError) || error.status === 401 || error.status === 403) throw error;
      return reply.redirect(langPath('/private', request) + '&licenceError=' + error.code, 303);
    }
  });

  app.post('/private/export', { preHandler: requireOrigin, config: { rateLimit } }, async (request, reply) => {
    const data = await exportRecords(pool, token(request), Boolean(config.identityKey));
    return reply.header('content-disposition', 'attachment; filename="nassij-export-v1.json"').send(data);
  });

  registerOperator(app, pool, config, token, requireOrigin);

  app.get('/private/audit', async (request, reply) => {
    await requireTechnicalAdmin(pool, token(request), Boolean(config.identityKey));
    const [events] = await pool.query<Audit[]>('SELECT action,occurred_at FROM audit_event ORDER BY id DESC LIMIT 100');
    return reply.type('text/html; charset=utf-8').send(auditPage(language(request.query), recette, events));
  });

  app.get('/private/theme.css', async (request, reply) => {
    await requireTechnicalAdmin(pool, token(request), Boolean(config.identityKey));
    const [rows] = await pool.query<(RowDataPacket & { accent: string })[]>('SELECT accent FROM organisation_configuration');
    const accent = rows[0]?.accent ?? '';
    return reply.type('text/css; charset=utf-8').send(/^#[\da-f]{6}$/i.test(accent) ? ':root{--accent:' + accent + '}' : '');
  });
  // Lease renewal needs no cron and no permanent worker: the running server checks hourly whether a day has passed.
  let renewal: Promise<unknown> | undefined;
  const renewIfDue = () => {
    if (options.starting?.() || renewal) return;
    renewal = autoRenew(pool, config, renewals)
      .catch(() => app.log.error({ code: 'LICENCE_RENEWAL_FAILED' }))
      .finally(() => { renewal = undefined; });
  };
  const timer = setInterval(renewIfDue, 3_600_000).unref();
  app.addHook('onReady', async () => renewIfDue());
  app.addHook('onClose', async () => {
    clearInterval(timer);
    await renewal;
  });
  registerInitialSecurity(app, pool, config, requireOrigin);
  registerIdentity(app, pool, config, token, requireOrigin);
  registerGovernance(app, pool, config, token, requireOrigin);
  await registerBeneficiaries(app, pool, config, token, requireOrigin);
  await registerFinance(app, pool, config, token, requireOrigin);
  registerConfiguration(app, pool, config, token, requireOrigin);
  await registerActivities(app, pool, config, token, requireOrigin);
  await registerAttestations(app, pool, config, token, requireOrigin);
  await registerFamily(app, pool, config, token, requireOrigin);
  registerDashboard(app, pool, config, token);
  registerEdition(app, pool, config, token);
  await registerCards(app, pool, config, token, requireOrigin);
  await registerSite(app, pool, config, token, requireOrigin);
  registerCommunication(app, pool, config, token, requireOrigin, options.starting);
  await registerImports(app, pool, config, token, requireOrigin);
  registerTakeover(app, pool, config, token, requireOrigin);
  registerAssets(app, pool, config, token, requireOrigin);
  registerDocuments(app, pool, config, token, requireOrigin);
  registerDataRights(app, pool, config, token, requireOrigin);
  await registerArchives(app, pool, config, token, requireOrigin);
  await registerRequests(app, pool, config, token, requireOrigin);
  registerDebts(app, pool, config, token, requireOrigin);
  return app;
}
