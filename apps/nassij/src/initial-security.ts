import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import QRCode from 'qrcode';
import { z } from 'zod';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from './config.ts';
import { beginEnrolment, completeEnrolment, initialEnrolmentAccount, resumeInitialEnrolment } from './identity/enrol.ts';
import { action, button } from './identity/view.ts';
import { esc, field, language, notice, page, t } from './view.ts';
import type { Language } from './view.ts';

const route = '/install/security';
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const cookieName = (secure: boolean) => secure ? '__Secure-nassij-install' : 'nassij-install-recette';

export function initialSecurityCookie(secure: boolean, invitation?: string) {
  return cookieName(secure) + '=' + (invitation ?? '') + '; Path=/install; HttpOnly; SameSite=Strict; Max-Age=' +
    (invitation ? 3600 : 0) + (secure ? '; Secure' : '');
}

function invitationOf(request: FastifyRequest, secure: boolean) {
  const prefix = cookieName(secure) + '=';
  const candidates = (request.headers.cookie ?? '').split(';').map((item) => item.trim()).filter((item) => item.startsWith(prefix));
  return candidates.length === 1 ? token.safeParse(candidates[0]!.slice(prefix.length)).data : undefined;
}

async function securityPage(lang: Language, recette: boolean, state: {
  invitation?: boolean; error?: string; factor?: { setupKey: string; uri: string }; complete?: boolean;
}) {
  const start = state.invitation ? action(lang, route + '/start',
    button(lang, ['Configurer la double authentification', 'إعداد المصادقة الثنائية'])) : '';
  const resume = action(lang, route + '/resume',
    field(lang, 'code', ['Code d’accès à l’installation', 'رمز الوصول إلى التثبيت'],
      'required type="password" maxlength="256" autocomplete="off"') +
    button(lang, ['Reprendre la configuration', 'استئناف الإعداد']));
  const setup = state.factor && action(lang, route + '/complete',
    `<p>${t(lang, ['Scannez ce code avec votre application d’authentification, ou saisissez la clé affichée sous le code.',
      'امسحوا هذا الرمز بتطبيق المصادقة أو أدخلوا المفتاح المعروض تحته.'])}</p>
      <div role="img" aria-label="${t(lang, ['QR de double authentification', 'رمز المصادقة الثنائية'])}">${await QRCode.toString(state.factor.uri,
        { type: 'svg', width: 192, margin: 4, errorCorrectionLevel: 'M' })}</div>
      <p><code id="initial-mfa-key" dir="ltr">${esc(state.factor.setupKey)}</code></p>` +
    field(lang, 'password', ['Mot de passe administrateur (15 caractères minimum)', 'كلمة مرور المسؤول (15 حرفا على الأقل)'],
      'required type="password" minlength="15" maxlength="128" autocomplete="new-password"') +
    field(lang, 'otp', ['Code à six chiffres', 'الرمز من ستة أرقام'],
      'required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"') +
    button(lang, ['Activer mon compte', 'تفعيل حسابي']));
  const done = `<p>${t(lang, ['Installation terminée. Utilisez un nouveau code pour votre première connexion.',
    'اكتمل التثبيت. استخدموا رمزا جديدا عند تسجيل الدخول لأول مرة.'])}</p>
    <p><a href="/login?lang=${lang}">${t(lang, ['Se connecter', 'تسجيل الدخول'])}</a></p>`;
  return page(lang, ['Sécuriser le compte administrateur', 'تأمين حساب المسؤول'],
    notice(lang, state.error) + (state.complete ? done : setup || start + resume), recette, route);
}

export function registerInitialSecurity(app: FastifyInstance, pool: Pool, config: AssociationConfig,
  requireOrigin: (request: FastifyRequest) => Promise<void>) {
  const key = config.identityKey;
  if (!config.guidedSetup || !key) return;
  const secure = config.origin.startsWith('https:');
  const recette = config.mode === 'recette';
  const enrollment = { kind: 'installation', config } as const;
  const submit = { preHandler: requireOrigin, config: { rateLimit: { max: 8, timeWindow: '1 minute' } } };
  const state = (request: FastifyRequest) => invitationOf(request, secure);

  app.get(route, async (request, reply) => {
    const lang = language(request.query);
    if (!await initialEnrolmentAccount(pool, config.installationId)) return reply.redirect('/login?lang=' + lang);
    return reply.type('text/html; charset=utf-8').send(await securityPage(lang, recette, { invitation: Boolean(state(request)) }));
  });
  app.post(route + '/resume', submit, async (request, reply) => {
    const lang = language(request.query);
    const { code } = z.object({ code: z.string().min(32).max(256).optional() }).catch({}).parse(request.body);
    try {
      const { invitation } = await resumeInitialEnrolment(pool, config, code);
      return reply.header('set-cookie', initialSecurityCookie(secure, invitation)).redirect(route + '?lang=' + lang, 303);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      return reply.code(error.status).type('text/html; charset=utf-8').send(await securityPage(lang, recette, { error: error.code }));
    }
  });
  app.post(route + '/start', submit, async (request, reply) => {
    const lang = language(request.query);
    try {
      const factor = await beginEnrolment(pool, key, { invitation: state(request) }, enrollment);
      return reply.type('text/html; charset=utf-8').send(await securityPage(lang, recette, { factor }));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      return reply.code(error.status).type('text/html; charset=utf-8').send(await securityPage(lang, recette, { error: error.code }));
    }
  });
  app.post(route + '/complete', submit, async (request, reply) => {
    const lang = language(request.query);
    const fields = z.object({ password: z.string().optional(), otp: z.string().optional() }).catch({}).parse(request.body);
    try {
      await completeEnrolment(pool, key, { ...fields, invitation: state(request) }, enrollment);
      return reply.header('set-cookie', initialSecurityCookie(secure)).type('text/html; charset=utf-8')
        .send(await securityPage(lang, recette, { complete: true }));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      return reply.code(error.status).type('text/html; charset=utf-8')
        .send(await securityPage(lang, recette, { error: error.code, invitation: Boolean(state(request)) }));
    }
  });
}
