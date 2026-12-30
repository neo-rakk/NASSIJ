import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, mkdir, open, realpath, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, sep } from 'node:path';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { migrate, openDatabase } from '../../../packages/shared/src/database.ts';
import { createHttpApp, readMode, readOrigin, RequestError, secretMatches, verifyPrivateStorage } from '../../../packages/shared/src/runtime.ts';
import { registerUiAssets } from '../../../packages/ui/src/assets.ts';
import { associationConfig, associationDatabase } from './config.ts';
import { smtpEnvironment, smtpSettings, verifySmtp } from './communication/smtp.ts';
import { installationSecrets, requireNodeVersion } from './preflight.ts';
import { field, language, page, t } from './view.ts';
import type { Language, Text } from './view.ts';

const ticketName = 'acces-installation.txt';
const planName = 'installation-en-cours.json';
const configName = 'installation.json';
const configuration = z.strictObject({
  NASSIJ_PUBLIC_ORIGIN: z.string(),
  NASSIJ_PRIVATE_STORAGE: z.string(),
  NASSIJ_MODE: z.enum(['production', 'recette']),
  NASSIJ_INSTALLATION_ID: z.uuid(),
  NASSIJ_SETUP_SECRET: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  NASSIJ_IDENTITY_KEY: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  NASSIJ_DB_HOST: z.string(),
  NASSIJ_DB_PORT: z.string(),
  NASSIJ_DB_NAME: z.string(),
  NASSIJ_DB_USER: z.string(),
  NASSIJ_DB_PASSWORD: z.string(),
  smtp: smtpSettings.optional(),
});
type Settings = z.infer<typeof configuration>;

async function readPrivate(directory: string, name: string) {
  const file = await open(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (!file) return;
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > 16_384 || (info.mode & 0o077) !== 0 ||
      (process.getuid && info.uid !== process.getuid())) throw new Error('INVALID_INSTALLATION_FILE');
    return await file.readFile('utf8');
  } finally { await file.close(); }
}

// An existing plan or ticket is never replaced, including when two Passenger workers start together.
async function createPrivate(directory: string, name: string, value: string) {
  const temporary = join(directory, '.install-' + randomUUID());
  try {
    await writeFile(temporary, value, { flag: 'wx', mode: 0o600 });
    await link(temporary, join(directory, name)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
  } finally { await rm(temporary, { force: true }); }
}

async function settings(directory: string, name: string): Promise<Settings | undefined> {
  const value = await readPrivate(directory, name);
  return value === undefined ? undefined : configuration.parse(JSON.parse(value));
}

export async function bootstrapHome(value: string, appRoot: string) {
  if (!isAbsolute(value)) throw new Error('PRIVATE_INSTALL_HOME_REQUIRED');
  const directory = await realpath(value);
  if (directory.split(sep).some((part) => part.toLowerCase() === 'public_html')) {
    throw new Error('PRIVATE_INSTALL_HOME_REQUIRED');
  }
  await verifyPrivateStorage(directory, appRoot);
  return directory;
}

const toEnvironment = ({ smtp, ...config }: Settings) => ({ ...config, ...smtpEnvironment(smtp) });
export async function webInstalledSettings(home: string) {
  const config = await settings(home, configName);
  return config && toEnvironment(config);
}

const messages: Record<string, Text> = {
  SETUP_ACCESS_DENIED: ['Vérifiez le code dans le fichier privé acces-installation.txt.', 'تحققوا من الرمز في الملف الخاص acces-installation.txt.'],
  DATABASE_FIELDS_INVALID: ['Vérifiez les trois champs de la base de données.', 'تحققوا من الحقول الثلاثة لقاعدة البيانات.'],
  DATABASE_UNREACHABLE: ['Vérifiez la base et les droits de son utilisateur dans le panneau d’hébergement.',
    'تحققوا من قاعدة البيانات وصلاحيات مستخدمها في لوحة الاستضافة.'],
  DATABASE_NOT_EMPTY: ['Choisissez une base dédiée et vide. Pour une reprise, utilisez la procédure de restauration.',
    'اختاروا قاعدة بيانات مخصصة وفارغة. للاسترجاع، اتبعوا إجراء الاستعادة.'],
  DATABASE_ENGINE_UNSUPPORTED: ['Choisissez une base MariaDB dans votre panneau d’hébergement.',
    'اختاروا قاعدة بيانات MariaDB في لوحة الاستضافة.'],
  EDITOR_PUBLICATION_REQUIRED: ['Les documents signés de l’éditeur sont requis pour préparer cette installation.',
    'يلزم توفر الوثائق الموقعة من الناشر لإعداد هذا التثبيت.'],
  PREPARATION_IN_PROGRESS: ['Une préparation existe déjà. Rechargez la page pour la reprendre.',
    'يوجد إعداد سابق. أعيدوا تحميل الصفحة لاستئنافه.'],
  MIGRATIONS_FAILED: ['La préparation n’a pas abouti. Vous pouvez la reprendre depuis cet écran.',
    'لم يكتمل الإعداد. يمكنكم استئنافه من هذه الشاشة.'],
  SMTP_CONFIGURATION_INVALID: ['Complétez les informations SMTP ou laissez tous les champs de courriel vides.',
    'أكملوا بيانات SMTP أو اتركوا جميع حقول البريد فارغة.'],
  SMTP_CONNECTION_DENIED: ['Vérifiez le serveur SMTP, le chiffrement et les identifiants auprès de votre hébergeur.',
    'تحققوا من خادم SMTP والتشفير وبيانات الدخول لدى مزود الاستضافة.'],
};

function smtpFields(lang: Language) {
  return `<details><summary>${t(lang, ['Courriels SMTP (facultatif)', 'البريد عبر SMTP (اختياري)'])}</summary>
    <p>${t(lang, ['Utilisez les informations de votre hébergeur. Le contrôle porte sur la connexion et l’authentification.',
      'استخدموا المعلومات التي يقدمها مزود الاستضافة. يتحقق الاختبار من الاتصال والمصادقة.'])}</p>` +
    field(lang, 'smtpHost', ['Serveur SMTP', 'خادم SMTP'], 'maxlength="253" dir="ltr"') +
    field(lang, 'smtpPort', ['Port (465 ou 587 selon votre hébergeur)', 'المنفذ (465 أو 587 حسب الاستضافة)'],
      'inputmode="numeric" maxlength="5"') +
    `<label>${t(lang, ['Chiffrement de la connexion', 'تشفير الاتصال'])}<select name="smtpSecurity">
      <option value=""></option>
      <option value="tls">${t(lang, ['TLS dès la connexion', 'اتصال TLS منذ البداية'])}</option>
      <option value="starttls">STARTTLS</option></select></label>` +
    field(lang, 'smtpUser', ['Identifiant SMTP', 'معرّف SMTP'], 'maxlength="254" autocomplete="off"') +
    field(lang, 'smtpPassword', ['Mot de passe SMTP', 'كلمة مرور SMTP'], 'type="password" maxlength="1024" autocomplete="off"') +
    field(lang, 'smtpFrom', ['Adresse d’expédition', 'عنوان المرسل'], 'type="email" maxlength="254"') + '</details>';
}

function bootstrapPage(lang: Language, recette: boolean, state: { resume?: boolean; ready?: boolean; error?: string }) {
  const instruction = state.ready
    ? `<p>${t(lang, ['Base préparée. Redémarrez l’application Node.js dans votre panneau d’hébergement, puis revenez ici.',
      'تم إعداد قاعدة البيانات. أعيدوا تشغيل تطبيق Node.js في لوحة الاستضافة ثم عودوا إلى هذه الصفحة.'])}</p>
      <p><a href="/install?lang=${lang}">${t(lang, ['Reprendre l’installation', 'استئناف التثبيت'])}</a></p>`
    : `<p>${t(lang, ['Ouvrez le fichier acces-installation.txt dans le dossier privé choisi dans le panneau d’hébergement.',
      'افتحوا الملف acces-installation.txt في المجلد الخاص المحدد في لوحة الاستضافة.'])}</p>
      <form method="post" action="/install?lang=${lang}">
      ${field(lang, 'code', ['Code d’accès à l’installation', 'رمز الوصول إلى التثبيت'],
        'required type="password" autocomplete="off" maxlength="43" dir="ltr"')}
      ${state.resume ? '' : field(lang, 'database', ['Nom de la base MariaDB', 'اسم قاعدة بيانات MariaDB'], 'required maxlength="64"') +
        field(lang, 'user', ['Utilisateur de la base', 'مستخدم قاعدة البيانات'], 'required maxlength="128"') +
        field(lang, 'password', ['Mot de passe de la base', 'كلمة مرور قاعدة البيانات'],
          'required type="password" autocomplete="off" maxlength="1024"') + smtpFields(lang)}
      <button>${t(lang, state.resume ? ['Reprendre la préparation', 'استئناف الإعداد'] :
        ['Vérifier et préparer la base', 'التحقق من قاعدة البيانات وإعدادها'])}</button></form>`;
  const error = state.error && messages[state.error];
  return page(lang, ['Installer NASSIJ', 'تثبيت نسيج'],
    (error ? `<p role="alert" class="error">${t(lang, error)}</p>` : '') + instruction, recette, '/install');
}

const fields = z.strictObject({ code: z.string().max(43), database: z.string().max(64).optional(),
  user: z.string().min(1).max(128).optional(), password: z.string().min(1).max(1024).optional(),
  smtpHost: z.string().trim().max(253).optional(), smtpPort: z.string().trim().max(5).optional(),
  smtpSecurity: z.string().max(10).optional(), smtpUser: z.string().max(254).optional(),
  smtpPassword: z.string().max(1024).optional(), smtpFrom: z.string().trim().max(254).optional() });

export async function createBootstrap(home: string, appRoot: string, migrations: URL, environment = process.env) {
  requireNodeVersion();
  const mode = readMode(environment.NASSIJ_MODE ?? 'production');
  const origin = readOrigin(environment.NASSIJ_PUBLIC_ORIGIN, mode);
  const storage = join(home, 'private');
  await mkdir(storage, { mode: 0o700, recursive: true });
  await verifyPrivateStorage(storage, appRoot);
  await createPrivate(home, ticketName, installationSecrets().setupSecret + '\n');
  const code = (await readPrivate(home, ticketName))?.trim();
  if (!code || !/^[A-Za-z0-9_-]{43}$/.test(code)) throw new Error('INVALID_INSTALLATION_FILE');
  const app = await createHttpApp();
  registerUiAssets(app);
  const recette = mode === 'recette';
  app.get('/health', (_request, reply) => reply.code(503).send({ status: 'installation-required', application: 'nassij' }));
  app.get('/', (request, reply) => reply.redirect('/install?lang=' + language(request.query)));
  app.get('/install', async (request, reply) => reply.type('text/html; charset=utf-8').send(bootstrapPage(language(request.query), recette,
    { ready: Boolean(await webInstalledSettings(home)), resume: Boolean(await settings(home, planName)) })));
  app.post('/install', { config: { rateLimit: { max: 8, timeWindow: '1 minute' } } }, async (request, reply) => {
    const lang = language(request.query);
    const render = (status: number, state: Parameters<typeof bootstrapPage>[2]) =>
      reply.code(status).type('text/html; charset=utf-8').send(bootstrapPage(lang, recette, state));
    if (request.headers.origin !== origin) throw new RequestError(403, 'ORIGIN_DENIED');
    const submitted = fields.safeParse(request.body);
    if (!submitted.success) return render(422, { error: 'DATABASE_FIELDS_INVALID' });
    const data = submitted.data;
    if (!secretMatches(data.code, code)) return render(403, { error: 'SETUP_ACCESS_DENIED' });
    if (await webInstalledSettings(home)) return render(200, { ready: true });
    let plan = await settings(home, planName);
    if (!plan) {
      const secrets = installationSecrets();
      const smtpInput = { host: data.smtpHost, port: data.smtpPort, security: data.smtpSecurity,
        user: data.smtpUser, password: data.smtpPassword, from: data.smtpFrom };
      const hasSmtp = Object.values(smtpInput).some(Boolean);
      const smtp = hasSmtp ? smtpSettings.safeParse(smtpInput).data : undefined;
      if (hasSmtp && !smtp) return render(422, { error: 'SMTP_CONFIGURATION_INVALID' });
      const proposed = configuration.safeParse({
        NASSIJ_PUBLIC_ORIGIN: origin, NASSIJ_MODE: mode, NASSIJ_PRIVATE_STORAGE: storage,
        NASSIJ_INSTALLATION_ID: secrets.installationId, NASSIJ_SETUP_SECRET: code, NASSIJ_IDENTITY_KEY: secrets.identityKey,
        NASSIJ_DB_HOST: environment.NASSIJ_DB_HOST ?? '127.0.0.1', NASSIJ_DB_PORT: environment.NASSIJ_DB_PORT ?? '3306',
        NASSIJ_DB_NAME: data.database, NASSIJ_DB_USER: data.user, NASSIJ_DB_PASSWORD: data.password, smtp,
      });
      if (!proposed.success) return render(422, { error: 'DATABASE_FIELDS_INVALID' });
      const candidate = { ...environment, ...toEnvironment(proposed.data) };
      const config = await associationConfig(candidate).catch(() => undefined);
      if (!config || mode === 'production' && (!config.trust || !config.publication)) {
        return render(409, { error: 'EDITOR_PUBLICATION_REQUIRED' });
      }
      let pool: ReturnType<typeof openDatabase> | undefined;
      try {
        pool = openDatabase(associationDatabase(candidate));
        const [versions] = await pool.query<(RowDataPacket & { version: string })[]>('SELECT VERSION() AS version');
        if (!versions[0]?.version.includes('MariaDB')) return render(409, { error: 'DATABASE_ENGINE_UNSUPPORTED' });
        const [tables] = await pool.query<RowDataPacket[]>(
          'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() LIMIT 1');
        if (tables.length) return render(409, { error: 'DATABASE_NOT_EMPTY' });
      } catch {
        return render(422, { error: 'DATABASE_UNREACHABLE' });
      } finally { await pool?.end(); }
      if (config.mail && 'transport' in config.mail && !await verifySmtp(config.mail)) {
        return render(422, { error: 'SMTP_CONNECTION_DENIED' });
      }
      await createPrivate(home, planName, JSON.stringify(proposed.data) + '\n');
      plan = (await settings(home, planName))!;
    }
    if (data.database && (data.database !== plan.NASSIJ_DB_NAME || data.user !== plan.NASSIJ_DB_USER ||
      data.password !== plan.NASSIJ_DB_PASSWORD)) {
      return render(409, { resume: true, error: 'PREPARATION_IN_PROGRESS' });
    }
    const env = { ...environment, ...toEnvironment(plan) };
    const pool = openDatabase(associationDatabase(env));
    try {
      await migrate(pool, 'nassij', migrations);
      await link(join(home, planName), join(home, configName)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      });
      return render(200, { ready: true });
    } catch {
      return render(500, { resume: true, error: 'MIGRATIONS_FAILED' });
    } finally { await pool.end(); }
  });
  return app;
}
