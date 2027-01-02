// The customer space of the portal, French and Arabic. Same rules as the API: these pages only present them.
import { badge, card, emptyState, stats, table } from '../../../packages/ui/src/kit.ts';
import { editionServes } from '../../../packages/contracts/src/editions.ts';
import { catalogue } from './register.ts';
import type { customerAccount, customerHistory, Sale } from './register.ts';
import type { Distribution } from './distribution.ts';
import type { supportThreads } from './support.ts';
import type { customerTransfers } from './insights.ts';
import {
  area, button, day, esc, field, fold, link, natures, offers, price, publicPage, send, spacePage, t,
  declarationFields, officialNameFields } from './layout.ts';
import type { Language, Offer, Text } from './layout.ts';
import { newPassword } from './site-view.ts';
import type { Notice } from './web.ts';

type History = Awaited<ReturnType<typeof customerHistory>>;
type Owner = Awaited<ReturnType<typeof customerAccount>>;
type Threads = Awaited<ReturnType<typeof supportThreads>>;

const pages = {
  overview: ['/compte', ['Vue d’ensemble', 'نظرة عامة'], 'home'],
  licences: ['/compte/licences', ['Mes licences', 'رخصي'], 'shield'],
  orders: ['/compte/commandes', ['Mes commandes', 'طلباتي'], 'money'],
  downloads: ['/compte/telechargements', ['Téléchargements', 'التنزيلات'], 'folder'],
  support: ['/compte/assistance', ['Assistance', 'المساعدة'], 'message'],
  security: ['/compte/securite', ['Sécurité du compte', 'أمان الحساب'], 'settings'],
} as const;
export type ClientPage = keyof typeof pages;

// Before the second factor is enrolled, only the account's security is offered.
function clientPage(lang: Language, owner: Owner, current: ClientPage, title: Text, body: string,
  notice: Notice = {}, enrolled = true) {
  const items = (enrolled ? Object.values(pages) : [pages.overview])
    .map(([href, label, icon]) => ({ href, label: label as Text, icon }));
  return spacePage(lang, {
    home: '/compte', logout: '/deconnexion', organisation: owner.organisationName, user: owner.email,
    navigation: [{ label: ['Espace client', 'فضاء الزبون'], items }],
  }, pages[current][0], title, body, notice);
}

const end = (value: unknown) => Date.parse(String(value).replace(' ', 'T') + 'Z');
const offerOf = (title: History['titles'][number]): Offer =>
  title.edition === 'essentiel' ? 'essentiel' : title.term === 'annual' ? 'pro-annual' : 'pro-perpetual';
// One row per title: the last activation is the one that counts.
const latest = (history: History) => [...new Map(history.titles.map((row) => [String(row.id), row])).values()];
const usable = (row: History['titles'][number]) => !row.revoked_at && !row.suspended_at && (!row.valid_until || end(row.valid_until) > Date.now());
const state = (lang: Language, row: History['titles'][number]) => row.revoked_at
  ? badge(t(lang, ['Révoquée', 'ملغاة']), 'danger') : row.suspended_at ? badge(t(lang, ['Suspendue', 'معلقة']), 'warn') : usable(row) ? badge(t(lang, ['Active', 'سارية']), 'ok')
    : badge(t(lang, ['Expirée', 'منتهية']), 'warn');

export function overviewPage(lang: Language, owner: Owner, history: History, threads: Threads, notice: Notice) {
  const titles = latest(history);
  const active = titles.filter(usable);
  const soon = active.filter((row) => row.valid_until && end(row.valid_until) - Date.now() <= 60 * 86_400_000);
  const pending = history.orders.filter((order) => order.state === 'pending-payment').length;
  const list = active.map((row) => `<li><strong>${t(lang, offers[offerOf(row)])}</strong> ${state(lang, row)}<br>` +
    (row.valid_until ? t(lang, ['Jusqu’au ', 'إلى ']) + day(row.valid_until) : t(lang, ['Usage permanent', 'استعمال دائم'])) +
    (row.domain ? ' · <bdi>' + esc(row.domain) + '</bdi>' : '') + '</li>').join('');
  return clientPage(lang, owner, 'overview', ['Mon compte', 'حسابي'],
    `<p><bdi>${esc(owner.organisationName)}</bdi> · ${t(lang, natures[owner.nature])}</p>` + stats([
      { label: t(lang, ['Licences actives', 'رخص سارية']), value: active.length, href: link(lang, '/compte/licences') },
      { label: t(lang, ['Échéances sous 60 jours', 'تنتهي خلال 60 يوما']), value: soon.length, href: link(lang, '/compte/licences'), tone: soon.length ? 'warn' : 'neutral' },
      { label: t(lang, ['Commandes en attente', 'طلبات في الانتظار']), value: pending, href: link(lang, '/compte/commandes') },
      { label: t(lang, ['Demandes d’assistance ouvertes', 'طلبات مساعدة مفتوحة']), value: threads.filter((item) => item.state === 'open').length, href: link(lang, '/compte/assistance') },
    ]) + card(t(lang, ['Licences en cours', 'الرخص الجارية']), list ? '<ul>' + list + '</ul>'
      : emptyState(t(lang, ['Aucune licence pour le moment.', 'لا توجد رخصة بعد.']),
        `<a class="nj-btn" href="${link(lang, '/compte/commandes')}">${t(lang, ['Commander une licence', 'طلب رخصة'])}</a>`)), notice);
}

const codeField = (lang: Language, id: string) => field(lang, id, ['Code à usage unique ou de secours', 'رمز لمرة واحدة أو رمز طوارئ'],
  'name="code" autocomplete="one-time-code" maxlength="40" dir="ltr"');

// The licence (commercial right) and the lease of the installation (technical proof) are shown apart.
function declarationToComplete(lang: Language, owner: Owner, id: string) {
  return (owner.declared ? '' : declarationFields(lang, id)) +
    officialNameFields(lang, id + '-designation', Boolean(owner.hasNameFr), Boolean(owner.hasNameAr));
}

function titleCard(lang: Language, owner: Owner, row: History['titles'][number], sale: Sale) {
  const id = String(row.id);
  const lines = [row.revoked_at ? t(lang, ['Licence révoquée', 'رخصة ملغاة'])
    : row.valid_until ? t(lang, ['Licence jusqu’au ', 'الرخصة صالحة إلى ']) + day(row.valid_until)
      : t(lang, ['Licence à usage permanent', 'رخصة استعمال دائم'])];
  const active = row.activation_state === 'active';
  const waiting = row.activation_state === 'released' && !row.release_confirmed_at && row.lease_until &&
    end(row.lease_until) > Date.now();
  if (row.suspended_at) lines.push(t(lang, ['Suspendue depuis le ', 'معلقة منذ ']) + day(row.suspended_at));
  if (row.domain) lines.push(t(lang, ['Domaine : ', 'النطاق: ']) + '<bdi>' + esc(row.domain) + '</bdi>');
  if (active) lines.push(t(lang, ['Bail technique de l’installation jusqu’au ', 'عقد التشغيل التقني للتثبيت إلى ']) + day(row.lease_until));
  if (waiting) lines.push(t(lang, ['En attente de la désactivation vérifiée de l’ancienne installation, ou de la fin de son bail le ',
    'في انتظار تعطيل مؤكد للتثبيت القديم أو انتهاء عقده في ']) + day(row.lease_until));
  const password = (suffix: string, label: Text) => field(lang, suffix + '-' + id, label,
    'name="password" type="password" autocomplete="current-password"') + codeField(lang, suffix + '-code-' + id);
  const ending = row.term === 'annual' && row.valid_until && end(row.valid_until) - Date.now() <= 60 * 86_400_000;
  const reveal = row.has_key ? ['Afficher la clé', 'إظهار المفتاح'] as const : ['Générer une clé', 'إنشاء مفتاح'] as const;
  const replacement = row.has_key ? fold(lang, ['Remplacer une clé perdue', 'استبدال مفتاح مفقود'],
    send(lang, `/compte/titres/${id}/cle`,
      '<input type="hidden" name="replace" value="yes">' +
      password('replace', ['Mot de passe pour remplacer', 'كلمة المرور للاستبدال']) +
      button(lang, ['Remplacer la clé', 'استبدال المفتاح'], 'is-danger',
        ['Le remplacement invalide la clé précédente pour les nouvelles activations. Continuer ?',
          'يُبطل الاستبدال المفتاح السابق للتفعيلات الجديدة. هل تتابعون؟']))) : '';
  const access = row.has_key && !row.recoverable_key
    ? `<p>${t(lang, ['La clé historique peut encore servir à l’activation si vous l’avez conservée.',
      'يمكنكم مواصلة التفعيل بالمفتاح السابق إذا احتفظتم به.'])}</p>`
    : fold(lang, ['Clé de licence', 'مفتاح الرخصة'], send(lang, `/compte/titres/${id}/cle`,
      password('key', ['Mot de passe du compte', 'كلمة مرور الحساب']) + button(lang, [reveal[0], reveal[1]])));
  // Suspended: no key and no renewal, but the domain can still be released.
  const actions = row.revoked_at ? '' : (row.suspended_at ? '' :
    access + replacement +
    (ending ? send(lang, `/compte/titres/${id}/renouvellement`,
      (row.edition === 'essentiel' ? declarationToComplete(lang, owner, 'renew-' + id) : '') +
      `<label class="check"><input type="checkbox" name="acceptedTerms" value="${esc(sale.termsVersion)}" required> ` +
      `${t(lang, ['J’accepte les conditions de recette', 'أقبل شروط التجربة'])}</label>` +
      button(lang, row.edition === 'essentiel' ? ['Renouveler gratuitement', 'تجديد مجاني']
        : ['Demander le renouvellement', 'طلب التجديد'])) : '')) +
    (active ? fold(lang, ['Libérer ce domaine', 'تحرير هذا النطاق'],
      `<p>${t(lang, ['Sauvegardez vos données avant de libérer ce domaine. Pour activer un autre domaine avec la même clé, attendez que la désactivation soit vérifiée ou que le bail affiché expire. Les données de l’ancienne installation restent consultables et exportables.',
        'أنشئوا نسخة احتياطية قبل تحرير هذا النطاق. لتفعيل نطاق آخر بالمفتاح نفسه، انتظروا التحقق من التعطيل أو انتهاء عقد التشغيل المعروض. تبقى بيانات التثبيت السابق قابلة للاطلاع والتصدير.'])}</p>` +
      send(lang, `/compte/titres/${id}/liberation`,
        field(lang, 'reason-' + id, ['Motif', 'السبب'], 'name="reason" minlength="3" maxlength="300"') +
        `<label class="check"><input type="checkbox" name="confirm" value="yes" required> ` +
        `${t(lang, ['Je comprends les conséquences', 'أدرك العواقب'])}</label>` +
        password('release', ['Mot de passe pour libérer', 'كلمة المرور للتحرير']) +
        button(lang, ['Libérer', 'تحرير'], 'is-danger'))) : '');
  return `<article class="nj-card"><h2>${t(lang, offers[offerOf(row)])} ${state(lang, row)}</h2>` +
    lines.map((line) => '<p>' + line + '</p>').join('') + actions + '</article>';
}

export function licencesPage(lang: Language, owner: Owner, history: History, sale: Sale,
  transfers: Awaited<ReturnType<typeof customerTransfers>>, notice: Notice) {
  const cards = latest(history).map((row) => titleCard(lang, owner, row, sale)).join('');
  const released = transfers.length ? table(t(lang, ['Libérations et transferts', 'التحرير والتحويل']),
    [t(lang, ['Domaine', 'النطاق']), t(lang, ['Libéré le', 'تاريخ التحرير']), t(lang, ['Motif', 'السبب']), t(lang, ['Désactivation', 'التعطيل'])],
    transfers.map((item) => ['<bdi>' + esc(String(item.domain)) + '</bdi>', day(item.released_at),
      '<bdi>' + esc(String(item.release_reason ?? '')) + '</bdi>',
      t(lang, item.release_confirmed_at ? ['Vérifiée', 'مؤكد'] : ['Non vérifiée', 'غير مؤكد'])])) : '';
  return clientPage(lang, owner, 'licences', ['Mes licences', 'رخصي'], (cards ? '<div class="nj-grid">' + cards + '</div>'
    : emptyState(t(lang, ['Aucune licence pour le moment.', 'لا توجد رخصة بعد.']),
      `<a class="nj-btn" href="${link(lang, '/compte/commandes')}">${t(lang, ['Commander une licence', 'طلب رخصة'])}</a>`)) + released, notice);
}

function orderForm(lang: Language, owner: Owner, sale: Sale) {
  const choices = (Object.keys(catalogue.offers) as Offer[])
    .filter((code) => (catalogue.offers[code].onSale || sale.offerUnqualified) && editionServes(catalogue.offers[code].edition, owner.nature))
    .map((code) => `<label class="check"><input type="radio" name="offer" value="${code}" required> ${t(lang, offers[code])}, ` +
      `${price(lang, catalogue.offers[code].priceDzd)}</label>`).join('');
  return `<section class="nj-card"><h2>${t(lang, ['Nouvelle commande', 'طلب جديد'])}</h2>` + send(lang, '/compte/commandes', choices +
    (editionServes('essentiel', owner.nature) ? declarationToComplete(lang, owner, 'order') : '') +
    `<label class="check"><input type="checkbox" name="acceptedTerms" value="${esc(sale.termsVersion)}" required> ` +
    `${t(lang, ['J’accepte les conditions de recette', 'أقبل شروط التجربة'])} (<bdi>${esc(sale.termsVersion)}</bdi>)</label>` +
    button(lang, ['Commander', 'اطلب'])) +
    `<p>${sale.offerUnqualified
      ? t(lang, ['Recette : le paiement de test s’ouvre après la commande et ne débite rien.', 'بيئة الاختبار: يفتح الدفع التجريبي بعد الطلب ولا يخصم أي مبلغ.'])
      : t(lang, ['Le paiement d’une offre Pro est rapproché par l’éditeur : aucun paiement en ligne.',
        'يطابق الناشر دفع العرض المحترف يدويا، ولا يوجد دفع عبر الإنترنت.'])}</p></section>`;
}

const orderState = (lang: Language, value: string) => value === 'fulfilled' ? badge(t(lang, ['Délivrée', 'سُلّمت']), 'ok')
  : value === 'pending-review' ? badge(t(lang, ['En cours d’examen', 'قيد الدراسة']), 'warn')
  : value === 'cancelled' ? badge(t(lang, ['Annulée', 'ملغاة'])) : badge(t(lang, ['En attente de paiement', 'في انتظار الدفع']), 'warn');

export function ordersPage(lang: Language, owner: Owner, history: History, sale: Sale, notice: Notice) {
  const rows = history.orders.map((order) => [day(order.created_at), t(lang, offers[order.offer as Offer]),
    price(lang, Number(order.price_dzd)), orderState(lang, String(order.state)),
    `<a href="${link(lang, '/compte/commandes/' + String(order.id))}">${t(lang, ['Récapitulatif', 'الملخص'])}</a>`]);
  return clientPage(lang, owner, 'orders', ['Mes commandes', 'طلباتي'], orderForm(lang, owner, sale) +
    (rows.length ? table(t(lang, ['Historique des commandes', 'سجل الطلبات']),
      [t(lang, ['Date', 'التاريخ']), t(lang, ['Offre', 'العرض']), t(lang, ['Montant', 'المبلغ']), t(lang, ['État', 'الحالة']), t(lang, ['Justificatif', 'الإثبات'])], rows)
      : emptyState(t(lang, ['Aucune commande pour le moment.', 'لا يوجد طلب بعد.']))), notice);
}

// What the register knows about one order. Not an invoice: no fiscal rule has been qualified.
export function orderPage(lang: Language, owner: Owner, order: History['orders'][number], online: boolean, notice: Notice) {
  const lines: [Text, string][] = [
    [['Organisation', 'الهيئة'], '<bdi>' + esc(owner.organisationName) + '</bdi>'],
    [['Numéro de commande', 'رقم الطلب'], '<bdi>' + esc(String(order.id)) + '</bdi>'],
    [['Offre', 'العرض'], t(lang, offers[order.offer as Offer])],
    [['Montant', 'المبلغ'], price(lang, Number(order.price_dzd))],
    [['Commandée le', 'تاريخ الطلب'], day(order.created_at)],
    [['État', 'الحالة'], orderState(lang, String(order.state))],
    ...order.fulfilled_at ? [[['Délivrée le', 'تاريخ التسليم'], day(order.fulfilled_at)] as [Text, string]] : [],
  ];
  const missing = order.state === 'pending-review' && order.identity_incomplete
    ? `<p class="notice">${t(lang, ['Certaines informations officielles manquent. L’éditeur peut examiner les justificatifs pour poursuivre la demande.',
      'بعض البيانات الرسمية ناقصة. يمكن للناشر دراسة الوثائق لمواصلة الطلب.'])}</p>` : '';
  const manualIssue = order.manual_issue
    ? `<p>${t(lang, ['Licence délivrée sur décision de l’éditeur. Aucun encaissement enregistré.',
      'صدرت الرخصة بقرار الناشر. لم يسجل أي تحصيل.'])}</p>` : '';
  const path = '/compte/commandes/' + String(order.id);
  const checkout = online && order.state === 'pending-payment' && Number(order.price_dzd) > 0
    ? `<h2>${t(lang, ['Paiement SlickPay en recette', 'دفع عبر سليك باي في بيئة الاختبار'])}</h2>` +
      (!order.slickpay_state
        ? send(lang, path + '/paiement', button(lang, ['Préparer le paiement de test', 'تحضير الدفع التجريبي']))
        : order.slickpay_state === 'ready' && order.checkout_url
        ? `<p><a class="button" href="${esc(String(order.checkout_url))}" rel="noopener noreferrer">${t(lang, ['Ouvrir le paiement de test', 'فتح الدفع التجريبي'])}</a></p>`
        : `<p>${t(lang, ['Paiement à vérifier. Contactez l’assistance si la confirmation tarde.',
          'يتطلب الدفع التحقق. اتصلوا بالمساعدة إذا تأخر التأكيد.'])}</p>`) +
      (order.slickpay_identified
        ? send(lang, path + '/rapprochement', button(lang, ['Vérifier le paiement', 'التحقق من الدفع'], 'is-secondary')) : '')
    : '';
  const eligibility = order.state === 'pending-review' && order.eligibility_review
    ? `<p class="notice">${t(lang, ['L’éditeur doit vérifier le statut juridique de votre organisation avant de délivrer la licence gratuite. Les associations peuvent contacter l’assistance au sujet des justificatifs. Un club sportif amateur relève de Pro.',
      'يتحقق الناشر من الصفة القانونية لهيئتكم قبل إصدار الرخصة المجانية. يمكن للجمعيات الاتصال بالمساعدة بخصوص الوثائق. تحتاج النوادي الرياضية الهاوية إلى النسخة المحترفة.'])}</p>
<p><a href="${link(lang, '/compte/assistance')}">${t(lang, ['Contacter l’assistance', 'الاتصال بالمساعدة'])}</a></p>` : '';
  return clientPage(lang, owner, 'orders', ['Récapitulatif de commande', 'ملخص الطلب'],
    '<div class="panel"><dl class="nj-facts">' + lines.map(([label, value]) => `<dt>${t(lang, label)}</dt><dd>${value}</dd>`).join('') +
    `</dl>${missing}${eligibility}${manualIssue}${checkout}<p>${t(lang, ['Ce récapitulatif ne vaut pas facture.', 'هذا الملخص لا يعد فاتورة.'])}</p></div>`, notice);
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
      : ['retirée de la distribution', 'سُحب من التوزيع'])} · <bdi>${esc(item.reason ?? '')}</bdi></li>`;
  }
  const status = (item.maintained ? '' : ` · ${t(lang, ['non maintenue', 'لم يعد مدعومًا'])}`) +
    (item.current ? '' : ` · ${t(lang, ['obtenue avant l’échéance', 'تم الحصول عليه قبل انتهاء الرخصة'])}`);
  if (item.update_manifest) {
    const base = '/compte/distributions/' + esc(item.id);
    return `<li>${version}
      · <a href="${base}/cpanel">${t(lang, ['Télécharger pour cPanel', 'التنزيل لـ cPanel'])}</a>
      · <a href="${base}">${t(lang, ['Télécharger pour VPS', 'التنزيل لـ VPS'])}</a>
      · <a href="${base}/mise-a-jour">${t(lang, ['Manifeste signé', 'البيان الموقع'])}</a>
      <p>${t(lang, basisText[item.basis])}${status}</p>
      <p dir="auto">${esc((lang === 'ar' ? item.update_notes_ar : item.update_notes_fr) ?? '')}</p></li>`;
  }
  return `<li><a href="/compte/distributions/${esc(item.id)}">${t(lang, ['Télécharger la version', 'تنزيل الإصدار'])} ${version}</a>
 · <a href="/compte/distributions/${esc(item.id)}/manifeste">${t(lang, ['Manifeste signé', 'البيان الموقع'])} ${version}</a>
 <p>${t(lang, basisText[item.basis])}${status} · SHA-256 : <bdi>${esc(item.sha256)}</bdi></p></li>`;
}

export const downloadsPage = (lang: Language, owner: Owner, distributions: Distribution[]) =>
  clientPage(lang, owner, 'downloads', ['Téléchargements', 'التنزيلات'], distributions.length
    ? card(t(lang, ['Versions accessibles', 'الإصدارات المتاحة']), '<ul>' + distributions.map((item) => download(lang, item)).join('') + '</ul>')
    : emptyState(t(lang, ['Aucune version à télécharger pour le moment.', 'لا يوجد إصدار للتنزيل بعد.'])));

export function supportPage(lang: Language, owner: Owner, threads: Threads, notice: Notice) {
  const existing = threads.map((thread) => `<article class="nj-card"><h2><bdi>${esc(thread.subject)}</bdi></h2>` + thread.messages.map((line) =>
    `<p>${day(line.created_at)} · ${t(lang, line.author === 'customer' ? ['Vous', 'أنتم'] : ['Éditeur', 'الناشر'])} : ` +
    `<bdi>${esc(line.body)}</bdi></p>`).join('') +
    (thread.state === 'open' ? send(lang, '/compte/assistance/' + esc(thread.id),
      area(lang, 'reply-' + thread.id, ['Compléter', 'إضافة']) + button(lang, ['Ajouter', 'أضف']))
      : `<p>${badge(t(lang, ['Demande close', 'طلب مغلق']))}</p>`) + '</article>').join('');
  return clientPage(lang, owner, 'support', ['Assistance', 'المساعدة'],
    `<section class="nj-card"><h2>${t(lang, ['Nouvelle demande', 'طلب جديد'])}</h2>
<p>${t(lang, ['N’écrivez aucune donnée sur vos adhérents ni aucun mot de passe.', 'لا تكتبوا أي معطيات عن المنخرطين ولا أي كلمة مرور.'])}</p>` +
    send(lang, '/compte/assistance', field(lang, 'subject', ['Objet', 'الموضوع'], 'name="subject" minlength="3" maxlength="150"') +
      area(lang, 'body', ['Message', 'الرسالة']) + button(lang, ['Envoyer la demande', 'إرسال الطلب'])) + '</section>' + existing, notice);
}

export type SecurityView = { verified: boolean; factor: boolean; mail: boolean; factorAvailable: boolean };

function securitySection(lang: Language, view: SecurityView) {
  const password = (id: string, label: Text) => field(lang, id, label,
    'name="password" type="password" autocomplete="current-password"');
  const verification = !view.mail ? '' : view.verified ? `<p>${badge(t(lang, ['Adresse vérifiée', 'البريد مؤكد']), 'ok')}</p>`
    : `<p>${t(lang, ['Adresse à vérifier avant toute commande.', 'يجب تأكيد البريد قبل أي طلب.'])}</p>` +
      send(lang, '/compte/verification', button(lang, ['Renvoyer le lien', 'إعادة إرسال الرابط']));
  const factor = !view.factorAvailable ? '' : view.factor
    ? fold(lang, ['Retirer la double authentification', 'إزالة المصادقة الثنائية'], send(lang, '/compte/facteur/retrait',
      `<p>${t(lang, ['Le compte sera limité à sa sécurité jusqu’à une nouvelle activation.',
        'يبقى الحساب مقصورا على أمانه إلى أن تفعل من جديد.'])}</p>` +
      password('factor-password', ['Mot de passe pour retirer', 'كلمة المرور للإزالة']) + codeField(lang, 'factor-code') +
      button(lang, ['Retirer', 'إزالة'], 'is-danger')))
    : fold(lang, ['Activer la double authentification', 'تفعيل المصادقة الثنائية'], send(lang, '/compte/facteur',
      password('factor-password', ['Mot de passe pour activer', 'كلمة المرور للتفعيل']) + button(lang, ['Préparer', 'تحضير'])));
  return `<section class="nj-card"><h2>${t(lang, ['Protection du compte', 'حماية الحساب'])}</h2>${verification}${factor}` +
    fold(lang, ['Changer le mot de passe', 'تغيير كلمة المرور'], send(lang, '/compte/mot-de-passe',
      password('current-password', ['Mot de passe actuel', 'كلمة المرور الحالية']) + newPassword(lang, 'next') +
      (view.factor ? codeField(lang, 'password-code') : '') +
      button(lang, ['Enregistrer le mot de passe', 'حفظ كلمة المرور']))) +
    send(lang, '/compte/sessions', button(lang, ['Fermer les autres sessions', 'إغلاق الجلسات الأخرى'], 'is-secondary')) + '</section>';
}

export const securityPage = (lang: Language, owner: Owner, security: SecurityView, notice: Notice) =>
  clientPage(lang, owner, 'security', ['Sécurité du compte', 'أمان الحساب'], securitySection(lang, security), notice);

export const enrolmentAccount = (lang: Language, owner: Owner, security: SecurityView, notice: Notice) =>
  clientPage(lang, owner, 'overview', ['Mon compte', 'حسابي'],
    `<p><bdi>${esc(owner.organisationName)}</bdi> · ${t(lang, natures[owner.nature])}</p>
<p class="notice">${t(lang, ['La double authentification est obligatoire : activez-la pour accéder à vos licences.',
      'المصادقة الثنائية إلزامية: فعلوها للوصول إلى رخصكم.'])}</p>` + securitySection(lang, security), notice, false);

export function factorEnrolment(lang: Language, seed: { secret: string; uri: string }, notice: Notice) {
  return publicPage(lang, '/compte', ['Double authentification', 'المصادقة الثنائية'],
    `<p>${t(lang, ['Saisissez cette clé dans une application d’authentification, puis le code qu’elle affiche.',
      'أدخلوا هذا المفتاح في تطبيق مصادقة ثم الرمز الذي يعرضه.'])}</p><output>${esc(seed.secret)}</output>
<p><a href="${esc(seed.uri)}">${t(lang, ['Ouvrir dans l’application', 'الفتح في التطبيق'])}</a></p>` +
    send(lang, '/compte/facteur/confirmation', field(lang, 'code', ['Code affiché par l’application', 'الرمز الذي يعرضه التطبيق'],
      'name="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" dir="ltr"') +
      button(lang, ['Activer', 'تفعيل'])), { notice });
}

const back = (lang: Language) => `<p><a href="${link(lang, '/compte')}">${t(lang, ['Retour à mon compte', 'العودة إلى حسابي'])}</a></p>`;

export function recoveryCodes(lang: Language, codes: string[]) {
  return publicPage(lang, '/compte', ['Codes de secours', 'رموز الطوارئ'],
    `<p>${t(lang, ['Chaque code remplace une fois le code à usage unique. Notez-les : ils ne seront plus affichés.',
      'يعوض كل رمز رمز المرة الواحدة مرة واحدة. دونوها: لن تعرض مجددا.'])}</p><output>${codes.map(esc).join('<br>')}</output>` + back(lang));
}

export function shownKey(lang: Language, key: string, path: '/compte/licences' | '/editeur/licences' = '/compte/licences') {
  return publicPage(lang, path, ['Clé de licence', 'مفتاح الرخصة'],
    `<p>${t(lang, ['Cette clé permet d’activer une installation NASSIJ. Vous pouvez la retrouver après réauthentification.',
      'يتيح هذا المفتاح تفعيل تثبيت NASSIJ. يمكنكم استرجاعه بعد إعادة المصادقة.'])}</p>
    <output id="licence-key" dir="ltr">${esc(key)}</output>
    <p><button type="button" data-copy-target="licence-key">${t(lang, ['Copier la clé', 'نسخ المفتاح'])}</button></p>
    <p role="status" id="licence-key-status"></p>
    <p><a href="${link(lang, path)}">${t(lang, ['Revenir aux licences', 'العودة إلى الرخص'])}</a></p>`);
}
