import { editionServes } from '../../../packages/contracts/src/editions.ts';
import type { Nature } from '../../../packages/contracts/src/editions.ts';
import { catalogue } from './register.ts';
import type { Distribution } from './distribution.ts';
import type { supportThreads } from './support.ts';
import type { Language, Notice } from './web.ts';
import type { customerAccount, customerHistory, Sale } from './register.ts';

type Text = readonly [string, string];
type Offer = keyof typeof catalogue.offers;
type History = Awaited<ReturnType<typeof customerHistory>>;

export const offers: Record<Offer, Text> = {
  essentiel: ['Gratuit', 'مجاني'],
  'pro-annual': ['Pro annuel', 'المحترف السنوي'],
  'pro-perpetual': ['Pro, achat définitif', 'المحترف، شراء نهائي'],
};
const natures: Record<Nature, Text> = {
  association: ['Association', 'جمعية'],
  'csa-unisport': ['Club sportif amateur unisport', 'ناد رياضي هاوٍ أحادي الرياضة'],
  'csa-omnisports': ['Club sportif amateur omnisports', 'ناد رياضي هاوٍ متعدد الرياضات'],
};
const errors: Record<string, Text> = {
  CUSTOMER_EXISTS: ['Un compte existe déjà pour ce courriel.', 'يوجد حساب بهذا البريد.'],
  LOGIN_DENIED: ['Courriel ou mot de passe incorrect, ou session terminée.', 'البريد أو كلمة المرور غير صحيحة، أو انتهت الجلسة.'],
  PASSWORD_DENIED: ['Mot de passe incorrect. Rien n’a été modifié.', 'كلمة المرور غير صحيحة. لم يتغير شيء.'],
  INVALID_REQUEST: ['Vérifiez les champs : mot de passe d’au moins 15 caractères, tous les champs remplis.',
    'تحقق من الحقول: كلمة مرور من 15 حرفا على الأقل وكل الحقول مملوءة.'],
  TERMS_NOT_ACCEPTED: ['Les conditions doivent être acceptées.', 'يجب قبول الشروط.'],
  OFFER_NOT_AVAILABLE: ['Cette offre n’est pas encore en vente.', 'هذا العرض غير معروض للبيع بعد.'],
  OFFER_NOT_ELIGIBLE: ['Cette offre ne correspond pas au statut de votre organisation.', 'هذا العرض لا يوافق صفة هيئتكم.'],
  RENEWAL_TOO_EARLY: ['Le renouvellement ouvre 60 jours avant l’échéance.', 'يفتح التجديد قبل 60 يوما من الانتهاء.'],
  TITLE_REVOKED: ['Cette licence est révoquée.', 'هذه الرخصة ملغاة.'],
  ACTIVATION_RELEASED: ['Aucune installation active à libérer.', 'لا يوجد تثبيت نشط لتحريره.'],
  NOT_FOUND: ['Élément introuvable.', 'العنصر غير موجود.'],
  OPERATOR_DENIED: ['Connexion refusée : courriel, mot de passe ou code.', 'رُفض الدخول: البريد أو كلمة المرور أو الرمز.'],
  RATE_LIMITED: ['Trop d’essais : attendez un quart d’heure.', 'محاولات كثيرة: انتظروا ربع ساعة.'],
  PAYMENT_ALREADY_USED: ['Cette référence de paiement a déjà servi.', 'مرجع الدفع مستعمل من قبل.'],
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
  compte: ['Compte créé. Connectez-vous.', 'تم إنشاء الحساب. سجل الدخول.'],
  commande: ['Commande enregistrée.', 'تم تسجيل الطلب.'],
  renouvellement: ['Licence renouvelée.', 'تم تجديد الرخصة.'],
  liberation: ['Libération enregistrée.', 'تم تسجيل التحرير.'],
  assistance: ['Message envoyé.', 'تم إرسال الرسالة.'],
  operation: ['Opération enregistrée.', 'تم تسجيل العملية.'],
  verification: ['Adresse vérifiée.', 'تم تأكيد البريد.'],
  courriel: ['Un lien a été envoyé, sauf si trois l’ont déjà été dans l’heure.', 'أُرسل رابط، ما لم ترسل ثلاثة خلال الساعة.'],
  recuperation: ['Si un compte existe pour cette adresse, un lien vient d’être envoyé.', 'إن وجد حساب بهذا البريد فقد أُرسل رابط.'],
  motdepasse: ['Mot de passe modifié.', 'تم تغيير كلمة المرور.'],
  sessions: ['Autres sessions fermées.', 'تم إغلاق الجلسات الأخرى.'],
};

export const stylesheet = `body{font-family:system-ui,sans-serif;margin:0;color:#14201a;background:#fff;line-height:1.5}
header,main{max-width:46rem;margin:0 auto;padding:1rem}
header{display:flex;flex-wrap:wrap;gap:1rem;justify-content:space-between}
a{color:#0b5d3b}
article,section{border:1px solid #c9d3cd;border-radius:.5rem;padding:0 1rem 1rem;margin:1rem 0;overflow-wrap:anywhere}
label{display:block;margin:.75rem 0 .25rem}
input:not([type=radio],[type=checkbox]),select,textarea{box-sizing:border-box;width:100%;padding:.6rem;font:inherit}
button{font:inherit;padding:.6rem 1rem;margin-top:.75rem;background:#0b5d3b;color:#fff;border:0;border-radius:.3rem;cursor:pointer}
summary{cursor:pointer;padding:.5rem 0}
output{display:block;font-family:monospace;font-size:1.1rem;padding:.75rem;background:#eef4f0;direction:ltr}
.erreur{border-inline-start:.3rem solid #9b1c1c;padding:.5rem .75rem;background:#fdecec}
.info{border-inline-start:.3rem solid #0b5d3b;padding:.5rem .75rem;background:#eef4f0}`;

export const esc = (value: unknown) => String(value).replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
export const t = (lang: Language, text: Text) => text[lang === 'fr' ? 0 : 1];
const link = (lang: Language, path: string) => path + (lang === 'ar' ? '?lang=ar' : '');
export const day = (value: unknown) => '<bdi>' + esc(String(value).slice(0, 10)) + '</bdi>';
export const price = (lang: Language, value: number) =>
  value === 0 ? t(lang, ['0 DZD', '0 دج']) : '<bdi>' + value.toLocaleString('fr-FR') + ' DZD</bdi>';

export function page(lang: Language, path: string, title: Text, body: string, notice: Notice = {}) {
  const other = lang === 'fr' ? 'ar' as const : 'fr' as const;
  const message = notice.erreur ? '<p class="erreur" role="alert">' +
      t(lang, errors[notice.erreur] ?? ['La demande a été refusée.', 'رُفض الطلب.']) + '</p>'
    : notice.info ? '<p class="info" role="status">' + t(lang, informations[notice.info]) + '</p>' : '';
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${t(lang, title)} - NASSIJ</title>
<link rel="stylesheet" href="/portail.css"></head><body><header><a href="${link(lang, '/')}">NASSIJ</a>
<nav><a href="${link(lang, '/compte')}">${t(lang, ['Mon compte', 'حسابي'])}</a>
<a href="${link(other, path)}" lang="${other}">${other === 'ar' ? 'العربية' : 'Français'}</a></nav></header>
<main><h1>${t(lang, title)}</h1>${message}${body}</main></body></html>`;
}

export const field = (lang: Language, id: string, label: Text, attributes: string) =>
  `<label for="${id}">${t(lang, label)}</label><input id="${id}" ${attributes} required>`;
export const button = (lang: Language, label: Text) => `<button type="submit">${t(lang, label)}</button>`;
export const send = (lang: Language, action: string, content: string) =>
  `<form method="post" action="${link(lang, action)}">${content}</form>`;

export function home(lang: Language) {
  const list = (Object.keys(catalogue.offers) as Offer[]).map((code) => {
    const offer = catalogue.offers[code];
    const term: Text = offer.term === 'annual' ? ['par an', 'في السنة'] : ['usage permanent', 'استعمال دائم'];
    return `<li>${t(lang, offers[code])} : ${price(lang, offer.priceDzd)}, ${t(lang, term)}` +
      (offer.onSale ? '' : ' (' + t(lang, ['pas encore en vente', 'غير معروض للبيع بعد']) + ')') + '</li>';
  }).join('');
  return page(lang, '/', ['Licences NASSIJ', 'رخص نسيج'], `<ul>${list}</ul>
<p>${t(lang, ['Les installations de NASSIJ sont exclusivement hébergées en Algérie.',
    'تُستضاف تثبيتات نسيج في الجزائر حصرا.'])}</p>
<p><a href="${link(lang, '/inscription')}">${t(lang, ['Inscrire mon organisation', 'تسجيل هيئتي'])}</a>
 · <a href="${link(lang, '/connexion')}">${t(lang, ['Se connecter', 'تسجيل الدخول'])}</a></p>`);
}

export function registrationForm(lang: Language, erreur: string | undefined) {
  const choices = (Object.keys(natures) as Nature[])
    .map((nature) => `<option value="${nature}">${t(lang, natures[nature])}</option>`).join('');
  return page(lang, '/inscription', ['Inscription', 'التسجيل'], send(lang, '/inscription',
    field(lang, 'organisation', ['Nom de l’organisation', 'اسم الهيئة'], 'name="organisationName" minlength="2" maxlength="200"') +
    `<label for="nature">${t(lang, ['Statut', 'الصفة'])}</label><select id="nature" name="nature">${choices}</select>` +
    field(lang, 'email', ['Courriel', 'البريد الإلكتروني'], 'name="email" type="email" autocomplete="email"') +
    field(lang, 'password', ['Mot de passe (15 caractères au moins)', 'كلمة المرور (15 حرفا على الأقل)'],
      'name="password" type="password" minlength="15" maxlength="128" autocomplete="new-password"') +
    button(lang, ['Créer le compte', 'إنشاء الحساب'])), { erreur });
}

export function loginForm(lang: Language, notice: Notice) {
  return page(lang, '/connexion', ['Connexion', 'تسجيل الدخول'], send(lang, '/connexion',
    field(lang, 'email', ['Courriel', 'البريد الإلكتروني'], 'name="email" type="email" autocomplete="email"') +
    field(lang, 'password', ['Mot de passe', 'كلمة المرور'], 'name="password" type="password" autocomplete="current-password"') +
    `<label for="code">${t(lang, ['Code à usage unique (si activé)', 'رمز لمرة واحدة (إن كان مفعلا)'])}</label>` +
    `<input id="code" name="code" autocomplete="one-time-code" maxlength="40" dir="ltr">` +
    button(lang, ['Se connecter', 'دخول'])) +
    `<p><a href="${link(lang, '/recuperation')}">${t(lang, ['Mot de passe oublié', 'نسيت كلمة المرور'])}</a></p>
<p><a href="${link(lang, '/inscription')}">${t(lang, ['Inscrire mon organisation', 'تسجيل هيئتي'])}</a></p>`, notice);
}

const newPassword = (lang: Language, name: string) => field(lang, 'new-password',
  ['Nouveau mot de passe (15 caractères au moins)', 'كلمة المرور الجديدة (15 حرفا على الأقل)'],
  `name="${name}" type="password" minlength="15" maxlength="128" autocomplete="new-password"`);
const hidden = (token: string) => `<input type="hidden" name="jeton" value="${esc(token)}">`;

export function verificationForm(lang: Language, token: string, notice: Notice) {
  return page(lang, '/verification', ['Vérification de l’adresse', 'تأكيد البريد'],
    send(lang, '/verification', hidden(token) + button(lang, ['Confirmer mon adresse', 'تأكيد بريدي'])), notice);
}

export function recoveryForm(lang: Language, available: boolean, notice: Notice) {
  return page(lang, '/recuperation', ['Mot de passe oublié', 'نسيت كلمة المرور'], available
    ? send(lang, '/recuperation', field(lang, 'email', ['Courriel', 'البريد الإلكتروني'],
      'name="email" type="email" autocomplete="email"') + button(lang, ['Envoyer le lien', 'أرسل الرابط']))
    : '<p>' + t(lang, errors.MAIL_UNAVAILABLE!) + '</p>', notice);
}

export function resetForm(lang: Language, token: string, notice: Notice) {
  return page(lang, '/reinitialisation', ['Nouveau mot de passe', 'كلمة مرور جديدة'], send(lang, '/reinitialisation',
    hidden(token) + newPassword(lang, 'password') + button(lang, ['Changer le mot de passe', 'تغيير كلمة المرور'])), notice);
}

export function factorEnrolment(lang: Language, seed: { secret: string; uri: string }, notice: Notice) {
  return page(lang, '/compte', ['Double authentification', 'المصادقة الثنائية'],
    `<p>${t(lang, ['Saisissez cette clé dans une application d’authentification, puis le code qu’elle affiche.',
      'أدخلوا هذا المفتاح في تطبيق مصادقة ثم الرمز الذي يعرضه.'])}</p><output>${esc(seed.secret)}</output>
<p><a href="${esc(seed.uri)}">${t(lang, ['Ouvrir dans l’application', 'الفتح في التطبيق'])}</a></p>` +
    send(lang, '/compte/facteur/confirmation', field(lang, 'code', ['Code affiché par l’application', 'الرمز الذي يعرضه التطبيق'],
      'name="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" dir="ltr"') +
      button(lang, ['Activer', 'تفعيل'])), notice);
}

export function recoveryCodes(lang: Language, codes: string[]) {
  return page(lang, '/compte', ['Codes de secours', 'رموز الطوارئ'],
    `<p>${t(lang, ['Chaque code remplace une fois le code à usage unique. Notez-les : ils ne seront plus affichés.',
      'يعوض كل رمز رمز المرة الواحدة مرة واحدة. دونوها: لن تعرض مجددا.'])}</p><output>${codes.map(esc).join('<br>')}</output>
<p><a href="${link(lang, '/compte')}">${t(lang, ['Retour à mon compte', 'العودة إلى حسابي'])}</a></p>`);
}

const codeField = (lang: Language, id: string) => field(lang, id, ['Code à usage unique ou de secours', 'رمز لمرة واحدة أو رمز طوارئ'],
  'name="code" autocomplete="one-time-code" maxlength="40" dir="ltr"');

export type SecurityView = { verified: boolean; factor: boolean; mail: boolean; factorAvailable: boolean };

function securitySection(lang: Language, view: SecurityView) {
  const password = (id: string, label: Text) => field(lang, id, label,
    'name="password" type="password" autocomplete="current-password"');
  const verification = !view.mail ? '' : view.verified ? `<p>${t(lang, ['Adresse vérifiée', 'البريد مؤكد'])}</p>`
    : `<p>${t(lang, ['Adresse à vérifier avant toute commande.', 'يجب تأكيد البريد قبل أي طلب.'])}</p>` +
      send(lang, '/compte/verification', button(lang, ['Renvoyer le lien', 'إعادة إرسال الرابط']));
  const factor = !view.factorAvailable ? '' : view.factor
    ? fold(lang, ['Retirer la double authentification', 'إزالة المصادقة الثنائية'], send(lang, '/compte/facteur/retrait',
      `<p>${t(lang, ['Le compte sera limité à sa sécurité jusqu’à une nouvelle activation.',
        'يبقى الحساب مقصورا على أمانه إلى أن تفعل من جديد.'])}</p>` +
      password('factor-password', ['Mot de passe pour retirer', 'كلمة المرور للإزالة']) + codeField(lang, 'factor-code') +
      button(lang, ['Retirer', 'إزالة'])))
    : fold(lang, ['Activer la double authentification', 'تفعيل المصادقة الثنائية'], send(lang, '/compte/facteur',
      password('factor-password', ['Mot de passe pour activer', 'كلمة المرور للتفعيل']) + button(lang, ['Préparer', 'تحضير'])));
  return `<section><h2>${t(lang, ['Sécurité du compte', 'أمان الحساب'])}</h2>${verification}${factor}` +
    fold(lang, ['Changer le mot de passe', 'تغيير كلمة المرور'], send(lang, '/compte/mot-de-passe',
      password('current-password', ['Mot de passe actuel', 'كلمة المرور الحالية']) + newPassword(lang, 'next') +
      (view.factor ? codeField(lang, 'password-code') : '') +
      button(lang, ['Enregistrer le mot de passe', 'حفظ كلمة المرور']))) +
    send(lang, '/compte/sessions', button(lang, ['Fermer les autres sessions', 'إغلاق الجلسات الأخرى'])) + '</section>';
}

const fold = (lang: Language, label: Text, content: string) => `<details><summary>${t(lang, label)}</summary>${content}</details>`;

export function shownKey(lang: Language, key: string) {
  return page(lang, '/compte', ['Clé de licence', 'مفتاح الرخصة'],
    `<p>${t(lang, ['Cette clé n’est affichée qu’une fois. Elle remplace toute clé précédente.',
      'يظهر هذا المفتاح مرة واحدة ويلغي أي مفتاح سابق.'])}</p><output>${esc(key)}</output>
<p><a href="${link(lang, '/compte')}">${t(lang, ['Retour à mon compte', 'العودة إلى حسابي'])}</a></p>`);
}

function orderForm(lang: Language, nature: Nature, sale: Sale) {
  const choices = (Object.keys(catalogue.offers) as Offer[])
    .filter((code) => (catalogue.offers[code].onSale || sale.offerUnqualified) && editionServes(catalogue.offers[code].edition, nature))
    .map((code) => `<label><input type="radio" name="offer" value="${code}" required> ${t(lang, offers[code])}, ` +
      `${price(lang, catalogue.offers[code].priceDzd)}</label>`).join('');
  return `<section><h2>${t(lang, ['Nouvelle commande', 'طلب جديد'])}</h2>` + send(lang, '/compte/commandes', choices +
    `<label><input type="checkbox" name="acceptedTerms" value="${esc(sale.termsVersion)}" required> ` +
    `${t(lang, ['J’accepte les conditions de recette', 'أقبل شروط التجربة'])} (<bdi>${esc(sale.termsVersion)}</bdi>)</label>` +
    button(lang, ['Commander', 'اطلب'])) +
    `<p>${t(lang, ['Le paiement d’une offre Pro est rapproché par l’éditeur : aucun paiement en ligne.',
      'يطابق الناشر دفع العرض المحترف يدويا، ولا يوجد دفع عبر الإنترنت.'])}</p></section>`;
}

// The licence (commercial right) and the lease of the installation (technical proof) are shown apart.
function titleCard(lang: Language, rows: History['titles'], sale: Sale) {
  const last = rows.at(-1)!;
  const id = String(last.id);
  const name = offers[last.edition === 'essentiel' ? 'essentiel' : last.term === 'annual' ? 'pro-annual' : 'pro-perpetual'];
  const lines = [last.revoked_at ? t(lang, ['Licence révoquée', 'رخصة ملغاة'])
    : last.valid_until ? t(lang, ['Licence jusqu’au ', 'الرخصة صالحة إلى ']) + day(last.valid_until)
      : t(lang, ['Licence à usage permanent', 'رخصة استعمال دائم'])];
  const active = last.activation_state === 'active';
  const waiting = last.activation_state === 'released' && !last.release_confirmed_at && last.lease_until &&
    Date.parse(String(last.lease_until).replace(' ', 'T') + 'Z') > Date.now();
  if (last.domain) lines.push(t(lang, ['Domaine : ', 'النطاق: ']) + '<bdi>' + esc(last.domain) + '</bdi>');
  if (active) lines.push(t(lang, ['Bail technique de l’installation jusqu’au ', 'عقد التشغيل التقني للتثبيت إلى ']) +
    day(last.lease_until));
  if (waiting) lines.push(t(lang, ['En attente de la désactivation vérifiée de l’ancienne installation, ou de la fin de son bail le ',
    'في انتظار تعطيل مؤكد للتثبيت القديم أو انتهاء عقده في ']) + day(last.lease_until));
  const password = (suffix: string, label: Text) => field(lang, suffix + '-' + id, label,
    'name="password" type="password" autocomplete="current-password"') + codeField(lang, suffix + '-code-' + id);
  const end = last.valid_until ? Date.parse(String(last.valid_until).replace(' ', 'T') + 'Z') : undefined;
  const actions = last.revoked_at ? '' :
    send(lang, `/compte/titres/${id}/cle`, password('key', ['Mot de passe du compte', 'كلمة مرور الحساب']) +
      button(lang, ['Générer une clé', 'إنشاء مفتاح'])) +
    (last.edition === 'essentiel' && end !== undefined && end - Date.now() <= 60 * 86_400_000
      ? send(lang, `/compte/titres/${id}/renouvellement`,
        `<label><input type="checkbox" name="acceptedTerms" value="${esc(sale.termsVersion)}" required> ` +
        `${t(lang, ['J’accepte les conditions de recette', 'أقبل شروط التجربة'])}</label>` +
        button(lang, ['Renouveler gratuitement', 'تجديد مجاني'])) : '') +
    (active ? `<details><summary>${t(lang, ['Libérer ce domaine', 'تحرير هذا النطاق'])}</summary>
<p>${t(lang, ['L’installation cessera de modifier. Sauvegardez avant. Les données restent chez vous, consultables et exportables.',
    'سيتوقف التثبيت عن التعديل. أنشئ نسخة احتياطية أولا. تبقى البيانات لديكم قابلة للاطلاع والتصدير.'])}</p>` +
      send(lang, `/compte/titres/${id}/liberation`,
        field(lang, 'reason-' + id, ['Motif', 'السبب'], 'name="reason" minlength="3" maxlength="300"') +
        `<label><input type="checkbox" name="confirm" value="yes" required> ` +
        `${t(lang, ['Je comprends les conséquences', 'أدرك العواقب'])}</label>` +
        password('release', ['Mot de passe pour libérer', 'كلمة المرور للتحرير']) +
        button(lang, ['Libérer', 'تحرير'])) + '</details>' : '');
  return `<article><h3>${t(lang, name)}</h3>${lines.map((line) => '<p>' + line + '</p>').join('')}${actions}</article>`;
}

const basisText = {
  acquired: ['Version acquise', 'الإصدار المقتنى'], offered: ['Version offerte', 'إصدار ممنوح'],
  replacement: ['Version de remplacement', 'إصدار بديل'],
} as const;

function download(lang: Language, item: Distribution) {
  const version = `<bdi>${esc(item.version)}</bdi>`;
  if (item.withdrawal) {
    return `<li>${version} : ${t(lang, item.withdrawal === 'security'
      ? ['retirée pour raison de sécurité, ne plus l’installer', 'سُحب لأسباب أمنية، لا تثبته']
      : ['retirée de la distribution', 'سُحب من التوزيع'])} · <bdi>${esc(item.reason)}</bdi></li>`;
  }
  const status = (item.maintained ? '' : ` · ${t(lang, ['non maintenue', 'لم يعد مدعومًا'])}`) +
    (item.current ? '' : ` · ${t(lang, ['obtenue avant l’échéance', 'تم الحصول عليه قبل انتهاء الرخصة'])}`);
  return `<li><a href="/compte/distributions/${esc(item.id)}">${t(lang, ['Télécharger la version', 'تنزيل الإصدار'])} ${version}</a>
 · <a href="/compte/distributions/${esc(item.id)}/manifeste">${t(lang, ['Manifeste signé', 'البيان الموقع'])} ${version}</a>
 <p>${t(lang, basisText[item.basis])}${status} · SHA-256 : <bdi>${esc(item.sha256)}</bdi></p></li>`;
}

function downloads(lang: Language, distributions: Distribution[]) {
  if (!distributions.length) return '';
  return `<section><h2>${t(lang, ['Téléchargements', 'التنزيلات'])}</h2><ul>` +
    distributions.map((item) => download(lang, item)).join('') + '</ul></section>';
}

export const area = (lang: Language, id: string, label: Text) =>
  `<label for="${id}">${t(lang, label)}</label><textarea id="${id}" name="body" rows="4" minlength="3" maxlength="4000" required></textarea>`;

function support(lang: Language, threads: Awaited<ReturnType<typeof supportThreads>>) {
  const existing = threads.map((thread) => `<article><h3><bdi>${esc(thread.subject)}</bdi></h3>` + thread.messages.map((line) =>
    `<p>${day(line.created_at)} · ${t(lang, line.author === 'customer' ? ['Vous', 'أنتم'] : ['Éditeur', 'الناشر'])} : ` +
    `<bdi>${esc(line.body)}</bdi></p>`).join('') +
    (thread.state === 'open' ? send(lang, '/compte/assistance/' + esc(thread.id),
      area(lang, 'reply-' + thread.id, ['Compléter', 'إضافة']) + button(lang, ['Ajouter', 'أضف']))
      : `<p>${t(lang, ['Demande close', 'طلب مغلق'])}</p>`) + '</article>').join('');
  return `<section><h2>${t(lang, ['Assistance', 'المساعدة'])}</h2>
<p>${t(lang, ['N’écrivez aucune donnée sur vos adhérents ni aucun mot de passe.',
    'لا تكتبوا أي معطيات عن المنخرطين ولا أي كلمة مرور.'])}</p>` + send(lang, '/compte/assistance',
    field(lang, 'subject', ['Objet', 'الموضوع'], 'name="subject" minlength="3" maxlength="150"') +
    area(lang, 'body', ['Message', 'الرسالة']) + button(lang, ['Envoyer la demande', 'إرسال الطلب'])) + existing + '</section>';
}

const identity = (lang: Language, owner: Awaited<ReturnType<typeof customerAccount>>) =>
  `<p><bdi>${esc(owner.organisationName)}</bdi> · ${t(lang, natures[owner.nature])}</p>` +
  send(lang, '/deconnexion', button(lang, ['Se déconnecter', 'تسجيل الخروج']));

export function enrolmentAccount(lang: Language, owner: Awaited<ReturnType<typeof customerAccount>>, security: SecurityView,
  notice: Notice) {
  return page(lang, '/compte', ['Mon compte', 'حسابي'], identity(lang, owner) +
    `<p>${t(lang, ['La double authentification est obligatoire : activez-la pour accéder à vos licences.',
      'المصادقة الثنائية إلزامية: فعلوها للوصول إلى رخصكم.'])}</p>` + securitySection(lang, security), notice);
}

export function account(lang: Language, owner: Awaited<ReturnType<typeof customerAccount>>, history: History, sale: Sale,
  notice: Notice, distributions: Distribution[], threads: Awaited<ReturnType<typeof supportThreads>>,
  security: SecurityView) {
  const titles = [...new Set(history.titles.map((row) => String(row.id)))]
    .map((id) => titleCard(lang, history.titles.filter((row) => row.id === id), sale)).join('');
  const orders = history.orders.map((order) => `<li>${day(order.created_at)} : ${t(lang, offers[order.offer as Offer])}, ` +
    `${price(lang, Number(order.price_dzd))}, ${t(lang, order.state === 'fulfilled' ? ['Délivrée', 'سُلّمت']
      : order.state === 'cancelled' ? ['Annulée', 'ملغاة'] : ['En attente de paiement', 'في انتظار الدفع'])}</li>`).join('');
  const none: Text = ['Rien pour le moment.', 'لا شيء بعد.'];
  return page(lang, '/compte', ['Mon compte', 'حسابي'],
    identity(lang, owner) +
    `<h2>${t(lang, ['Mes licences', 'رخصي'])}</h2>${titles || '<p>' + t(lang, none) + '</p>'}` +
    downloads(lang, distributions) + orderForm(lang, owner.nature, sale) +
    `<section><h2>${t(lang, ['Mes commandes', 'طلباتي'])}</h2>${orders ? '<ul>' + orders + '</ul>' : '<p>' + t(lang, none) + '</p>'}</section>` + securitySection(lang, security) +
    support(lang, threads), notice);
}
