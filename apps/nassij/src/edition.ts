import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { badge, table } from '../../../packages/ui/src/kit.ts';
import type { AssociationConfig } from './config.ts';
import { individualActor, liveGrants } from './identity/access.ts';
import { hasFeature, installedEdition } from './identity/context.ts';
import { requireSession } from './session.ts';
import { canManageEdition } from './shell/navigation.ts';
import { esc, language, page, t } from './view.ts';
import type { Language, Text } from './view.ts';

const title: Text = ['Mon édition NASSIJ', 'نسختي من نسيج'];
const signup: Text = ['Inscriptions en ligne aux activités', 'التسجيل عبر الإنترنت في الأنشطة'];

function lock() {
  return '<span aria-hidden="true">🔒</span> ' + badge('PRO');
}

export function editionSuggestion(lang: Language) {
  return `<details class="panel"><summary>${lock()} ${t(lang, signup)}</summary>
<p>${t(lang, ['Présentez vos activités sur le site public. Avec Pro, recevez aussi les dossiers d’inscription en ligne.',
    'اعرضوا أنشطتكم على الموقع العمومي. تتيح النسخة المحترفة أيضاً تلقي ملفات التسجيل عبر الإنترنت.'])}</p>
<p><a href="/edition?lang=${lang}#inscriptions">${t(lang, ['Voir les détails', 'عرض التفاصيل'])}</a></p></details>`;
}

const statuses: Record<string, Text> = {
  valid: ['Active', 'سارية'], expiring: ['Arrive à échéance', 'تقترب من الانتهاء'],
  expired: ['Expirée', 'منتهية'], grace: ['En période de grâce', 'في فترة السماح'],
  revoked: ['Révoquée', 'ملغاة'], transferred: ['Transférée', 'منقولة'],
  released: ['Domaine libéré', 'تم تحرير النطاق'], invalid: ['Invalide', 'غير صالحة'],
  unactivated: ['Non activée', 'غير مفعلة'],
};

export function registerEdition(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
) {
  app.get('/edition', async (request, reply) => {
    const token = session(request);
    const account = await requireSession(pool, token);
    const technical = account.role === 'technical-admin';
    const grants = technical ? [] : await liveGrants(pool, (await individualActor(pool, token)).personId);
    const broad = new Set(grants.filter((grant) => grant.family_id === null && grant.organ_id === null)
      .map((grant) => grant.permission));
    if (!canManageEdition(technical, broad)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');

    const lang = language(request.query);
    const { edition, state, rights, expiresAt, nature } = await installedEdition(pool, config);
    const name: Text = edition === 'pro' ? ['NASSIJ Pro', 'نسيج المحترف'] :
      edition === 'essentiel' ? ['NASSIJ Gratuit', 'نسيج المجاني'] : ['Édition indéterminée', 'النسخة غير محددة'];
    const expiry = expiresAt === undefined ? '' : new Intl.DateTimeFormat(lang === 'ar' ? 'ar-DZ' : 'fr-DZ',
      { dateStyle: 'long', timeZone: 'Africa/Algiers' }).format(expiresAt * 1000);
    const yes = t(lang, ['Inclus', 'متاح']);
    const rows = [
      [t(lang, ['Adhésion, familles, gouvernance, finances du socle, site et présences manuelles',
        'الانخراط والعائلات والحوكمة والمالية الأساسية والموقع والحضور اليدوي']), yes, yes],
      [t(lang, signup), t(lang, ['Adhésion en ligne uniquement', 'الانخراط فقط عبر الإنترنت']), yes],
      [t(lang, ['Signature du site public', 'توقيع الموقع العمومي']), t(lang, ['Obligatoire', 'إلزامي']),
        t(lang, ['Facultative', 'اختياري'])],
    ];
    const effective: string[] = [];
    if (hasFeature(rights, 'ED-022')) effective.push(t(lang, ['Adhésion en ligne','الانخراط عبر الإنترنت']));
    if (hasFeature(rights, 'ED-053') && broad.has('activities.manage')) effective.push(t(lang,signup));
    if (hasFeature(rights, 'ED-054') && broad.has('site.publish')) effective.push(t(lang,['Signature personnalisable','توقيع قابل للتخصيص']));
    if (hasFeature(rights, 'ED-030') && broad.has('activities.manage')) effective.push(t(lang,['Grades et ceintures','الرتب والأحزمة']));
    const active = effective.length ? '<ul>' + effective.map((item) => '<li>' + item + '</li>').join('') + '</ul>'
      : '<p>' + t(lang,['Aucune fonction de modification ouverte ici avec les droits actuels.',
        'لا تتاح هنا أي وظيفة تعديل بالصلاحيات الحالية.']) + '</p>';
    const comparison = nature === 'association' ? table(t(lang, ['Comparaison des éditions', 'مقارنة النسخ']),
      [t(lang, ['Fonction', 'الوظيفة']), t(lang, ['Gratuit', 'المجاني']), 'Pro'], rows)
      : '<p>' + t(lang, ['Les clubs sportifs amateurs sont servis par Pro.', 'النسخة المحترفة مخصصة أيضاً للنوادي الرياضية الهاوية.']) + '</p>';
    const portal = config.clientPortal ?
      `<p><a class="nj-btn" rel="noreferrer" href="${esc(config.clientPortal)}">${t(lang, ['Ouvrir le portail client', 'فتح فضاء الزبون'])}</a></p>` : '';
    const content = `<p><strong>${t(lang, name)}</strong> · ${t(lang, statuses[state]!)}</p>
${expiry ? `<p>${t(lang, ['Échéance du bail d’exploitation', 'انتهاء إذن الاستغلال'])} · <bdi>${esc(expiry)}</bdi></p>` : ''}
<section><h2>${t(lang,['Disponible avec le bail et vos habilitations','المتاح بالإذن والصلاحيات الحالية'])}</h2>${active}</section>
${comparison}
<section id="inscriptions"><h2>${edition === 'essentiel' && nature === 'association' ? lock() + ' ' : ''}${t(lang, signup)}</h2>
<p>${t(lang, ['Publiez une campagne, recevez les dossiers et suivez leurs décisions. L’adhésion à l’association reste accessible en Gratuit.',
    'انشروا حملة واستقبلوا الملفات وتابعوا القرارات. يبقى الانخراط في الجمعية متاحاً في النسخة المجانية.'])}</p>
${hasFeature(rights, 'ED-053') && broad.has('activities.manage') ? `<p><a href="/activities/offers?lang=${lang}">${t(lang, ['Campagnes d’inscription', 'حملات التسجيل'])}</a></p>` : ''}
</section>
<p>${t(lang, ['Pro annuel et Pro achat définitif donnent les mêmes droits fonctionnels pour la version concernée.',
    'للنسخة المحترفة السنوية والشراء النهائي الحقوق الوظيفية نفسها للإصدار المعني.'])}</p>
<p>${t(lang, ['Les cartes et la vérification simple sont incluses. Le pointage par scan, le contrôle événementiel et le contrôle d’accès sont réservés à Pro.',
    'البطاقات والتحقق البسيط متاحان. المسح لتسجيل الحضور ومراقبة الفعاليات والدخول خاصة بالنسخة المحترفة.'])}</p>${portal}`;
    return reply.type('text/html; charset=utf-8').send(page(lang, title, content, config.mode === 'recette', '/edition'));
  });
}
