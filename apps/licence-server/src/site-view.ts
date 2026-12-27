// The public site of the product and the forms one reaches before signing in. It only states what is delivered.
import { card } from '../../../packages/ui/src/kit.ts';
import type { Nature } from '../../../packages/contracts/src/editions.ts';
import { catalogue } from './register.ts';
import { button, errors, esc, field, link, natures, offers, price, publicPage, send, t, declarationFields } from './layout.ts';
import type { Language, Offer, Text } from './layout.ts';
import type { Notice } from './web.ts';

// Functions of both editions, present in the application today (ROADMAP §13).
const delivered: [Text, Text][] = [
  [['Adhérents et familles', 'المنخرطون والعائلات'],
    ['Dossiers, adhésions, inscriptions depuis le compte et espace famille, sans sanction croisée entre membres.',
      'الملفات والانخراط والتسجيل من الحساب وفضاء العائلة، دون معاقبة فرد بسبب آخر.']],
  [['Gouvernance', 'الحوكمة'],
    ['Mandats, réunions, votes, procès-verbaux et suivi des décisions, selon les statuts.',
      'العهدات والاجتماعات والتصويت والمحاضر ومتابعة القرارات وفق القانون الأساسي.']],
  [['Sections et activités', 'الأقسام والنشاطات'],
    ['Sections, groupes, séances, présences manuelles et inscriptions à l’association.',
      'الأقسام والأفواج والحصص وتسجيل الحضور يدوياً وطلبات الانخراط في الجمعية.']],
  [['Finances', 'المالية'],
    ['Cotisations en dinars, encaissements rapprochés, dépenses autorisées, écritures en partie double.',
      'الاشتراكات بالدينار ومطابقة المقبوضات والنفقات المرخصة والقيد المزدوج.']],
  [['Site public et communication', 'الموقع العمومي والتواصل'],
    ['Le site de votre association avec sa charte, ses actualités et son calendrier, et les messages aux adhérents.',
      'موقع جمعيتكم بهويته وأخباره ورزنامته، والرسائل إلى المنخرطين.']],
  [['Vos données chez vous', 'معطياتكم عندكم'],
    ['Installée sur votre hébergement en Algérie, avec sauvegarde chiffrée, restauration et export.',
      'تثبت على استضافتكم في الجزائر، مع نسخ احتياطي مشفر واسترجاع وتصدير.']],
];

const cards = (lang: Language) => '<div class="nj-grid">' +
  delivered.map(([title, body]) => card(t(lang, title), `<p>${t(lang, body)}</p>`)).join('') + '</div>';

const term = (offer: Offer): Text => catalogue.offers[offer].term === 'annual' ? ['par an', 'في السنة'] : ['une fois', 'مرة واحدة'];
const audience: Record<Offer, Text> = {
  essentiel: ['Associations de droit commun, hors clubs sportifs amateurs.', 'الجمعيات العادية، دون النوادي الرياضية الهاوية.'],
  'pro-annual': ['Associations et clubs sportifs amateurs.', 'الجمعيات والنوادي الرياضية الهاوية.'],
  'pro-perpetual': ['Usage permanent, pour les mêmes organisations.', 'استعمال دائم لنفس الهيئات.'],
};

function pricing(lang: Language) {
  return '<div class="nj-grid">' + (Object.keys(catalogue.offers) as Offer[]).map((code) => {
    const offer = catalogue.offers[code];
    return card(t(lang, offers[code]), `<p class="nj-price">${price(lang, offer.priceDzd)} <span>${t(lang, term(code))}</span></p>
<p>${t(lang, audience[code])}</p>`, offer.onSale
      ? `<a class="nj-btn" href="${link(lang, '/inscription')}">${t(lang, ['Inscrire mon organisation', 'تسجيل هيئتي'])}</a>`
      : `<p>${t(lang, ['Pas encore en vente.', 'غير معروض للبيع بعد.'])}</p>`);
  }).join('') + '</div>';
}

function comparison(lang: Language) {
  const yes: Text = ['Oui', 'نعم'];
  const rows: [Text, Text, Text][] = [
    [['Adhérents, familles, gouvernance, activités, finances, site et communication', 'المنخرطون والعائلات والحوكمة والنشاطات والمالية والموقع والتواصل'], yes, yes],
    [['Français et arabe, mobile, accessibilité', 'العربية والفرنسية والهاتف وإمكانية الوصول'], yes, yes],
    [['Sécurité, sauvegarde, restauration et export', 'الأمن والنسخ الاحتياطي والاسترجاع والتصدير'], yes, yes],
    [['Clubs sportifs amateurs (CSA)', 'النوادي الرياضية الهاوية'], ['Non', 'لا'], yes],
    [['Inscriptions en ligne aux activités, stages et formations', 'التسجيل عبر الإنترنت في الأنشطة والتربصات والتكوين'],
      ['Adhésion en ligne à l’association', 'الانخراط في الجمعية عبر الإنترنت'], yes],
    [['Signature NASSIJ sur le site public', 'توقيع نسيج على الموقع العمومي'], ['Obligatoire', 'إلزامي'], ['Facultative', 'اختياري']],
    [['Grades et ceintures (CSA)', 'الرتب والأحزمة (النوادي)'], ['Non', 'لا'], yes],
    [['Nombre d’adhérents', 'عدد المنخرطين'], ['Sans plafond commercial', 'دون سقف تجاري'], ['Sans plafond commercial', 'دون سقف تجاري']],
  ];
  const caption = t(lang, ['Ce que comprend chaque édition', 'ما تتضمنه كل نسخة']);
  return `<div class="scroll" role="region" tabindex="0" aria-label="${caption}"><table><caption>${caption}</caption><thead><tr>
<th scope="col">${t(lang, ['Fonction', 'الوظيفة'])}</th><th scope="col">${t(lang, offers.essentiel)}</th><th scope="col">${t(lang, ['Pro', 'المحترف'])}</th></tr></thead><tbody>` +
    rows.map(([label, free, pro]) => `<tr><th scope="row">${t(lang, label)}</th><td>${t(lang, free)}</td><td>${t(lang, pro)}</td></tr>`).join('') +
    `</tbody></table></div><p>${t(lang, ['Les extensions Pro avancées prévues ne sont pas encore livrées et ne sont pas vendues comme telles.',
      'ملحقات المحترف المتقدمة المبرمجة لم تُسلَّم بعد ولا تُباع على أنها متوفرة.'])}</p>`;
}

export function home(lang: Language) {
  return publicPage(lang, '/', ['La gestion des associations et clubs sportifs amateurs', 'تسيير الجمعيات والنوادي الرياضية الهاوية'],
    `<p class="nj-lead">${t(lang, ['NASSIJ réunit adhérents, familles, réunions, activités et cotisations, en français et en arabe, sur un hébergement en Algérie.',
      'يجمع نسيج المنخرطين والعائلات والاجتماعات والنشاطات والاشتراكات، بالعربية والفرنسية، على استضافة في الجزائر.'])}</p>
<p class="nj-actions"><a class="nj-btn" href="${link(lang, '/inscription')}">${t(lang, ['Inscrire mon organisation', 'تسجيل هيئتي'])}</a>
<a class="nj-btn is-secondary" href="${link(lang, '/connexion')}">${t(lang, ['Se connecter', 'تسجيل الدخول'])}</a></p>
<h2>${t(lang, ['Ce que fait l’application', 'ما يقوم به التطبيق'])}</h2>${cards(lang)}
<h2>${t(lang, ['Les offres', 'العروض'])}</h2>${pricing(lang)}
<p>${t(lang, ['Les installations de NASSIJ sont exclusivement hébergées en Algérie.', 'تُستضاف تثبيتات نسيج في الجزائر حصرا.'])}</p>`,
    { wide: true });
}

export const featuresPage = (lang: Language) => publicPage(lang, '/fonctionnalites', ['Fonctionnalités', 'المزايا'],
  cards(lang) + `<h2>${t(lang, ['Gratuit et Pro', 'المجاني والمحترف'])}</h2>` + comparison(lang), { wide: true });

export const pricingPage = (lang: Language) => publicPage(lang, '/tarifs', ['Tarifs', 'الأسعار'],
  pricing(lang) + comparison(lang) + `<p>${t(lang, ['Une offre Pro est activée après rapprochement du paiement par l’éditeur ; il n’y a pas de paiement en ligne.',
    'يُفعَّل العرض المحترف بعد مطابقة الناشر للدفع، ولا يوجد دفع عبر الإنترنت.'])}</p>`, { wide: true });

export function documentationPage(lang: Language) {
  const ordered = (items: Text[]) => '<ol>' + items.map((item) => `<li>${t(lang, item)}</li>`).join('') + '</ol>';
  return publicPage(lang, '/documentation', ['Documentation', 'الوثائق'],
    `<h2>${t(lang, ['Avant d’installer', 'قبل التثبيت'])}</h2><p>${t(lang, ['Node.js 22.24 ou 24, une base MariaDB dédiée, un domaine en HTTPS et un dossier privé hors du site web, chez un hébergeur en Algérie.',
      'Node.js 22.24 أو 24، وقاعدة MariaDB مخصصة، ونطاق بـ HTTPS، ومجلد خاص خارج الموقع، لدى مستضيف في الجزائر.'])}</p>
<h2>${t(lang, ['Les étapes', 'الخطوات'])}</h2>` + ordered([
      ['Inscrire l’organisation et commander une licence.', 'تسجيل الهيئة وطلب رخصة.'],
      ['Télécharger le paquet et son manifeste signé depuis l’espace client.', 'تنزيل الحزمة وبيانها الموقع من فضاء الزبون.'],
      ['Préparer la configuration sur le serveur, puis créer la base avec la commande de migration.', 'تحضير الإعدادات على الخادم ثم إنشاء القاعدة بأمر الترحيل.'],
      ['Activer la licence pour votre domaine avec la clé générée dans l’espace client.', 'تفعيل الرخصة لنطاقكم بالمفتاح المنشأ في فضاء الزبون.'],
      ['Ouvrir le site et suivre l’assistant d’installation.', 'فتح الموقع واتباع مساعد التثبيت.'],
    ]) + `<h2>${t(lang, ['Changer d’hébergeur ou de domaine', 'تغيير المستضيف أو النطاق'])}</h2>
<p>${t(lang, ['Sauvegardez, libérez le domaine depuis l’application ou l’espace client, puis activez la nouvelle installation.',
      'أنشئوا نسخة احتياطية وحرروا النطاق من التطبيق أو من فضاء الزبون ثم فعلوا التثبيت الجديد.'])}</p>
<p>${t(lang, ['Chaque paquet contient le guide détaillé d’installation, de mise à jour et de restauration.', 'تتضمن كل حزمة دليل التثبيت والتحديث والاسترجاع.'])}</p>`);
}

export const helpPage = (lang: Language) => publicPage(lang, '/aide', ['Assistance', 'المساعدة'],
  `<p>${t(lang, ['Les demandes d’assistance sont ouvertes depuis l’espace client et l’éditeur y répond.',
    'تُفتح طلبات المساعدة من فضاء الزبون ويرد عليها الناشر.'])}</p>
<p>${t(lang, ['N’écrivez aucune donnée sur vos adhérents ni aucun mot de passe.', 'لا تكتبوا أي معطيات عن المنخرطين ولا أي كلمة مرور.'])}</p>
<p><a class="nj-btn" href="${link(lang, '/compte/assistance')}">${t(lang, ['Ouvrir une demande', 'فتح طلب'])}</a></p>
<p><a href="${link(lang, '/recuperation')}">${t(lang, ['Mot de passe oublié', 'نسيت كلمة المرور'])}</a></p>`);

export function registrationForm(lang: Language, erreur: string | undefined) {
  const choices = (Object.keys(natures) as Nature[])
    .map((nature) => `<option value="${nature}">${t(lang, natures[nature])}</option>`).join('');
  return publicPage(lang, '/inscription', ['Inscription', 'التسجيل'], '<div class="panel">' + send(lang, '/inscription',
    field(lang, 'organisation', ['Nom de l’organisation', 'اسم الهيئة'], 'name="organisationName" minlength="2" maxlength="200"') +
    `<label for="nature">${t(lang, ['Statut', 'الصفة'])}</label><select id="nature" name="nature">${choices}</select>` +
    declarationFields(lang, 'registration') +
    field(lang, 'email', ['Courriel', 'البريد الإلكتروني'], 'name="email" type="email" autocomplete="email"') +
    field(lang, 'password', ['Mot de passe (15 caractères au moins)', 'كلمة المرور (15 حرفا على الأقل)'],
      'name="password" type="password" minlength="15" maxlength="128" autocomplete="new-password"') +
    button(lang, ['Créer le compte', 'إنشاء الحساب'])) + '</div>', { notice: { erreur } });
}

export function loginForm(lang: Language, notice: Notice) {
  return publicPage(lang, '/connexion', ['Connexion', 'تسجيل الدخول'], '<div class="panel">' + send(lang, '/connexion',
    field(lang, 'email', ['Courriel', 'البريد الإلكتروني'], 'name="email" type="email" autocomplete="email"') +
    field(lang, 'password', ['Mot de passe', 'كلمة المرور'], 'name="password" type="password" autocomplete="current-password"') +
    `<label for="code">${t(lang, ['Code à usage unique (si activé)', 'رمز لمرة واحدة (إن كان مفعلا)'])}</label>` +
    `<input id="code" name="code" autocomplete="one-time-code" maxlength="40" dir="ltr">` +
    button(lang, ['Se connecter', 'دخول'])) +
    `<p><a href="${link(lang, '/recuperation')}">${t(lang, ['Mot de passe oublié', 'نسيت كلمة المرور'])}</a></p>
<p><a href="${link(lang, '/inscription')}">${t(lang, ['Inscrire mon organisation', 'تسجيل هيئتي'])}</a></p></div>`, { notice });
}

export const newPassword = (lang: Language, name: string) => field(lang, 'new-password',
  ['Nouveau mot de passe (15 caractères au moins)', 'كلمة المرور الجديدة (15 حرفا على الأقل)'],
  `name="${name}" type="password" minlength="15" maxlength="128" autocomplete="new-password"`);
const hidden = (token: string) => `<input type="hidden" name="jeton" value="${esc(token)}">`;

export function verificationForm(lang: Language, token: string, notice: Notice) {
  return publicPage(lang, '/verification', ['Vérification de l’adresse', 'تأكيد البريد'],
    send(lang, '/verification', hidden(token) + button(lang, ['Confirmer mon adresse', 'تأكيد بريدي'])), { notice });
}

export function recoveryForm(lang: Language, available: boolean, notice: Notice) {
  return publicPage(lang, '/recuperation', ['Mot de passe oublié', 'نسيت كلمة المرور'], available
    ? send(lang, '/recuperation', field(lang, 'email', ['Courriel', 'البريد الإلكتروني'],
      'name="email" type="email" autocomplete="email"') + button(lang, ['Envoyer le lien', 'أرسل الرابط']))
    : '<p>' + t(lang, errors.MAIL_UNAVAILABLE!) + '</p>', { notice });
}

export function resetForm(lang: Language, token: string, notice: Notice) {
  return publicPage(lang, '/reinitialisation', ['Nouveau mot de passe', 'كلمة مرور جديدة'], send(lang, '/reinitialisation',
    hidden(token) + newPassword(lang, 'password') + button(lang, ['Changer le mot de passe', 'تغيير كلمة المرور'])), { notice });
}
