// The publisher's space. Every figure comes from the commercial register; no data of an installation reaches it.
import { badge, card, emptyState, pagination, stats, table } from '../../../packages/ui/src/kit.ts';
import type { activationList, journalList, organisationList, publisherFigures } from './insights.ts';
import type { publisherOverview } from './operator.ts';
import type { supportThreads } from './support.ts';
import { area, button, day, esc, field, fold, link, natures, offers, price, publicPage, send, spacePage, t, scopes } from './layout.ts';
import type { Language, Offer, Text } from './layout.ts';
import type { Nature } from '../../../packages/contracts/src/editions.ts';
import type { Notice } from './web.ts';

const pages = {
  overview: ['/editeur', ['Vue d’ensemble', 'نظرة عامة'], 'home'],
  orders: ['/editeur/commandes', ['Commandes', 'الطلبات'], 'money'],
  licences: ['/editeur/licences', ['Licences et domaines', 'الرخص والنطاقات'], 'shield'],
  organisations: ['/editeur/organisations', ['Organisations', 'الهيئات'], 'people'],
  versions: ['/editeur/distributions', ['Versions distribuées', 'الإصدارات الموزعة'], 'folder'],
  support: ['/editeur/assistance', ['Assistance', 'المساعدة'], 'message'],
  journal: ['/editeur/journal', ['Journal', 'السجل'], 'log'],
} as const;
export type EditorPage = keyof typeof pages;

function editorPage(lang: Language, operator: string, current: EditorPage, body: string, notice: Notice) {
  const [path, title] = pages[current];
  return spacePage(lang, {
    home: '/editeur', logout: '/editeur/deconnexion', organisation: t(lang, ['Éditeur NASSIJ', 'ناشر نسيج']), user: operator,
    navigation: [{ label: ['Espace éditeur', 'فضاء الناشر'],
      items: Object.values(pages).map(([href, label, icon]) => ({ href, label: label as Text, icon })) }],
  }, path, title as Text, body, notice);
}

export function editorLogin(lang: Language, notice: Notice) {
  return publicPage(lang, '/editeur/connexion', ['Espace éditeur', 'فضاء الناشر'], '<div class="panel">' + send(lang, '/editeur/connexion',
    field(lang, 'email', ['Courriel', 'البريد الإلكتروني'], 'name="email" type="email" autocomplete="username"') +
    field(lang, 'password', ['Mot de passe', 'كلمة المرور'], 'name="password" type="password" autocomplete="current-password"') +
    field(lang, 'code', ['Code à six chiffres', 'الرمز من ستة أرقام'],
      'name="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code"') +
    button(lang, ['Se connecter', 'دخول'])) + '</div>',
  { notice: notice.erreur === 'LOGIN_DENIED' ? { erreur: 'OPERATOR_DENIED' } : notice });
}

export type Figures = Awaited<ReturnType<typeof publisherFigures>>;

export function editorHome(lang: Language, operator: string, figures: Figures, notice: Notice) {
  const go = (path: string) => link(lang, path);
  const warnings: [number, Text][] = [
    [figures.signIns, ['connexions refusées sur 24 heures', 'محاولات دخول مرفوضة خلال 24 ساعة']],
    [figures.silent, ['installations actives dont le bail est expiré', 'تثبيتات نشطة انتهى عقدها']],
    [figures.forced, ['libérations exceptionnelles sur 30 jours', 'تحريرات استثنائية خلال 30 يوما']],
  ];
  const alerts = warnings.filter(([count]) => count > 0)
    .map(([count, label]) => `<li>${badge(String(count), 'warn')} ${t(lang, label)}</li>`).join('');
  const sales = figures.sales.length ? table(t(lang, ['Ventes encaissées sur douze mois', 'المبيعات المحصلة خلال اثني عشر شهرا']),
    [t(lang, ['Mois', 'الشهر']), t(lang, ['Commandes', 'الطلبات']), t(lang, ['Montant', 'المبلغ'])],
    figures.sales.map((row) => ['<bdi>' + esc(row.month) + '</bdi>', String(row.orders), price(lang, row.amount)]))
    : card(t(lang, ['Ventes encaissées sur douze mois', 'المبيعات المحصلة خلال اثني عشر شهرا']),
      emptyState(t(lang, ['Aucune vente encaissée.', 'لا توجد مبيعات محصلة.'])));
  return editorPage(lang, operator, 'overview', stats([
    { label: t(lang, ['Organisations clientes', 'الهيئات الزبونة']), value: figures.organisations, href: go('/editeur/organisations') },
    { label: t(lang, ['Licences actives', 'رخص سارية']), value: figures.active, href: go('/editeur/licences') },
    { label: t(lang, ['Licences expirées', 'رخص منتهية']), value: figures.expired, href: go('/editeur/licences') },
    { label: t(lang, ['Licences révoquées', 'رخص ملغاة']), value: figures.revoked, href: go('/editeur/licences') },
    { label: t(lang, ['Licences suspendues', 'رخص معلقة']), value: figures.suspended, href: go('/editeur/licences') },
    { label: t(lang, ['Activations', 'التفعيلات']), value: figures.activations, href: go('/editeur/licences') },
    { label: t(lang, ['Échéances sous 60 jours', 'تنتهي خلال 60 يوما']), value: figures.renewals, href: go('/editeur/licences'), tone: figures.renewals ? 'warn' : 'neutral' },
    { label: t(lang, ['Commandes à rapprocher', 'طلبات في انتظار المطابقة']), value: figures.pending, href: go('/editeur/commandes'), tone: figures.pending ? 'warn' : 'neutral' },
    { label: t(lang, ['Demandes à examiner', 'طلبات للدراسة']), value: figures.reviews, href: go('/editeur/commandes'), tone: figures.reviews ? 'warn' : 'neutral' },
    { label: t(lang, ['Demandes d’assistance', 'طلبات المساعدة']), value: figures.support, href: go('/editeur/assistance') },
  ]) + '<div class="nj-grid">' + card(t(lang, ['Alertes de sécurité', 'تنبيهات الأمن']),
    alerts ? '<ul>' + alerts + '</ul>' : emptyState(t(lang, ['Aucune alerte.', 'لا توجد تنبيهات.']))) + '</div>' + sales, notice);
}

const owner = (row: Record<string, unknown>) =>
  `<p><bdi>${esc(String(row.organisation_name))}</bdi> · <bdi>${esc(String(row.email))}</bdi></p>`;

// One act: its fields, then the password again.
const sensitive = (lang: Language, action: string, key: string, fields: string, password: Text, label: Text,
  question?: Text) => send(lang, action, fields + field(lang, 'password-' + key, password,
  'name="password" type="password" autocomplete="current-password"') +
  button(lang, label, question ? 'is-danger' : '', question));
const motive = (lang: Language, key: string, label: Text, name = 'reason', minimum = 3) =>
  field(lang, key, label, `name="${name}" minlength="${minimum}" maxlength="300"`);
const nothing = (lang: Language) => emptyState(t(lang, ['Rien à traiter.', 'لا شيء للمعالجة.']));
const grid = (lang: Language, cards: string[]) => cards.length ? '<div class="nj-grid">' + cards.join('') + '</div>' : nothing(lang);

type Overview = Awaited<ReturnType<typeof publisherOverview>>;

const reviewReason: Record<string, Text> = {
  'revoked-before': ['Licence suspendue ou révoquée pour cette organisation', 'رخصة معلقة أو ملغاة لهذه الهيئة'],
  duplicate: ['Organisation peut-être déjà titulaire d’une licence', 'قد تكون الهيئة حائزة على رخصة'],
  flagged: ['Organisation signalée par l’éditeur', 'هيئة أبلغ عنها الناشر'],
  'csa-name-v1': ['La dénomination évoque un CSA. Vérifiez la nature juridique sur pièces.',
    'توحي التسمية بنادٍ رياضي هاوٍ. تحققوا من الصفة القانونية بالوثائق.'],
  'identity-incomplete': ['La déclaration est incomplète. Vérifiez l’identité juridique sur pièces.',
    'التصريح ناقص. تحققوا من الهوية القانونية بالوثائق.'],
};

// A held free request: what was declared, why it is held, and the publisher's decision with its motive.
function reviewCard(lang: Language, order: Overview['orders'][number]) {
  const id = esc(String(order.id));
  const reasons = String(order.review_reasons).split(',').map((reason) => `<li>${t(lang, reviewReason[reason] ??
    ['Vérification par l’éditeur requise', 'يلزم تحقق الناشر'])}</li>`).join('');
  const declared = [order.registration_number, order.registration_authority,
    t(lang, scopes[String(order.registration_scope)] ?? ['—', '—']),
    t(lang, ['wilaya ', 'ولاية ']) + String(order.registration_wilaya)]
    .map((value) => '<bdi>' + esc(String(value)) + '</bdi>').join(' · ');
  const names = ([['fr', order.official_name_fr], ['ar', order.official_name_ar]] as const)
    .filter(([, value]) => typeof value === 'string' && value)
    .map(([language, value]) => `<bdi lang="${language}">${esc(String(value))}</bdi>`).join(' · ');
  const decide = (path: string, key: string, summary: Text, label: Text) => fold(lang, summary,
    sensitive(lang, `/editeur/commandes/${id}/${path}`, key + id,
      `<input type="hidden" name="registrationRevision" value="${Number(order.registration_revision)}">` +
      motive(lang, key + 'motive-' + id, ['Pièces examinées et motif', 'الوثائق المدروسة والسبب']),
      ['Votre mot de passe pour décider', 'كلمة المرور للقرار'], label));
  return `<article class="nj-card"><h2>${t(lang, ['Licence gratuite à examiner', 'رخصة مجانية للدراسة'])}</h2>` + owner(order) +
    `<p>${t(lang, natures[order.nature as Nature])}</p>` +
    (names ? `<p>${t(lang, ['Dénominations officielles déclarées', 'التسميات الرسمية المصرح بها'])} · ${names}</p>` : '') +
    `<p>${t(lang, ['Déclaré, non vérifié :', 'مصرح به وغير متحقق منه:'])} ${declared}</p>` +
    `<ul>${reasons}</ul>` + decide('accord', 'g-', ['Accorder', 'الموافقة'], ['Délivrer la licence', 'إصدار الرخصة']) +
    decide('refus', 'x-', ['Refuser', 'الرفض'], ['Refuser la demande', 'رفض الطلب']) + '</article>';
}

export function ordersView(lang: Language, operator: string, orders: Overview['orders'], notice: Notice, online = false) {
  return editorPage(lang, operator, 'orders', grid(lang, orders.map((order) => {
    if (order.state === 'pending-review') return reviewCard(lang, order);
    const id = esc(String(order.id));
    if (order.slickpay_state) {
      const invoice = order.slickpay_id ? '<bdi>' + esc(String(order.slickpay_id)) + '</bdi>' :
        t(lang, ['Référence fournisseur en attente', 'مرجع المزود قيد الانتظار']);
      return `<article class="nj-card"><h2>SlickPay · ${price(lang, Number(order.price_dzd))}</h2>` + owner(order) +
        `<p>${invoice}</p>` + (online ? sensitive(lang, `/editeur/commandes/${id}/rapprochement`, id, order.slickpay_id ? ''
          : field(lang, 'invoice-' + id, ['Référence de la facture retrouvée chez SlickPay', 'مرجع الفاتورة المسترجعة من سليك باي'],
            'name="invoice" maxlength="80" dir="ltr"'),
          ['Votre mot de passe', 'كلمة مروركم'], ['Vérifier le paiement chez SlickPay', 'التحقق من الدفع لدى سليك باي']) : '') +
        '</article>';
    }
    const manualIssue = order.offer !== 'essentiel' && !order.renews_title_id ? fold(lang,
      ['Délivrance manuelle', 'إصدار يدوي'],
      sensitive(lang, `/editeur/commandes/${id}/delivrance`, 'manual-' + id,
        motive(lang, 'manual-motive-' + id, ['Motif et référence de la décision', 'سبب القرار ومرجعه'], 'reason', 10),
        ['Votre mot de passe pour délivrer', 'كلمة المرور للإصدار'],
        ['Délivrer sur décision', 'الإصدار بناء على قرار'],
        ['Confirmer la délivrance de cette licence sans encaissement ?', 'هل تؤكدون إصدار هذه الرخصة دون تحصيل؟'])) : '';
    return `<article class="nj-card"><h2>${t(lang, offers[order.offer as Offer])} · ${price(lang, Number(order.price_dzd))}</h2>` +
      owner(order) + `<p>${day(order.created_at)}</p>` +
      (order.renews_title_id ? `<p>${t(lang, ['Renouvellement annuel', 'تجديد سنوي'])}</p>` : '') +
      sensitive(lang, `/editeur/commandes/${id}/paiement`, id,
      field(lang, 'reference-' + id, ['Référence du paiement reçu', 'مرجع الدفع المستلم'], 'name="reference" minlength="3" maxlength="120"'),
      ['Votre mot de passe', 'كلمة مروركم'], ['Confirmer le paiement', 'تأكيد الدفع']) + manualIssue + '</article>';
  })), notice);
}

function titleCard(lang: Language, title: Overview['titles'][number]) {
  const id = esc(String(title.id));
  const name = `${t(lang, title.edition === 'essentiel' ? offers.essentiel : title.term === 'annual' ? offers['pro-annual'] : offers['pro-perpetual'])}`;
  const expired = title.valid_until && Date.parse(String(title.valid_until).replace(' ', 'T') + 'Z') <= Date.now();
  const heading = `<h2>${name} ${title.revoked_at ? badge(t(lang, ['Licence révoquée', 'رخصة ملغاة']), 'danger')
    : title.suspended_at ? badge(t(lang, ['Licence suspendue', 'رخصة معلقة']), 'warn')
      : expired ? badge(t(lang, ['Expirée', 'منتهية']), 'warn') : badge(t(lang, ['Active', 'سارية']), 'ok')}</h2>`;
  const term = `<p>${title.valid_until
    ? t(lang, ['Échéance', 'تاريخ الانتهاء']) + ' · ' + day(title.valid_until)
    : t(lang, ['Usage permanent', 'استعمال دائم'])}</p>`;
  const delivery = title.manual_issue_reason
    ? `<p>${t(lang, ['Délivrance manuelle', 'إصدار يدوي'])} · <bdi>${esc(String(title.manual_issue_reason))}</bdi></p>`
    : title.payment_method ? `<p>${t(lang, ['Paiement confirmé', 'دفع مؤكد'])} · <bdi>${esc(String(title.payment_reference))}</bdi></p>`
      : title.edition === 'essentiel' ? `<p>${t(lang, ['Délivrance gratuite', 'إصدار مجاني'])}</p>` : '';
  // Every decision carries a motive and the password, and is journalled under the publisher's address.
  const decision = (path: string, key: string, summary: Text, label: Text, question?: Text) => fold(lang, summary,
    sensitive(lang, `/editeur/titres/${id}/${path}`, key + id, motive(lang, key + 'motive-' + id, ['Motif de la décision', 'سبب القرار']),
      ['Votre mot de passe pour décider', 'كلمة المرور للقرار'], label, question));
  const installation = title.domain ? `<p><bdi>${esc(String(title.domain))}</bdi> · <bdi>${esc(String(title.activation_state))}</bdi> · ` +
    `${t(lang, ['bail jusqu’au', 'العقد إلى'])} ${day(title.lease_until)}</p>` : '';
  if (title.revoked_at) {
    const allow = title.reissue_allowed_at ? `<p>${t(lang, ['Nouvelle délivrance autorisée.', 'الإصدار الجديد مرخص.'])}</p>`
      : decision('nouvelle-delivrance', 'a-', ['Autoriser une nouvelle délivrance', 'الترخيص بإصدار جديد'],
        ['Autoriser', 'ترخيص']);
    return `<article class="nj-card">${heading}${owner(title)}${term}${delivery}` + decision('reactivation', 'b-',
      ['Réactiver la licence', 'إعادة تفعيل الرخصة'], ['Réactiver', 'إعادة التفعيل']) + allow + '</article>';
  }
  const suspension = title.suspended_at
    ? decision('reprise', 'h-', ['Lever la suspension', 'رفع التعليق'], ['Rétablir', 'استئناف'])
    : decision('suspension', 's-', ['Suspendre', 'تعليق'], ['Suspendre la licence', 'تعليق الرخصة']);
  const release = title.activation_state === 'active' ? fold(lang, ['Libérer', 'تحرير'],
    sensitive(lang, `/editeur/titres/${id}/liberation`, 'r-' + id, motive(lang, 'release-' + id, ['Motif de la libération', 'سبب التحرير']),
      ['Votre mot de passe pour libérer', 'كلمة المرور للتحرير'], ['Libérer le domaine', 'تحرير النطاق'])) : '';
  const forced = title.domain && !title.release_confirmed_at ? fold(lang, ['Libération exceptionnelle', 'تحرير استثنائي'],
    `<p>${t(lang, ['Seulement si l’ancienne installation ne peut plus répondre. Elle n’arrête pas une copie restée hors ligne.',
      'فقط إذا تعذر على التثبيت القديم الرد. لا يوقف ذلك نسخة غير متصلة.'])}</p>` +
    sensitive(lang, `/editeur/titres/${id}/liberation-forcee`, 'f-' + id,
      motive(lang, 'force-' + id, ['Motif (10 caractères au moins)', 'السبب (10 أحرف على الأقل)'], 'reason', 10) +
      motive(lang, 'evidence-' + id, ['Preuve détenue', 'الإثبات المتوفر'], 'evidence'),
      ['Votre mot de passe pour forcer', 'كلمة المرور للتحرير الاستثنائي'], ['Forcer la libération', 'فرض التحرير'],
      ['Forcer la libération de ce domaine ?', 'فرض تحرير هذا النطاق؟'])) : '';
  const revoke = fold(lang, ['Révoquer', 'إلغاء'], sensitive(lang, `/editeur/titres/${id}/revocation`, 'v-' + id,
    motive(lang, 'revoke-' + id, ['Motif de la révocation', 'سبب الإلغاء']),
    ['Votre mot de passe pour révoquer', 'كلمة المرور للإلغاء'], ['Révoquer la licence', 'إلغاء الرخصة'],
    ['Révoquer définitivement cette licence ?', 'إلغاء هذه الرخصة نهائيا؟']));
  const key = title.suspended_at ? '' : fold(lang, ['Clé de licence', 'مفتاح الرخصة'],
    sensitive(lang, `/editeur/titres/${id}/cle`, 'key-' + id, '',
      ['Votre mot de passe pour afficher', 'كلمة المرور للعرض'], ['Afficher la clé', 'إظهار المفتاح']));
  return `<article class="nj-card">${heading}${owner(title)}${term}${delivery}${installation}${key}${release}${forced}${suspension}${revoke}</article>`;
}

export function licencesView(lang: Language, operator: string, titles: Overview['titles'],
  activations: Awaited<ReturnType<typeof activationList>>, notice: Notice) {
  const domains = activations.length ? table(t(lang, ['Activations, domaines et libérations', 'التفعيلات والنطاقات والتحرير']),
    [t(lang, ['Domaine', 'النطاق']), t(lang, ['Organisation', 'الهيئة']), t(lang, ['État', 'الحالة']), t(lang, ['Bail jusqu’au', 'العقد إلى']), t(lang, ['Libéré le', 'تاريخ التحرير'])],
    activations.map((row) => ['<bdi>' + esc(String(row.domain)) + '</bdi>', '<bdi>' + esc(String(row.organisation_name)) + '</bdi>',
      row.state === 'active' ? badge(t(lang, ['Active', 'نشط']), 'ok') : badge(t(lang, ['Libérée', 'محرر'])),
      day(row.lease_until ?? '—'), row.released_at ? day(row.released_at) : '—'])) : '';
  return editorPage(lang, operator, 'licences', grid(lang, titles.map((title) => titleCard(lang, title))) + domains, notice);
}

export function organisationsView(lang: Language, operator: string, list: Awaited<ReturnType<typeof organisationList>>,
  page: number, notice: Notice) {
  const names = (row: typeof list.rows[number]) => {
    const id = esc(String(row.id));
    return fold(lang, ['Actualiser les dénominations', 'تحديث التسميات'],
      sensitive(lang, `/editeur/organisations/${id}/denominations`, 'names-' + id,
        `<input type="hidden" name="registrationRevision" value="${Number(row.registration_revision)}">
<label for="name-fr-${id}">${t(lang, ['Dénomination officielle en français', 'التسمية الرسمية بالفرنسية'])}</label>
<input id="name-fr-${id}" name="officialNameFr" dir="ltr" minlength="2" maxlength="200" value="${esc(String(row.official_name_fr ?? ''))}">
<label for="name-ar-${id}">${t(lang, ['Dénomination officielle en arabe', 'التسمية الرسمية بالعربية'])}</label>
<input id="name-ar-${id}" name="officialNameAr" dir="rtl" minlength="2" maxlength="200" value="${esc(String(row.official_name_ar ?? ''))}">` +
        motive(lang, 'name-motif-' + id, ['Justificatif examiné et motif', 'الوثيقة المدروسة والسبب'], 'reason', 10),
      ['Votre mot de passe pour actualiser', 'كلمة المرور للتحديث'], ['Enregistrer les dénominations', 'تسجيل التسميات']));
  };
  const status = (organisation: typeof list.rows[number]) => {
    const id = esc(String(organisation.id));
    if (organisation.confirmed_nature) {
      return badge(t(lang, natures[organisation.confirmed_nature as Nature]), 'warn') +
        fold(lang, ['Rectifier le constat', 'تصحيح الإثبات'],
          sensitive(lang, `/editeur/organisations/${id}/rectification-csa`, 'csa-correction-' + id,
            motive(lang, 'csa-correction-motif-' + id, ['Justificatif de rectification et motif', 'وثيقة التصحيح والسبب'], 'reason', 10),
            ['Votre mot de passe pour rectifier', 'كلمة المرور للتصحيح'], ['Rectifier le constat', 'تصحيح الإثبات'],
            ['Enregistrer la rectification ?', 'تسجيل التصحيح؟']));
    }
    if (!organisation.registration_number || !organisation.registration_authority) return '—';
    return fold(lang, ['Confirmer le statut CSA', 'تأكيد صفة النادي الرياضي الهاوي'],
      `<p><bdi>${esc(String(organisation.registration_authority))}</bdi> · <bdi>${esc(String(organisation.registration_number))}</bdi></p>` +
      sensitive(lang, `/editeur/organisations/${id}/confirmation-csa`, 'csa-' + id,
        `<label for="classification-${id}">${t(lang, ['Statut constaté', 'الصفة المثبتة'])}</label>
<select id="classification-${id}" name="nature" required><option value=""></option>
<option value="csa-unisport">${t(lang, natures['csa-unisport'])}</option>
<option value="csa-omnisports">${t(lang, natures['csa-omnisports'])}</option></select>` +
        motive(lang, 'csa-motif-' + id, ['Justificatif examiné et motif', 'الوثيقة المدروسة والسبب'], 'reason', 10),
      ['Votre mot de passe pour confirmer', 'كلمة المرور للتأكيد'], ['Confirmer le statut CSA', 'تأكيد الصفة'],
      ['Bloquer les nouvelles opérations Gratuit pour ce CSA ?', 'إيقاف العمليات المجانية الجديدة لهذا النادي؟']));
  };
  return editorPage(lang, operator, 'organisations', (list.rows.length ? table(t(lang, ['Organisations clientes', 'الهيئات الزبونة']),
    [t(lang, ['Organisation', 'الهيئة']), t(lang, ['Statut déclaré', 'الصفة المصرح بها']), t(lang, ['Courriel', 'البريد']),
      t(lang, ['Inscrite le', 'تاريخ التسجيل']), t(lang, ['Licences', 'الرخص']), t(lang, ['Vérification', 'التحقق'])],
    list.rows.map((row) => ['<bdi>' + esc(String(row.organisation_name)) + '</bdi>', t(lang, natures[row.nature as Nature]),
      '<bdi>' + esc(String(row.email)) + '</bdi>', day(row.created_at), String(row.licences), status(row) + names(row)])) : nothing(lang)) +
    pagination(lang, page, list.more, (target) => '/editeur/organisations?page=' + target + (lang === 'ar' ? '&lang=ar' : '')), notice);
}

const actions: Record<string, Text> = {
  'customer.registered': ['Inscription d’une organisation', 'تسجيل هيئة'],
  'order.created': ['Commande créée', 'إنشاء طلب'],
  'order.payment-confirmed': ['Paiement rapproché', 'مطابقة الدفع'],
  'order.review-requested': ['Demande mise à l’examen', 'إحالة طلب للدراسة'],
  'order.review-approved': ['Demande accordée après examen', 'قبول الطلب بعد الدراسة'],
  'order.review-refused': ['Demande refusée après examen', 'رفض الطلب بعد الدراسة'],
  'customer.review-flagged': ['Organisation signalée', 'الإبلاغ عن هيئة'],
  'customer.review-unflagged': ['Signalement levé', 'رفع الإبلاغ'],
  'customer.csa-confirmed': ['Statut CSA confirmé', 'تأكيد صفة النادي الرياضي الهاوي'],
  'customer.csa-corrected': ['Constat CSA rectifié', 'تصحيح إثبات صفة النادي الرياضي الهاوي'],
  'customer.official-names-corrected': ['Dénominations officielles actualisées', 'تحديث التسميات الرسمية'],
  'title.suspended': ['Licence suspendue', 'تعليق رخصة'],
  'title.resumed': ['Suspension levée', 'رفع التعليق'],
  'title.reinstated': ['Licence réactivée', 'إعادة تفعيل رخصة'],
  'title.reissue-allowed': ['Nouvelle délivrance autorisée', 'الترخيص بإصدار جديد'],
  'title.issued': ['Licence délivrée', 'تسليم رخصة'],
  'title.renewed': ['Licence renouvelée', 'تجديد رخصة'],
  'title.revoked': ['Licence révoquée', 'إلغاء رخصة'],
  'title.key-issued': ['Clé de licence générée', 'إنشاء مفتاح الرخصة'],
  'title.key-recovered': ['Clé de licence consultée', 'عرض مفتاح الرخصة'],
  'title.key-replaced': ['Clé de licence remplacée', 'استبدال مفتاح الرخصة'],
  'order.manual-issue': ['Délivrance manuelle autorisée', 'الترخيص بالإصدار اليدوي'],
  'order.slickpay-requested': ['Facture SlickPay demandée', 'طُلبت فاتورة سليك باي'],
  'order.slickpay-review': ['Paiement SlickPay à vérifier', 'دفع سليك باي يحتاج إلى تحقق'],
  'order.slickpay-confirmed': ['Paiement SlickPay rapproché', 'تمت مطابقة دفع سليك باي'],
  'activation.requested': ['Activation demandée', 'طلب تفعيل'],
  'activation.confirmed': ['Activation confirmée', 'تأكيد التفعيل'],
  'activation.released': ['Domaine libéré', 'تحرير نطاق'],
  'activation.forced-release': ['Libération exceptionnelle', 'تحرير استثنائي'],
  'activation.deactivation-proved': ['Désactivation prouvée', 'إثبات التعطيل'],
  'lease.issued': ['Bail émis', 'إصدار عقد تشغيل'],
  'distribution.published': ['Version publiée', 'نشر إصدار'],
  'distribution.withdrawn': ['Version retirée', 'سحب إصدار'],
  'distribution.archived': ['Version archivée', 'أرشفة إصدار'],
};

export function journalView(lang: Language, operator: string, list: Awaited<ReturnType<typeof journalList>>,
  page: number, notice: Notice) {
  return editorPage(lang, operator, 'journal', (list.rows.length ? table(t(lang, ['Journal du registre', 'سجل العمليات']),
    [t(lang, ['Date (UTC)', 'التاريخ (UTC)']), t(lang, ['Acteur', 'الفاعل']), t(lang, ['Acte', 'العملية'])],
    list.rows.map((row) => ['<bdi>' + esc(String(row.occurred_at).slice(0, 19)) + '</bdi>', '<bdi>' + esc(String(row.actor)) + '</bdi>',
      actions[String(row.action)] ? t(lang, actions[String(row.action)]!) : '<bdi>' + esc(String(row.action)) + '</bdi>'])) : nothing(lang)) +
    pagination(lang, page, list.more, (target) => '/editeur/journal?page=' + target + (lang === 'ar' ? '&lang=ar' : '')), notice);
}

export function supportView(lang: Language, operator: string, threads: Awaited<ReturnType<typeof supportThreads>>, notice: Notice) {
  return editorPage(lang, operator, 'support', grid(lang, threads.map((thread) => {
    const id = esc(thread.id);
    return `<article class="nj-card"><h2><bdi>${esc(thread.subject)}</bdi></h2>` + thread.messages.map((line) =>
      `<p>${day(line.created_at)} · <bdi>${esc(line.author)}</bdi> : <bdi>${esc(line.body)}</bdi></p>`).join('') +
      send(lang, '/editeur/assistance/' + id, area(lang, 'answer-' + thread.id, ['Réponse', 'الرد']) +
        button(lang, ['Répondre', 'رد'])) +
      send(lang, `/editeur/assistance/${id}/cloture`, button(lang, ['Clore la demande', 'إغلاق الطلب'], 'is-secondary')) + '</article>';
  })), notice);
}

const withdrawalFields = (lang: Language, id: string) =>
  `<label class="check"><input type="checkbox" name="security" value="yes"> ${t(lang, ['Retrait de sécurité', 'سحب لأسباب أمنية'])}</label>` +
  `<label for="replaced-${esc(id)}">${t(lang, ['Version de remplacement (facultatif)', 'الإصدار البديل (اختياري)'])}</label>` +
  `<input id="replaced-${esc(id)}" name="replacedBy" maxlength="40" dir="ltr">`;

export function versionsView(lang: Language, operator: string, distributions: Overview['distributions'], notice: Notice) {
  return editorPage(lang, operator, 'versions', grid(lang, distributions.map((item) => {
    const id = String(item.id);
    return `<article class="nj-card"><h2><bdi>${esc(String(item.version))}</bdi></h2><p>SHA-256 : <bdi>${esc(String(item.sha256))}</bdi></p>` +
      fold(lang, ['Retirer', 'سحب'], sensitive(lang, `/editeur/distributions/${esc(id)}/retrait`, 'd-' + id,
        motive(lang, 'withdraw-' + id, ['Motif du retrait', 'سبب السحب']) + withdrawalFields(lang, id),
        ['Votre mot de passe pour retirer', 'كلمة المرور للسحب'], ['Retirer le paquet', 'سحب الحزمة'],
        ['Retirer cette version de la distribution ?', 'سحب هذا الإصدار من التوزيع؟'])) + '</article>';
  })), notice);
}
