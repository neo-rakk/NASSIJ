// The public site of the product and the forms one reaches before signing in. It only states what is delivered.
import { icon } from '../../../packages/ui/src/icons.ts';
import type { Icon } from '../../../packages/ui/src/icons.ts';
import type { Nature } from '../../../packages/contracts/src/editions.ts';
import { catalogue } from './register.ts';
import { button, errors, esc, field, fold, link, natures, offers, price, publicPage, send, t, declarationFields } from './layout.ts';
import type { Language, Offer, Text } from './layout.ts';
import type { Notice } from './web.ts';

// Public claims follow the delivered software in EDITIONS-001. Hosting qualification is independent.
const delivered: { id: string; glyph: Icon; title: Text; body: Text }[] = [
  { id: 'gouvernance', glyph: 'governance', title: ['Gouvernance', 'الحوكمة'],
    body: ['Préparez les réunions, suivez les mandats et consignez les décisions et procès-verbaux.',
      'حضّروا الاجتماعات وتابعوا العهدات وسجّلوا القرارات والمحاضر.'] },
  { id: 'familles', glyph: 'family', title: ['Adhérents et familles', 'المنخرطون والعائلات'],
    body: ['Suivez les adhésions et renouvellements, délivrez les cartes et donnez aux familles un espace dédié.',
      'تابعوا الانخراط والتجديد، وأصدروا البطاقات وأتيحوا للعائلات فضاءً خاصًا.'] },
  { id: 'cotisations', glyph: 'money', title: ['Cotisations', 'الاشتراكات'],
    body: ['Consultez les échéances, rapprochez les encaissements et délivrez les reçus. Les créances restent individuelles.',
      'اطّلعوا على الآجال وطابقوا المقبوضات وأصدروا الإيصالات. تبقى المستحقات فردية.'] },
  { id: 'activites', glyph: 'calendar', title: ['Sections et activités', 'الأقسام والنشاطات'],
    body: ['Organisez vos groupes, ateliers et séances. Retrouvez les inscriptions à l’association et les présences manuelles.',
      'نظّموا الأفواج والورشات والحصص، وتابعوا طلبات الانخراط والحضور المسجّل يدويًا.'] },
  { id: 'sport', glyph: 'activity', title: ['Disciplines sportives · Pro CSA', 'التخصصات الرياضية · المحترف للنوادي'],
    body: ['Structurez les disciplines, catégories, équipes et affectations des encadrants de votre club amateur.',
      'نظّموا تخصصات النادي الهاوي وفئاته وفرقه وتعيينات المؤطرين.'] },
  { id: 'donnees', glyph: 'shield', title: ['Sauvegarde et continuité', 'النسخ الاحتياطي والاستمرارية'],
    body: ['Sauvegardez et restaurez votre instance. Les personnes habilitées conservent la lecture et l’export après la fin du bail.',
      'انسخوا بيانات التثبيت احتياطيًا واستعيدوها. ويمكن للمخولين مواصلة الاطلاع والتصدير بعد انقضاء الإيجار التشغيلي.'] },
];

function featureCards(lang: Language, heading: 'h2' | 'h3') {
  return '<div class="nj-site-grid nj-site-features">' + delivered.map(({ id, glyph, title, body }) =>
    `<article id="${id}" class="nj-site-card"><div class="nj-site-icon">${icon(glyph)}</div>
<${heading}>${t(lang, title)}</${heading}><p>${t(lang, body)}</p></article>`).join('') + '</div>';
}

const signup: Text = ['Inscrire mon organisation', 'تسجيل هيئتي'];
const download: Text = ['Accéder aux téléchargements', 'الدخول إلى التنزيلات'];
function action(lang: Language, path: string, label: Text, secondary = false) {
  return `<a class="nj-btn${secondary ? ' is-secondary' : ''}" href="${link(lang, path)}">${t(lang, label)}</a>`;
}

function illustration(lang: Language) {
  const entries = delivered.slice(0, 4).map(({ glyph, title, id }) =>
    `<li><a href="${link(lang, '/fonctionnalites')}#${id}">${icon(glyph)} <span>${t(lang, title)}</span></a></li>`);
  return `<figure class="nj-site-preview">
<figcaption>${t(lang, ['Aperçu illustratif des espaces', 'عرض توضيحي للفضاءات'])}</figcaption>
<ul>${entries.join('')}</ul>
</figure>`;
}

const term = (offer: Offer): Text => catalogue.offers[offer].term === 'annual' ? ['par an', 'في السنة'] : ['une fois', 'مرة واحدة'];
const audience: Record<Offer, Text> = {
  essentiel: ['Associations de droit commun, hors clubs sportifs amateurs.', 'الجمعيات العادية، دون النوادي الرياضية الهاوية.'],
  'pro-annual': ['Associations et clubs sportifs amateurs.', 'الجمعيات والنوادي الرياضية الهاوية.'],
  'pro-perpetual': ['Usage permanent, pour les mêmes organisations.', 'استعمال دائم لنفس الهيئات.'],
};

function pricing(lang: Language, heading: 'h2' | 'h3') {
  return '<div class="nj-site-grid nj-site-pricing">' + (Object.keys(catalogue.offers) as Offer[]).map((code) => {
    const offer = catalogue.offers[code];
    const next = offer.onSale ? (code === 'essentiel' ? action(lang, '/inscription', signup) :
      action(lang, '/compte/commandes', ['Voir les commandes', 'عرض الطلبات'], true)) :
      `<p class="nj-site-offer-status">${t(lang, ['Ouverture commerciale à venir', 'الإتاحة التجارية لاحقًا'])}</p>`;
    return `<article class="nj-site-card">
<${heading}>${t(lang, offers[code])}</${heading}>
<p class="nj-price">${price(lang, offer.priceDzd)} <span>${t(lang, term(code))}</span></p>
<p>${t(lang, audience[code])}</p>
${next}</article>`;
  }).join('') + '</div>';
}

function comparison(lang: Language) {
  const yes: Text = ['Oui', 'نعم'];
  const rows: [Text, Text, Text][] = [
    [['Adhérents, familles, gouvernance, activités et cotisations', 'المنخرطون والعائلات والحوكمة والنشاطات والاشتراكات'], yes, yes],
    [['Carte d’adhérent et vérification simple', 'بطاقة المنخرط والتحقق البسيط'], yes, yes],
    [['Sauvegarde, restauration et export', 'النسخ الاحتياطي والاسترجاع والتصدير'], yes, yes],
    [['Clubs sportifs amateurs (CSA)', 'النوادي الرياضية الهاوية'], ['Non', 'لا'], yes],
    [['Inscriptions en ligne aux activités, stages et formations', 'التسجيل عبر الإنترنت في الأنشطة والتربصات والتكوين'],
      ['Adhésion en ligne à l’association', 'الانخراط في الجمعية عبر الإنترنت'], yes],
    [['Signature NASSIJ sur le site public', 'توقيع نسيج على الموقع العمومي'], ['Obligatoire', 'إلزامي'], ['Facultative', 'اختياري']],
    [['Contrôle d’accès et pointage par scan', 'مراقبة الدخول وتسجيل الحضور بالمسح'], ['Non', 'لا'], yes],
    [['Nombre d’adhérents', 'عدد المنخرطين'], ['Sans plafond commercial', 'دون سقف تجاري'], ['Sans plafond commercial', 'دون سقف تجاري']],
  ];
  const caption = t(lang, ['Ce que comprend chaque édition', 'ما تتضمنه كل نسخة']);
  return `<div class="scroll" role="region" tabindex="0" aria-label="${caption}"><table><caption>${caption}</caption><thead><tr>
<th scope="col">${t(lang, ['Fonction', 'الوظيفة'])}</th><th scope="col">${t(lang, offers.essentiel)}</th><th scope="col">${t(lang, ['Pro', 'المحترف'])}</th></tr></thead><tbody>` +
    rows.map(([label, free, pro]) => `<tr><th scope="row">${t(lang, label)}</th><td>${t(lang, free)}</td><td>${t(lang, pro)}</td></tr>`).join('') +
    `</tbody></table></div>`;
}

function audiences(lang: Language) {
  return `<div class="nj-site-grid nj-site-audiences">
<article class="nj-site-card"><div class="nj-site-icon">${icon('people')}</div>
<h3>${t(lang, ['Associations', 'الجمعيات'])}</h3>
<p>${t(lang, ['Gérez les adhésions, la vie statutaire et les cotisations avec le socle Gratuit.',
    'سيّروا الانخراط والحياة النظامية والاشتراكات باستخدام النسخة المجانية.'])}</p>
<a href="${link(lang, '/tarifs')}#comparateur">${t(lang, ['Comparer Gratuit et Pro', 'قارنوا المجاني والمحترف'])}</a></article>
<article class="nj-site-card"><div class="nj-site-icon">${icon('activity')}</div>
<h3>${t(lang, ['Clubs sportifs amateurs', 'النوادي الرياضية الهاوية'])}</h3>
<p>${t(lang, ['Retrouvez vos sections, disciplines et équipes dans l’édition Pro pour les CSA.',
    'اجمعوا أقسامكم وتخصصاتكم وفرقكم في النسخة المحترفة للنوادي الرياضية الهاوية.'])}</p>
<a href="${link(lang, '/fonctionnalites')}#sport">${t(lang, ['Explorer la gestion par discipline', 'استكشفوا التسيير حسب التخصص'])}</a></article>
</div>`;
}

function faq(lang: Language) {
  const answers: [Text, Text][] = [
    [['Où sont hébergées les données ?', 'أين تُستضاف البيانات؟'],
      ['L’organisation choisit son hébergement en Algérie. Les dossiers restent sur son installation.',
        'تختار الهيئة استضافتها في الجزائر، وتبقى ملفاتها على تثبيتها الخاص.']],
    [['Que se passe-t-il si mon bail expire ?', 'ماذا يحدث عند انتهاء الإيجار التشغيلي؟'],
      ['La modification est bloquée à l’expiration du bail. La consultation et l’export autorisés restent accessibles.',
        'يتوقف التعديل عند الانتهاء، ويظل الاطلاع والتصدير متاحين وفق الصلاحيات.']],
    [['L’hébergement est-il inclus ?', 'هل الاستضافة مشمولة؟'],
      ['Les tarifs concernent le logiciel. L’hébergement et les prestations d’installation ou d’accompagnement sont distincts.',
        'الأسعار تخص البرنامج. الاستضافة وخدمات التثبيت والمرافقة منفصلة.']],
  ];
  return `<section class="nj-site-section"><h2>${t(lang, ['Questions fréquentes', 'أسئلة متكررة'])}</h2>
<div class="nj-site-disclosures">${answers.map(([label, value]) => fold(lang, label, `<p>${t(lang, value)}</p>`)).join('')}</div></section>`;
}

export function home(lang: Language) {
  return publicPage(lang, '/', ['Le logiciel de gestion des associations et clubs sportifs amateurs',
    'برنامج تسيير الجمعيات والنوادي الرياضية الهاوية'],
  `<section class="nj-site-section"><h2>${t(lang, ['Un parcours pour votre organisation', 'مسار يناسب هيئتكم'])}</h2>${audiences(lang)}</section>
<section class="nj-site-section"><h2>${t(lang, ['Les outils de votre quotidien', 'أدوات التسيير اليومي'])}</h2>${featureCards(lang, 'h3')}</section>
<section class="nj-site-section"><h2>${t(lang, ['Les offres', 'العروض'])}</h2>${pricing(lang, 'h3')}
<div class="nj-actions">${action(lang, '/tarifs', ['Comparer les éditions', 'مقارنة النسخ'], true)}</div></section>
<section class="nj-site-section nj-site-download"><div>
<h2>${t(lang, ['Installer NASSIJ', 'تثبيت نسيج'])}</h2>
<p>${t(lang, ['Le guide présente les étapes pour un hébergement cPanel ou un VPS compatible.',
    'يعرض الدليل خطوات التثبيت على استضافة cPanel أو خادم افتراضي متوافق.'])}</p></div>
<div class="nj-actions">${action(lang, '/documentation', ['Consulter le guide', 'اطّلعوا على الدليل'], true)}
${action(lang, '/compte/telechargements', download)}</div></section>
${faq(lang)}
<section class="nj-site-section"><h2>${t(lang, ['Essayer NASSIJ Pro', 'جرّبوا نسيج المحترف'])}</h2>
<p>${t(lang, ['L’ouverture de la démonstration sera annoncée après la finalisation de la version.',
    'سيُعلن عن إتاحة العرض التجريبي بعد استكمال النسخة.'])}</p></section>`,
  { wide: true, hero: { figure: illustration(lang), copy: `
<p class="nj-lead">${t(lang, ['Réunissez adhésions, mandats, activités et cotisations dans votre propre installation. Les données sont hébergées en Algérie.',
    'اجمعوا الانخراط والعهدات والنشاطات والاشتراكات في تثبيتكم الخاص. تُستضاف البيانات في الجزائر.'])}</p>
<p class="nj-actions">${action(lang, '/inscription', signup)}
${action(lang, '/fonctionnalites', ['Explorer les fonctionnalités', 'استكشفوا المزايا'], true)}</p>` } });
}

export const featuresPage = (lang: Language) => publicPage(lang, '/fonctionnalites', ['Fonctionnalités', 'المزايا'],
  featureCards(lang, 'h2') + `<div class="nj-actions">${action(lang, '/tarifs', ['Comparer les éditions', 'مقارنة النسخ'])}</div>`, { wide: true });

export const pricingPage = (lang: Language) => publicPage(lang, '/tarifs', ['Tarifs', 'الأسعار'],
  pricing(lang, 'h2') + `<section id="comparateur" class="nj-site-section">
<h2>${t(lang, ['Comparer Gratuit et Pro', 'مقارنة المجاني والمحترف'])}</h2>
${comparison(lang)}
<p>${t(lang, ['Les tarifs Pro concernent le logiciel seul. Le paiement en ligne ouvrira après qualification.',
    'أسعار المحترف تخص البرنامج وحده. سيتاح الدفع عبر الإنترنت بعد التأهيل.'])}</p></section>${faq(lang)}`, { wide: true });

export function documentationPage(lang: Language) {
  const ordered = (items: Text[]) => '<ol>' + items.map((item) => `<li>${t(lang, item)}</li>`).join('') + '</ol>';
  return publicPage(lang, '/documentation', ['Documentation', 'الوثائق'],
    `<h2>${t(lang, ['Avant d’installer', 'قبل التثبيت'])}</h2><p>${t(lang, ['Node.js 22.24 ou 24, une base MariaDB dédiée, un domaine en HTTPS et un dossier privé hors du site web, chez un hébergeur en Algérie.',
      'Node.js 22.24 أو 24، وقاعدة MariaDB مخصصة، ونطاق بـ HTTPS، ومجلد خاص خارج الموقع، لدى مستضيف في الجزائر.'])}</p>
<h2>${t(lang, ['Choisir l’hébergement', 'اختيار الاستضافة'])}</h2>
<div class="nj-site-disclosures">
${fold(lang, ['cPanel avec Node.js / Passenger', '‏cPanel مع Node.js / Passenger'], ordered([
      ['Vérifiez la disponibilité de Node.js dans cPanel et créez une base MariaDB avec un compte dédié.',
        'تحققوا من توفر Node.js في cPanel وأنشئوا قاعدة MariaDB بحساب مخصص.'],
      ['Utilisez l’archive cPanel dans un dossier privé. Déclarez app.cjs comme fichier de démarrage.',
        'استخدموا أرشيف cPanel في مجلد خاص وحددوا app.cjs ملفًا للتشغيل.'],
    ]))}
${fold(lang, ['VPS Linux', 'خادم Linux افتراضي'], ordered([
      ['Préparez un compte de service dédié, MariaDB, Node.js et un mandataire HTTPS.',
        'جهّزوا حساب خدمة مخصصًا وMariaDB وNode.js ووسيط HTTPS.'],
      ['Utilisez l’archive VPS et suivez le guide fourni pour le service systemd et le mandataire.',
        'استخدموا أرشيف الخادم الافتراضي واتبعوا الدليل المرفق لإعداد خدمة systemd والوسيط.'],
    ]))}
</div>
<h2>${t(lang, ['Les étapes', 'الخطوات'])}</h2>` + ordered([
      ['Inscrire l’organisation et commander une licence.', 'تسجيل الهيئة وطلب رخصة.'],
      ['Télécharger le paquet et son manifeste signé depuis l’espace client.', 'تنزيل الحزمة وبيانها الموقع من فضاء الزبون.'],
      ['Préparer la configuration sur le serveur, puis créer la base avec la commande de migration.', 'تحضير الإعدادات على الخادم ثم إنشاء القاعدة بأمر الترحيل.'],
      ['Activer la licence pour votre domaine avec la clé générée dans l’espace client.', 'تفعيل الرخصة لنطاقكم بالمفتاح المنشأ في فضاء الزبون.'],
      ['Ouvrir le site et suivre l’assistant d’installation.', 'فتح الموقع واتباع مساعد التثبيت.'],
    ]) + `<h2>${t(lang, ['Changer d’hébergeur ou de domaine', 'تغيير المستضيف أو النطاق'])}</h2>
<p>${t(lang, ['Sauvegardez, libérez le domaine depuis l’application ou l’espace client, puis activez la nouvelle installation.',
      'أنشئوا نسخة احتياطية وحرروا النطاق من التطبيق أو من فضاء الزبون ثم فعلوا التثبيت الجديد.'])}</p>
<p>${t(lang, ['Chaque paquet contient le guide détaillé d’installation, de mise à jour et de restauration.', 'تتضمن كل حزمة دليل التثبيت والتحديث والاسترجاع.'])}</p>
<p>${action(lang, '/compte/telechargements', download)}</p>`, { wide: true });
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

export function loginForm(lang: Language, notice: Notice, destination?: 'telechargements' | 'commandes') {
  const path = destination ? '/connexion?destination=' + destination : '/connexion';
  const prompt: Text | undefined = destination === 'telechargements'
    ? ['Connectez-vous pour accéder aux téléchargements autorisés.', 'سجّلوا الدخول للوصول إلى التنزيلات المصرح بها.']
    : destination === 'commandes' ? ['Connectez-vous pour accéder à vos commandes.', 'سجّلوا الدخول للوصول إلى طلباتكم.'] : undefined;
  return publicPage(lang, path, ['Connexion', 'تسجيل الدخول'], '<div class="panel">' + send(lang, path,
    (prompt ? `<p>${t(lang, prompt)}</p>` : '') +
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
