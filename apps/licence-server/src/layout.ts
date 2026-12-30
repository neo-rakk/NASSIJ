// The two layouts of the licence service, on the shared design system: the public site and the signed-in spaces.
// Addresses are written from the root; the server adds its sub-directory to every page it sends.
import { frame, htmlDocument, wordmark } from '../../../packages/ui/src/shell.ts';
import type { NavGroup } from '../../../packages/ui/src/shell.ts';
import { esc, t } from '../../../packages/ui/src/html.ts';
import type { Language, Text } from '../../../packages/ui/src/html.ts';
import { catalogue } from './register.ts';
import type { Notice } from './web.ts';
import type { PublicSite } from './public-site.ts';
import type { Nature } from '../../../packages/contracts/src/editions.ts';

export { esc, t };
export type { Language, Text };
export type Offer = keyof typeof catalogue.offers;

export const offers: Record<Offer, Text> = {
  essentiel: ['Gratuit', 'مجاني'],
  'pro-annual': ['Pro annuel', 'المحترف السنوي'],
  'pro-perpetual': ['Pro, achat définitif', 'المحترف، شراء نهائي'],
};
export const natures: Record<Nature, Text> = {
  association: ['Association', 'جمعية'],
  'csa-unisport': ['Club sportif amateur unisport', 'ناد رياضي هاوٍ أحادي الرياضة'],
  'csa-omnisports': ['Club sportif amateur omnisports', 'ناد رياضي هاوٍ متعدد الرياضات'],
};
export const errors: Record<string, Text> = {
  CUSTOMER_EXISTS: ['Un compte existe déjà pour ce courriel.', 'يوجد حساب بهذا البريد.'],
  LOGIN_DENIED: ['Courriel ou mot de passe incorrect, ou session terminée.', 'البريد أو كلمة المرور غير صحيحة، أو انتهت الجلسة.'],
  PASSWORD_DENIED: ['Mot de passe incorrect. Rien n’a été modifié.', 'كلمة المرور غير صحيحة. لم يتغير شيء.'],
  INVALID_REQUEST: ['Vérifiez les champs : mot de passe d’au moins 15 caractères, tous les champs remplis.',
    'تحقق من الحقول: كلمة مرور من 15 حرفا على الأقل وكل الحقول مملوءة.'],
  TERMS_NOT_ACCEPTED: ['Les conditions doivent être acceptées.', 'يجب قبول الشروط.'],
  OFFER_NOT_AVAILABLE: ['Cette offre n’est pas encore en vente.', 'هذا العرض غير معروض للبيع بعد.'],
  OFFER_NOT_ELIGIBLE: ['Cette offre ne correspond pas au statut de votre organisation.', 'هذا العرض لا يوافق صفة هيئتكم.'],
  LICENCE_KEY_UNAVAILABLE: ['La récupération de clé est indisponible. Contactez l’assistance.',
    'استرجاع المفتاح غير متاح. اتصلوا بالمساعدة.'],
  LICENCE_KEY_REPLACEMENT_REQUIRED: ['La clé précédente ne peut pas être affichée. Le titulaire peut la remplacer depuis Mes licences.',
    'لا يمكن عرض المفتاح السابق. يمكن لصاحب الرخصة استبداله من قسم رخصي.'],
  RENEWAL_TOO_EARLY: ['Le renouvellement ouvre 60 jours avant l’échéance.', 'يفتح التجديد قبل 60 يوما من الانتهاء.'],
  TITLE_REVOKED: ['Cette licence est révoquée.', 'هذه الرخصة ملغاة.'],
  TITLE_SUSPENDED: ['Cette licence est suspendue : écrivez à l’assistance.', 'هذه الرخصة معلقة: راسلوا المساعدة.'],
  REISSUE_BLOCKED: ['Une licence de cette organisation est suspendue ou révoquée : écrivez à l’assistance.',
    'توجد رخصة معلقة أو ملغاة لهذه الهيئة: راسلوا المساعدة.'],
  REGISTRATION_REQUIRED: ['Pour la licence gratuite, indiquez la référence, l’autorité qui l’a délivrée, la portée et la wilaya.',
    'للرخصة المجانية، أدخلوا المرجع والسلطة التي سلمته والنطاق والولاية.'],
  ACTIVATION_RELEASED: ['Aucune installation active à libérer.', 'لا يوجد تثبيت نشط لتحريره.'],
  NOT_FOUND: ['Élément introuvable.', 'العنصر غير موجود.'],
  OPERATOR_DENIED: ['Connexion refusée : courriel, mot de passe ou code.', 'رُفض الدخول: البريد أو كلمة المرور أو الرمز.'],
  RATE_LIMITED: ['Trop d’essais : attendez un quart d’heure.', 'محاولات كثيرة: انتظروا ربع ساعة.'],
  PAYMENT_ALREADY_USED: ['Cette référence de paiement a déjà servi.', 'مرجع الدفع مستعمل من قبل.'],
  SLICKPAY_UNAVAILABLE: ['SlickPay est momentanément indisponible. Vérifiez l’état de la commande avant de repayer.',
    'خدمة الدفع غير متاحة مؤقتا. تحققوا من حالة الطلب قبل الدفع مرة أخرى.'],
  SLICKPAY_REQUEST_REFUSED: ['SlickPay a refusé la demande. Contactez l’assistance si le problème persiste.',
    'رفضت خدمة الدفع الطلب. اتصلوا بالمساعدة إذا استمرت المشكلة.'],
  SLICKPAY_RECONCILIATION_REQUIRED: ['Cette commande nécessite une vérification. Consultez son récapitulatif ou contactez l’assistance.',
    'يتطلب هذا الطلب التحقق. راجعوا ملخصه أو اتصلوا بالمساعدة.'],
  REQUEST_STATE_CONFLICT: ['L’état a changé : rechargez la page.', 'تغيرت الحالة: أعيدوا تحميل الصفحة.'],
  EMAIL_UNVERIFIED: ['Vérifiez d’abord votre adresse avec le lien reçu.', 'أكدوا بريدكم أولا عبر الرابط المرسل.'],
  LINK_EXPIRED: ['Ce lien n’est plus valable. Demandez-en un nouveau.', 'لم يعد هذا الرابط صالحا. اطلبوا رابطا جديدا.'],
  SECOND_FACTOR_ENROLMENT_REQUIRED: ['Activez d’abord la double authentification, obligatoire pour ce compte.',
    'فعلوا أولا المصادقة الثنائية، فهي إلزامية لهذا الحساب.'],
  SECOND_FACTOR_REQUIRED: ['Un code à usage unique est demandé pour ce compte.', 'يتطلب هذا الحساب رمزا لمرة واحدة.'],
  SECOND_FACTOR_UNAVAILABLE: ['La double authentification est momentanément indisponible.', 'المصادقة الثنائية غير متاحة مؤقتا.'],
  CODE_DENIED: ['Code refusé. Vérifiez l’heure de votre appareil.', 'رُفض الرمز. تحققوا من ساعة جهازكم.'],
  MAIL_UNAVAILABLE: ['L’envoi de courriels n’est pas disponible : écrivez à l’assistance de l’éditeur.',
    'إرسال البريد غير متاح: راسلوا مساعدة الناشر.'],
  SUPPORT_LIMIT: ['Trop de demandes ouvertes : complétez l’une d’elles.', 'طلبات مفتوحة كثيرة: أكملوا إحداها.'],
};
const informations: Record<NonNullable<Notice['info']>, Text> = {
  'paiement-confirme': ['Paiement vérifié. Votre licence est disponible dans Mes licences.', 'تم التحقق من الدفع. الرخصة متاحة في رخصي.'],
  'paiement-attente': ['Le paiement est encore en attente chez SlickPay.', 'الدفع قيد الانتظار لدى مزود الخدمة.'],
  'paiement-examen': ['Le paiement nécessite une vérification par l’éditeur.', 'يحتاج الدفع إلى تحقق الناشر.'],
  compte: ['Compte créé. Connectez-vous.', 'تم إنشاء الحساب. سجل الدخول.'],
  commande: ['Commande enregistrée.', 'تم تسجيل الطلب.'],
  renouvellement: ['Licence renouvelée.', 'تم تجديد الرخصة.'],
  examen: ['Demande enregistrée : l’éditeur vérifiera des pièces avant de répondre.', 'تم تسجيل الطلب: سيتحقق الناشر من الوثائق قبل الرد.'],
  liberation: ['Libération enregistrée.', 'تم تسجيل التحرير.'],
  assistance: ['Message envoyé.', 'تم إرسال الرسالة.'],
  operation: ['Opération enregistrée.', 'تم تسجيل العملية.'],
  verification: ['Adresse vérifiée.', 'تم تأكيد البريد.'],
  courriel: ['Un lien a été envoyé, sauf si trois l’ont déjà été dans l’heure.', 'أُرسل رابط، ما لم ترسل ثلاثة خلال الساعة.'],
  recuperation: ['Si un compte existe pour cette adresse, un lien vient d’être envoyé.', 'إن وجد حساب بهذا البريد فقد أُرسل رابط.'],
  motdepasse: ['Mot de passe modifié.', 'تم تغيير كلمة المرور.'],
  sessions: ['Autres sessions fermées.', 'تم إغلاق الجلسات الأخرى.'],
};

export const link = (lang: Language, path: string) => path + (lang === 'ar' ? (path.includes('?') ? '&amp;' : '?') + 'lang=ar' : '');
export const day = (value: unknown) => '<bdi>' + esc(String(value).slice(0, 10)) + '</bdi>';
export const price = (lang: Language, value: number) =>
  '<bdi>' + value.toLocaleString('fr-FR') + ' ' + t(lang, ['DZD', 'دج']) + '</bdi>';

export const field = (lang: Language, id: string, label: Text, attributes: string) =>
  `<label for="${id}">${t(lang, label)}</label><input id="${id}" ${attributes} required>`;
const optionalField = (lang: Language, id: string, label: Text, attributes: string) =>
  `<label for="${id}">${t(lang, label)}</label><input id="${id}" ${attributes}>`;
export const officialNameFields = (lang: Language, id: string, hasNameFr = false, hasNameAr = false) =>
  (hasNameFr ? '' : optionalField(lang, id + '-fr',
    ['Dénomination officielle en français (si disponible)', 'التسمية الرسمية بالفرنسية (إن وجدت)'],
    'name="officialNameFr" minlength="2" maxlength="200" dir="ltr"')) +
  (hasNameAr ? '' : optionalField(lang, id + '-ar',
    ['Dénomination officielle en arabe (si disponible)', 'التسمية الرسمية بالعربية (إن وجدت)'],
    'name="officialNameAr" minlength="2" maxlength="200" dir="rtl"'));
export const scopes: Record<string, Text> = {
  commune: ['Communale', 'بلدية'], wilaya: ['De wilaya', 'ولائية'],
  'inter-wilayas': ['Inter-wilayas', 'ما بين الولايات'], national: ['Nationale', 'وطنية'],
};
// What an organisation declares of its registration, asked for the free edition only.
export const declarationFields = (lang: Language, id: string) =>
  `<p>${t(lang, ['Pour la licence gratuite. Cette déclaration n’est pas une vérification officielle.',
    'للرخصة المجانية. هذا التصريح ليس تحققا رسميا.'])}</p>` +
  optionalField(lang, id + '-number', ['Numéro d’enregistrement ou référence du récépissé', 'رقم التسجيل أو مرجع الوصل'],
    'name="registrationNumber" maxlength="60" dir="ltr"') +
  optionalField(lang, id + '-authority', ['Autorité qui l’a délivré', 'السلطة التي سلمته'],
    'name="registrationAuthority" maxlength="160"') +
  `<label for="${id}-scope">${t(lang, ['Portée de l’organisation', 'نطاق الهيئة'])}</label>` +
  `<select id="${id}-scope" name="registrationScope"><option value=""></option>` +
  Object.entries(scopes).map(([value, label]) => `<option value="${value}">${t(lang, label)}</option>`).join('') + '</select>' +
  optionalField(lang, id + '-wilaya', ['Code de la wilaya du siège (ex. 16)', 'رمز ولاية المقر (مثال 16)'],
    'name="registrationWilaya" type="number" min="1" max="99"');
export const button = (lang: Language, label: Text, kind = '', question?: Text) =>
  `<button type="submit"${kind ? ` class="nj-btn ${kind}"` : ''}${question ? ` data-confirm="${esc(t(lang, question))}"` : ''}>${t(lang, label)}</button>`;
export const send = (lang: Language, action: string, content: string) =>
  `<form method="post" action="${link(lang, action)}">${content}</form>`;
export const fold = (lang: Language, label: Text, content: string) => `<details><summary>${t(lang, label)}</summary>${content}</details>`;
export const area = (lang: Language, id: string, label: Text) =>
  `<label for="${id}">${t(lang, label)}</label><textarea id="${id}" name="body" rows="4" minlength="3" maxlength="4000" required></textarea>`;

const messages = (lang: Language, notice: Notice) => notice.erreur
  ? '<p class="error" role="alert">' + t(lang, errors[notice.erreur] ?? ['La demande a été refusée.', 'رُفض الطلب.']) + '</p>'
  : notice.info ? '<p class="success" role="status">' + t(lang, informations[notice.info]) + '</p>' : '';

const menu: [string, Text][] = [
  ['/fonctionnalites', ['Fonctionnalités', 'المزايا']],
  ['/tarifs', ['Tarifs', 'الأسعار']],
  ['/documentation', ['Documentation', 'الوثائق']],
  ['/connexion', ['Espace client', 'فضاء الزبون']],
];

// Public site and sign-in forms. `wide` is for presentation pages, forms keep a narrow column.
export function publicPage(lang: Language, path: string, title: Text, body: string,
  options: { notice?: Notice; wide?: boolean; site?: PublicSite; hero?: { audience: Text; copy: string; figure: string; ending: Text } } = {}) {
  const other = lang === 'fr' ? 'ar' as const : 'fr' as const;
  const items = menu.map(([address, label]) =>
    `<a href="${link(lang, address)}"${address === path.split('?')[0] ? ' aria-current="page"' : ''}${address === '/connexion' ? ' data-account' : ''}>${t(lang, label)}</a>`).join('');
  const languageLink = `<a class="nj-site-language" href="${link(other, path)}" lang="${other}" hreflang="${other}">${other === 'ar' ? 'العربية' : 'Français'}</a>`;
  const ending = options.hero?.ending ? t(lang, options.hero.ending) : '';
  const heading = `<h1>${t(lang, title)}${ending ? ` <span>${ending}</span>` : ''}</h1>`;
  const intro = options.hero
    ? `<div class="nj-site-hero"><div class="nj-hero-copy"><p class="nj-hero-audience">${t(lang, options.hero.audience)}</p>
${heading}${options.hero.copy}</div>${options.hero.figure}</div>`
    : heading;
  const resources: [string, Text][] = [
    ['/aide', ['Assistance', 'المساعدة']],
    ['/compte/telechargements', ['Téléchargements', 'التنزيلات']],
    ['/editeur/connexion', ['Espace éditeur', 'فضاء الناشر']],
  ];
  return htmlDocument(lang, {
    title: [t(lang, title), ending, '· ' + t(lang, ['NASSIJ', 'نسيج'])].filter(Boolean).join(' '),
    bodyClass: options.wide ? 'nj-site' : 'nj-plain nj-licence',
    body: `<a class="nj-skip" href="#main">${t(lang, ['Aller au contenu', 'انتقل إلى المحتوى'])}</a>
<header class="bar nj-licence-bar${options.site?.preinscription ? ' has-preinscription' : ''}"><a class="brand nj-brand" href="${link(lang, '/')}">${wordmark(lang)}</a>
${options.wide ? languageLink : ''}
<a class="nj-site-nav-cta"${options.site?.preinscription ? '' : ' hidden'} href="${link(lang, '/')}#preinscription">${t(lang, ['Se préinscrire', 'التسجيل المسبق'])}</a>
<nav aria-label="${t(lang, ['Menu principal', 'القائمة الرئيسية'])}" class="nj-site-menu">${items}${options.wide ? '' : languageLink}</nav></header>
<div class="nj-weave" aria-hidden="true"></div>
<main id="main" tabindex="-1">${intro}${messages(lang, options.notice ?? {})}${body}</main>
<footer class="nj-licence-footer"><a class="nj-brand" href="${link(lang, '/')}">${wordmark(lang)}</a>
<nav aria-label="${t(lang, ['Ressources et accès', 'الموارد والدخول'])}">
${resources.map(([address, label]) => `<a href="${link(lang, address)}">${t(lang, label)}</a>`).join('')}
${options.site?.preinscription ? `<a href="${link(lang, '/')}#preinscription">${t(lang, ['Se préinscrire', 'التسجيل المسبق'])}</a>` : ''}
</nav></footer>`,
  });
}

export type Space = { home: string; logout: string; organisation: string; user: string; navigation: NavGroup[] };

export function spacePage(lang: Language, space: Space, path: string, title: Text, body: string, notice: Notice = {}) {
  return htmlDocument(lang, {
    title: t(lang, title) + ' - ' + t(lang, ['NASSIJ', 'نسيج']), bodyClass: 'nj-licence',
    body: frame(lang, space, path, `<h1>${t(lang, title)}</h1>${messages(lang, notice)}${body}`),
  });
}
