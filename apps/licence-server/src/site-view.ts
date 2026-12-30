// The public site of the product and the forms one reaches before signing in. It only states what is delivered.
import { icon } from '../../../packages/ui/src/icons.ts';
import type { Icon } from '../../../packages/ui/src/icons.ts';
import type { Nature } from '../../../packages/contracts/src/editions.ts';
import { catalogue } from './register.ts';
import { button, errors, esc, field, fold, link, natures, offers, price, publicPage, send, t, declarationFields } from './layout.ts';
import type { Language, Offer, Text } from './layout.ts';
import type { Notice } from './web.ts';
import type { PublicSite } from './public-site.ts';
import { brandFile } from '../../../packages/ui/src/assets.ts';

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

function featureList(lang: Language) {
  return '<div class="nj-site-features">' + delivered.map(({ id, glyph, title, body }) =>
    `<article id="${id}"><span class="nj-line-icon">${icon(glyph)}</span>
<h2>${t(lang, title)}</h2><p>${t(lang, body)}</p></article>`).join('') + '</div>';
}

const signup: Text = ['Inscrire mon organisation', 'تسجيل هيئتي'];
const download: Text = ['Accéder aux téléchargements', 'الدخول إلى التنزيلات'];
function action(lang: Language, path: string, label: Text, secondary = false) {
  return `<a class="nj-btn${secondary ? ' is-secondary' : ''}" href="${link(lang, path)}">${t(lang, label)}</a>`;
}

const prelabel: Text = ['Se préinscrire', 'التسجيل المسبق'];
const prepath = (lang: Language) => link(lang, '/') + '#preinscription';
const visual = (name: string, alt: string, width: number, height: number, eager = false) =>
  `<img src="/${brandFile(name)}" alt="${esc(alt)}" width="${width}" height="${height}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">`;

const roles = [
  { id: 'secretariat', title: ['Secrétariat général', 'الأمانة العامة'],
    head: ['Les échéances du bureau, au même endroit', 'آجال المكتب في مكان واحد'],
    story: ['Avant la réunion, le secrétaire retrouve les échéances et les dossiers à examiner. Après la séance, il peut consigner les décisions et préparer le procès-verbal.',
      'قبل الاجتماع، يجد الأمين العام الآجال والملفات قيد الدراسة. وبعده، يسجل القرارات ويحضّر المحضر.'] },
  { id: 'tresorerie', title: ['Trésorerie', 'الخزينة'],
    head: ['Du règlement au reçu', 'من التسديد إلى الإيصال'],
    story: ['La trésorière vérifie les règlements à rapprocher, identifie les cotisations échues et retrouve les montants déjà encaissés.',
      'تراجع أمينة الخزينة التسديدات للمطابقة، وتحدد الاشتراكات المتأخرة وتطّلع على المبالغ المقبوضة.'] },
  { id: 'encadrement', title: ['Encadrement', 'التأطير'],
    head: ['Préparer la prochaine séance', 'التحضير للحصة المقبلة'],
    story: ['L’encadrant consulte ses séances à venir et retrouve celles dont les présences restent à saisir.',
      'يطّلع المؤطر على حصصه القادمة ويجد الحصص التي بقي تسجيل حضورها.'] },
  { id: 'famille', title: ['Adhérents et parents', 'المنخرطون والأولياء'],
    head: ['Un accès pour suivre ses démarches', 'فضاء لمتابعة الإجراءات'],
    story: ['Le parent ouvre son espace famille pour suivre les inscriptions et les échéances des membres qu’il est habilité à représenter.',
      'يفتح الولي فضاء الأسرة لمتابعة التسجيلات وآجال الأعضاء الذين يحق له تمثيلهم.'] },
] satisfies { id: string; title: Text; head: Text; story: Text }[];

function productShot(lang: Language, role: typeof roles[number], eager = false) {
  const name = 'vitrine-' + role.id + '-' + lang;
  return `<figure class="nj-product-shot"><picture>
<source media="(max-width: 36rem)" srcset="/${brandFile(name + '-mobile')}" width="420" height="370">
${visual(name, t(lang, ['Écran NASSIJ · ', 'شاشة نسيج · ']) + t(lang, role.title), 1088, 600, eager)}</picture>
<figcaption>${t(lang, ['Interface NASSIJ · données fictives', 'واجهة نسيج · بيانات افتراضية'])}</figcaption></figure>`;
}

function heroProduct(lang: Language) {
  const destinations: [Icon, string, Text][] = [
    ['governance', '#assemblee', ['Gouvernance', 'الحوكمة']],
    ['people', '/fonctionnalites#familles', ['Adhérents', 'المنخرطون']],
    ['calendar', '/fonctionnalites#activites', ['Activités', 'النشاطات']],
  ];
  return `<div class="nj-hero-product">
<div class="nj-product-frame">
<div class="nj-product-title">${icon('folder')}${t(lang, ['Espace du secrétariat', 'فضاء الأمانة'])}</div>
${productShot(lang, roles[0]!, true)}
<nav class="nj-product-links" aria-label="${t(lang, ['Explorer les usages du produit', 'استكشفوا استخدامات البرنامج'])}">
${destinations.map(([glyph, href, label]) => {
    const [path, anchor] = href.split('#');
    return `<a href="${path ? link(lang, path) : ''}#${anchor}">${icon(glyph)}${t(lang, label)}</a>`;
  }).join('')}</nav></div></div>`;
}

const meetingSteps = [
  { id: 'agenda', glyph: 'calendar', label: ['Préparation', 'التحضير'],
    title: ['Mettre l’ordre du jour au clair', 'إعداد جدول أعمال واضح'],
    copy: ['Fixez le lieu et la date, puis précisez les sujets à examiner et les décisions à prendre.',
      'حدّدوا المكان والتاريخ، ثم اضبطوا المواضيع المطروحة والقرارات المطلوبة.'] },
  { id: 'notice', glyph: 'message', label: ['Convocations', 'الاستدعاءات'],
    title: ['Suivre les convocations', 'متابعة الاستدعاءات'],
    copy: ['Arrêtez la liste des membres à convoquer et conservez les preuves de transmission et de réception.',
      'اضبطوا قائمة الأعضاء المعنيين واحفظوا إثباتات الإرسال والاستلام.'] },
  { id: 'quorum', glyph: 'people', label: ['Quorum', 'النصاب'],
    title: ['Savoir qui compte au quorum', 'معرفة من يُحتسب ضمن النصاب'],
    copy: ['Consignez les présences et les représentations et consultez le résultat du quorum à la clôture.',
      'سجّلوا الحضور والتمثيل واطّلعوا على نتيجة النصاب عند اختتام الجلسة.'] },
  { id: 'minutes', glyph: 'file', label: ['Procès-verbal', 'المحضر'],
    title: ['Garder une trace de la séance', 'توثيق الجلسة'],
    copy: ['Rédigez le procès-verbal et soumettez-le à la validation interne prévue dans NASSIJ.',
      'حرّروا المحضر واعرضوه للمصادقة الداخلية وفق الإجراء المعتمد في نسيج.'] },
] satisfies { id: string; glyph: Icon; label: Text; title: Text; copy: Text }[];

function meetingStory(lang: Language) {
  return `<section id="assemblee" class="nj-site-section nj-meeting">
<div class="nj-section-lead"><h2>${t(lang, ['De l’ordre du jour au procès-verbal.', 'من جدول الأعمال إلى المحضر.'])}</h2>
<p>${t(lang, ['Suivez une assemblée générale à travers quatre moments clés.', 'تابعوا جمعية عامة عبر أربع مراحل أساسية.'])}</p></div>
<fieldset class="nj-meeting-steps"><legend class="sr-only">${t(lang, ['Étapes de l’assemblée générale', 'مراحل الجمعية العامة'])}</legend>
<div class="nj-step-controls">${meetingSteps.map(({ id, glyph, label }, index) =>
    `<input class="sr-only" id="step-${id}" type="radio" name="assembly-step" value="${id}" aria-controls="assembly-${id}"${index === 0 ? ' checked' : ''}>
<label for="step-${id}">${icon(glyph)}<span>${t(lang, label)}</span></label>`).join('')}</div>
${meetingSteps.map(({ id, title, copy, label }) => `<div class="nj-step-panel" id="assembly-${id}">
<div><h3>${t(lang, title)}</h3><p>${t(lang, copy)}</p></div>
<figure class="nj-product-shot"><picture>
<source media="(max-width: 36rem)" srcset="/${brandFile('vitrine-ag-' + id + '-' + lang + '-mobile')}" width="420" height="455">
${visual('vitrine-ag-' + id + '-' + lang, t(lang, ['Écran NASSIJ · ', 'شاشة نسيج · ']) + t(lang, label), 700, 405)}</picture>
<figcaption>${t(lang, ['Interface NASSIJ · données fictives', 'واجهة نسيج · بيانات افتراضية'])}</figcaption></figure></div>`).join('')}
</fieldset></section>`;
}

function uses(lang: Language) {
  return `<section id="usages" class="nj-site-section nj-use"><div class="nj-section-lead">
<h2>${t(lang, ['À chacun son espace.', 'لكل دور فضاؤه.'])}</h2>
<p>${t(lang, ['Explorez NASSIJ selon les responsabilités de chacun.', 'استكشفوا نسيج بحسب مسؤوليات كل طرف.'])}</p></div>
<div class="nj-role-list">${roles.map((role, index) =>
    `<details name="nj-role"${index === 0 ? ' open' : ''}><summary>${t(lang, role.title)}</summary>
<div class="nj-role"><div><h3>${t(lang, role.head)}</h3><p>${t(lang, role.story)}</p></div>${productShot(lang, role)}</div></details>`).join('')}</div></section>`;
}

const term = (offer: Offer): Text => catalogue.offers[offer].term === 'annual' ? ['par an', 'في السنة'] : ['une fois', 'مرة واحدة'];
const audience: Record<Offer, Text> = {
  essentiel: ['Associations de droit commun, hors clubs sportifs amateurs.', 'الجمعيات العادية، دون النوادي الرياضية الهاوية.'],
  'pro-annual': ['Associations et clubs sportifs amateurs.', 'الجمعيات والنوادي الرياضية الهاوية.'],
  'pro-perpetual': ['Usage permanent, pour les mêmes organisations.', 'استعمال دائم لنفس الهيئات.'],
};

function pricing(lang: Language, heading: 'h2' | 'h3', site: PublicSite) {
  return '<div class="nj-site-grid nj-site-pricing">' + (Object.keys(catalogue.offers) as Offer[]).map((code) => {
    const offer = catalogue.offers[code];
    const next = !site.portal ? '' : offer.onSale ? (code === 'essentiel' ? action(lang, '/inscription', signup) :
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
    rows.map(([label, free, pro]) => `<tr${free[0] === pro[0] ? ' data-common' : ''}><th scope="row">${t(lang, label)}</th><td>${t(lang, free)}</td><td>${t(lang, pro)}</td></tr>`).join('') +
    `</tbody></table></div>`;
}

function audiences(lang: Language) {
  return `<section id="organisations" class="nj-site-section nj-editorial">
${visual('vitrine-benevoles', '', 1200, 800)}
<div><h2>${t(lang, ['Pour l’association comme pour le club.', 'للجمعية كما للنادي.'])}</h2>
<div class="nj-role-list">
<details name="nj-audience" open><summary>${t(lang, ['Association de droit commun', 'جمعية خاضعة للقانون العام'])}</summary>
<p>${t(lang, ['Préparez vos réunions, délivrez les cartes d’adhérent et suivez les cotisations avec le socle Gratuit.',
    'حضّروا اجتماعاتكم وأصدروا بطاقات المنخرطين وتابعوا الاشتراكات بالنسخة المجانية.'])}</p>
<a href="${link(lang, '/tarifs')}#comparateur">${t(lang, ['Comparer Gratuit et Pro', 'قارنوا المجاني والمحترف'])}</a></details>
<details name="nj-audience"><summary>${t(lang, ['Club sportif amateur', 'نادٍ رياضي هاوٍ'])}</summary>
<p>${t(lang, ['Avec Pro, organisez les sections, disciplines, équipes et affectations des encadrants de votre club.',
    'نظّموا أقسام النادي وتخصصاته وفرقه وتعيينات المؤطرين بالنسخة المحترفة.'])}</p>
<a href="${link(lang, '/fonctionnalites')}#sport">${t(lang, ['Explorer la gestion par discipline', 'استكشفوا التسيير حسب التخصص'])}</a></details>
</div></div></section>`;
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
  return `<section class="nj-site-section nj-site-faq"><h2>${t(lang, ['Questions fréquentes', 'أسئلة متكررة'])}</h2>
<div class="nj-site-disclosures">${answers.map(([label, value]) => fold(lang, label, `<p>${t(lang, value)}</p>`)).join('')}</div></section>`;
}

function preForm(lang: Language, state: unknown) {
  const status: Record<string, Text> = {
    ok: ['Votre demande est enregistrée. Nous vous informerons de l’ouverture.', 'تم تسجيل طلبكم. سنعلمكم عند افتتاح الخدمة.'],
    invalide: ['Vérifiez le nom, le courriel et l’organisation, puis donnez votre accord.', 'تحققوا من الاسم والبريد والهيئة ثم أكدوا موافقتكم.'],
    limite: ['Trop de tentatives. Patientez quelques minutes avant de réessayer.', 'محاولات كثيرة. انتظروا بضع دقائق قبل المحاولة مرة أخرى.'],
    indisponible: ['Le service est momentanément indisponible. Réessayez dans quelques instants.', 'الخدمة غير متاحة مؤقتًا. حاولوا مرة أخرى بعد قليل.'],
  };
  const message = typeof state === 'string' && Object.hasOwn(status, state)
    ? `<p class="${state === 'ok' ? 'success' : 'error'}" role="${state === 'ok' ? 'status' : 'alert'}">${t(lang, status[state]!)}</p>` : '';
  return `<section id="preinscription" class="nj-site-section nj-preinscription"><div>
<h2>${t(lang, ['Soyez informé du lancement', 'تابعوا إطلاق نسيج'])}</h2>
<p>${t(lang, ['La préinscription sert à vous prévenir de l’ouverture. La création du compte et la commande d’une licence se font ensuite.',
    'يتيح لنا التسجيل المسبق إبلاغكم بموعد الافتتاح. يأتي إنشاء الحساب وطلب الرخصة بعد ذلك.'])}</p>
<p>${t(lang, ['Pour retirer votre accord, écrivez à', 'لسحب موافقتكم، راسلوا'])}
<a href="mailto:contact@nassij.org"><bdi>contact@nassij.org</bdi></a>.</p></div>
<div class="panel">${message}${send(lang, '/preinscription', `<input type="hidden" name="lang" value="${lang}">
<div class="nj-pre-fields"><div>${field(lang, 'pre-nom', ['Nom complet', 'الاسم الكامل'], 'name="full_name" autocomplete="name" minlength="2" maxlength="120"')}</div>
<div>${field(lang, 'pre-email', ['Courriel', 'البريد الإلكتروني'], 'name="email" autocomplete="email" type="email" dir="ltr" maxlength="190"')}</div>
<div>${field(lang, 'pre-org', ['Organisation', 'الهيئة'], 'name="organization" autocomplete="organization" minlength="2" maxlength="160"')}</div>
<div><label for="pre-wilaya">${t(lang, ['Wilaya (facultatif)', 'الولاية (اختياري)'])}</label>
<input id="pre-wilaya" name="wilaya" autocomplete="address-level1" maxlength="80"></div></div>
<div hidden><label for="pre-site">Website</label><input id="pre-site" name="website" tabindex="-1" autocomplete="off"></div>
<label class="check"><input type="checkbox" name="consent" required value="1">
${t(lang, ['J’accepte d’être contacté par NASSIJ au sujet de l’ouverture.', 'أوافق على أن يتواصل معي نسيج بشأن افتتاح الخدمة.'])}</label>
${button(lang, ['Confirmer ma préinscription', 'تأكيد تسجيلي المسبق'], 'nj-pre-submit')}`)}</div></section>`;
}

const defaultSite: PublicSite = { portal: true, preinscription: false };
export function home(lang: Language, site = defaultSite, state?: unknown) {
  const primary = site.preinscription ? `<a class="nj-btn" href="${prepath(lang)}">${t(lang, prelabel)}</a>`
    : action(lang, '/inscription', signup);
  return publicPage(lang, '/', ['Votre copilote', 'رفيقكم'],
  `${meetingStory(lang)}
${audiences(lang)}
${uses(lang)}
<section id="offres" class="nj-site-section nj-offers"><div class="nj-section-lead">
<h2>${t(lang, ['Gratuit ou Pro, selon vos usages.', 'المجاني أو المحترف، حسب احتياجاتكم.'])}</h2>
<p>${t(lang, ['Le socle de gestion est inclus dans les deux éditions. Pro accompagne aussi les clubs et les usages avancés.',
    'أساس التسيير متاح في النسختين. وترافق النسخة المحترفة أيضًا النوادي والاستخدامات المتقدمة.'])}</p></div>
${pricing(lang, 'h3', site)}
<div class="nj-actions">${action(lang, '/tarifs', ['Comparer les éditions', 'مقارنة النسخ'], true)}</div></section>
<section class="nj-site-section nj-site-download"><div>
<h2>${t(lang, ['Installer NASSIJ', 'تثبيت نسيج'])}</h2>
<p>${t(lang, ['Le guide présente les étapes pour un hébergement cPanel ou un VPS compatible.',
    'يعرض الدليل خطوات التثبيت على استضافة cPanel أو خادم افتراضي متوافق.'])}</p></div>
<div class="nj-actions">${action(lang, '/documentation', ['Consulter le guide', 'اطّلعوا على الدليل'], true)}
${site.portal ? action(lang, '/compte/telechargements', download) : ''}</div></section>
${faq(lang)}
${site.preinscription ? preForm(lang, state) : ''}
<p class="nj-demo-note">${t(lang, ['Essayer NASSIJ Pro : démonstration annoncée à la finalisation de la version.',
    'جرّبوا نسيج المحترف: سيُعلن عن العرض التجريبي بعد استكمال النسخة.'])}</p>`,
  { wide: true, site, hero: {
    audience: ['Associations et clubs sportifs amateurs', 'للجمعيات والنوادي الرياضية الهاوية'],
    ending: ['pour faire vivre votre association.', 'لتنشيط حياة جمعيتكم.'],
    figure: heroProduct(lang), copy: `
<p class="nj-lead">${t(lang, ['Réunions, adhésions, cotisations et activités, au même endroit. Allégez vos démarches et consacrez plus de temps à votre association.',
    'الاجتماعات والانخراط والاشتراكات والنشاطات في مكان واحد. بسّطوا إجراءاتكم وخصّصوا وقتًا أطول لجمعيتكم.'])}</p>
<p class="nj-actions">${primary}
<a class="nj-btn is-secondary" href="#assemblee">${t(lang, ['Découvrir le produit', 'اكتشفوا البرنامج'])}<span class="nj-next" aria-hidden="true">↘</span></a></p>
<p class="nj-hero-trust">${icon('shield')}${t(lang, ['Vos données sont hébergées en Algérie.', 'تُستضاف بياناتكم في الجزائر.'])}</p>` } });
}

export const featuresPage = (lang: Language, site = defaultSite) => publicPage(lang, '/fonctionnalites', ['Fonctionnalités', 'المزايا'],
  featureList(lang) + `<div class="nj-actions">${action(lang, '/tarifs', ['Comparer les éditions', 'مقارنة النسخ'])}</div>`, { wide: true, site });

export const pricingPage = (lang: Language, site = defaultSite) => publicPage(lang, '/tarifs', ['Tarifs', 'الأسعار'],
  pricing(lang, 'h2', site) + `<section id="comparateur" class="nj-site-section">
<h2>${t(lang, ['Comparer Gratuit et Pro', 'مقارنة المجاني والمحترف'])}</h2>
<details open class="nj-compare"><summary>${t(lang, ['Détail des fonctionnalités', 'تفاصيل المزايا'])}</summary>
<label class="check"><input type="checkbox" name="differences"> ${t(lang, ['Afficher seulement les différences', 'عرض الاختلافات فقط'])}</label>
${comparison(lang)}</details>
<p>${t(lang, ['Les tarifs Pro concernent le logiciel seul. Le paiement en ligne ouvrira après qualification.',
    'أسعار المحترف تخص البرنامج وحده. سيتاح الدفع عبر الإنترنت بعد التأهيل.'])}</p></section>
${site.preinscription ? `<a class="nj-btn" href="${prepath(lang)}">${t(lang, prelabel)}</a>` : ''}${faq(lang)}`, { wide: true, site });

export function documentationPage(lang: Language, site = defaultSite) {
  const ordered = (items: Text[]) => '<ol>' + items.map((item) => `<li>${t(lang, item)}</li>`).join('') + '</ol>';
  return publicPage(lang, '/documentation', ['Documentation', 'الوثائق'],
    `<div class="nj-site-guide"><h2>${t(lang, ['Avant d’installer', 'قبل التثبيت'])}</h2><p>${t(lang, ['Node.js 22.24 ou 24, une base MariaDB dédiée, un domaine en HTTPS et un dossier privé hors du site web, chez un hébergeur en Algérie.',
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
${site.portal ? `<p>${action(lang, '/compte/telechargements', download)}</p>` : ''}</div>`, { wide: true, site });
}

export const helpPage = (lang: Language, site = defaultSite) => publicPage(lang, '/aide', ['Assistance', 'المساعدة'],
  `<div class="nj-site-guide nj-site-help">${site.portal ? `<p>${t(lang, ['Les demandes d’assistance sont ouvertes depuis l’espace client et l’éditeur y répond.',
    'تُفتح طلبات المساعدة من فضاء الزبون ويرد عليها الناشر.'])}</p>
<p>${t(lang, ['N’écrivez aucune donnée sur vos adhérents ni aucun mot de passe.', 'لا تكتبوا أي معطيات عن المنخرطين ولا أي كلمة مرور.'])}</p>
<p><a class="nj-btn" href="${link(lang, '/compte/assistance')}">${t(lang, ['Ouvrir une demande', 'فتح طلب'])}</a></p>
<p><a href="${link(lang, '/recuperation')}">${t(lang, ['Mot de passe oublié', 'نسيت كلمة المرور'])}</a></p>`
  : `<p>${t(lang, ['Pour toute question avant l’ouverture, contactez', 'لأي سؤال قبل الافتتاح، راسلوا'])}
<a href="mailto:contact@nassij.org"><bdi>contact@nassij.org</bdi></a>.</p>`}</div>`, { wide: true, site });

export function registrationForm(lang: Language, erreur: string | undefined) {
  const choices = (Object.keys(natures) as Nature[])
    .map((nature) => `<option value="${nature}">${t(lang, natures[nature])}</option>`).join('');
  return publicPage(lang, '/inscription', ['Inscription', 'التسجيل'], '<div class="panel">' + send(lang, '/inscription',
    field(lang, 'organisation', ['Nom de l’organisation', 'اسم الهيئة'], 'name="organisationName" minlength="2" maxlength="200"') +
    `<label for="denomination-fr">${t(lang, ['Dénomination officielle en français (si disponible)', 'التسمية الرسمية بالفرنسية (إن وجدت)'])}</label>
<input id="denomination-fr" name="officialNameFr" minlength="2" maxlength="200" dir="ltr">
<label for="denomination-ar">${t(lang, ['Dénomination officielle en arabe (si disponible)', 'التسمية الرسمية بالعربية (إن وجدت)'])}</label>
<input id="denomination-ar" name="officialNameAr" minlength="2" maxlength="200" dir="rtl">` +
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
