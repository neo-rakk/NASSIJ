// ED-034. The working statements, printable as a review file for the accountant or the statutory auditor.
import { sections } from '../../../../packages/ui/src/kit.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { action, button, dateLine, hidden } from '../identity/view.ts';
import type { editionDetail, editionList, SignerRole } from './editions.ts';
import { dinars } from './money.ts';
import type { annualReport } from './reports.ts';

type Data = Awaited<ReturnType<typeof annualReport>>;
const money = (value: number) => `<bdi dir="ltr">${dinars(value)}</bdi>`;
const bdi = (value: unknown) => '<bdi>' + esc(String(value)) + '</bdi>';
const heading = (lang: Language, text: Text) => '<h2>' + t(lang, text) + '</h2>';
const table = (lang: Language, caption: Text, head: Text[], body: string[][]) => body.length
  ? `<div class="scroll" tabindex="0" role="region" aria-label="${t(lang, caption)}"><table><caption>${t(lang, caption)}</caption><thead><tr>` +
    head.map((cell) => `<th scope="col">${t(lang, cell)}</th>`).join('') + '</tr></thead><tbody>' +
    body.map((row) => '<tr>' + row.map((cell) => '<td>' + cell + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'
  : '<p>' + t(lang, caption) + ' : ' + t(lang, ['aucun élément.', 'لا يوجد أي عنصر.']) + '</p>';

const controls: [keyof Data['controls'], Text][] = [
  ['entries', ['Chaque écriture est équilibrée', 'كل قيد متوازن']],
  ['numbering', ['La numérotation est continue', 'الترقيم متصل']],
  ['ledger', ['Journal, grand livre et balance concordent', 'اليومية ودفتر الأستاذ والميزان متطابقة']],
  ['sheet', ['Le bilan est équilibré', 'الميزانية متوازنة']],
  ['cash', ['Les flux expliquent la trésorerie', 'التدفقات تفسر الخزينة']],
  ['takeover', ['Aucune reprise de soldes en double', 'لا توجد أرصدة مسترجعة مرتين']],
];

export function annualPage(lang: Language, recette: boolean, data: Data, frozen?: { title: Text; before: string; after: string }) {
  const id = esc(data.period.id);
  const compare: Text[] = [['Rubrique', 'البند'], ['Exercice', 'السنة'], ['Exercice précédent', 'السنة السابقة']];
  const row = (label: Text, amount: number, previous: number) => [t(lang, label), money(amount), money(previous)];
  const side = (caption: Text, sides: string[], extra: string[][]) => table(lang, caption, compare, [
    ...data.sheet.filter((item) => sides.includes(item.side) && (item.amount || item.previous))
      .map((item) => [t(lang, item.part) + ' · ' + t(lang, item.label), money(item.amount), money(item.previous)]),
    ...extra]);
  const totals = data.totals;
  const owed = data.debtors.reduce((sum, item) => sum + item.due - item.paid, 0);
  const revenue = data.income.slice(0, 5);
  const charges = data.income.slice(5);
  const add = (items: typeof revenue, key: 'amount' | 'previous') => items.reduce((sum, item) => sum + item[key], 0);
  const flow = data.flows;
  const old = data.previousFlows;
  const flows: [Text, 'opening' | 'operating' | 'investing' | 'financing' | 'takeover' | 'closing'][] = [
    [['Trésorerie à l’ouverture', 'الخزينة عند الافتتاح'], 'opening'],
    [['Activités opérationnelles', 'الأنشطة العملياتية'], 'operating'],
    [['Activités d’investissement', 'أنشطة الاستثمار'], 'investing'],
    [['Activités de financement', 'أنشطة التمويل'], 'financing'],
    [['Soldes repris', 'أرصدة مسترجعة'], 'takeover'],
    [['Trésorerie à la clôture', 'الخزينة عند الإقفال'], 'closing'],
  ];
  const content = (frozen?.before ?? '') + '<p><strong>' + bdi(data.organisation) + '</strong> · ' + dateLine(data.period.startsOn) + ' – ' +
    dateLine(data.period.endsOn) + ' · ' + (data.period.closed ? t(lang, ['exercice clos', 'سنة مغلقة'])
    : t(lang, ['exercice ouvert : édition provisoire', 'سنة مفتوحة: طبعة مؤقتة'])) + '</p><p>' +
    t(lang, ['Modèle de travail à valider par un comptable ou le commissaire aux comptes. Montants en dinars algériens. Ni certification, ni signature, ni déclaration fiscale.',
      'نموذج عمل يخضع لمصادقة محاسب أو محافظ الحسابات. المبالغ بالدينار الجزائري. ليس تصديقا ولا توقيعا ولا تصريحا جبائيا.']) +
    `</p><p><a href="/finance/statements/${id}?lang=${lang}">${t(lang, ['Grand livre et analytique', 'دفتر الأستاذ والمحاسبة التحليلية'])}</a> · ` +
    `<a href="/finance/accounts/${id}/journal.csv">${t(lang, ['Télécharger le journal (CSV)', 'تنزيل اليومية (CSV)'])}</a> · ` +
    `<a href="/finance/accounts/${id}/editions?lang=${lang}">${t(lang, ['Éditions figées et signatures', 'الطبعات المثبتة والتوقيعات'])}</a></p>` +
    heading(lang, ['Contrôles automatiques', 'المراقبة الآلية']) + '<ul>' + controls.map(([key, label]) => '<li>' + t(lang, label) +
      ' : <strong>' + t(lang, data.controls[key] ? ['conforme', 'مطابق'] : ['à examiner', 'يجب فحصه']) + '</strong></li>').join('') + '</ul>' +
    heading(lang, ['Bilan', 'الميزانية']) +
    side(['Actif', 'الأصول'], ['asset'], [row(['Total de l’actif', 'مجموع الأصول'], totals.assets, totals.previousAssets)]) +
    side(['Fonds propres et passif', 'الأموال الخاصة والخصوم'], ['equity', 'liability'], [
      row(['Résultats antérieurs reportés', 'نتائج سابقة مرحلة'], totals.retained, totals.previousRetained),
      row(['Résultat de l’exercice', 'نتيجة السنة المالية'], totals.result, totals.previousResult),
      row(['Total des fonds propres et du passif', 'مجموع الأموال الخاصة والخصوم'], totals.funding, totals.previousAssets),
    ]) +
    heading(lang, ['Compte de résultat par nature', 'حساب النتائج حسب الطبيعة']) +
    table(lang, ['Produits et charges', 'الإيرادات والأعباء'], compare, [
      ...revenue.filter((item) => item.amount || item.previous).map((item) => row(item.label, item.amount, item.previous)),
      row(['Total des produits', 'مجموع الإيرادات'], add(revenue, 'amount'), add(revenue, 'previous')),
      ...charges.filter((item) => item.amount || item.previous).map((item) => row(item.label, item.amount, item.previous)),
      row(['Total des charges', 'مجموع الأعباء'], add(charges, 'amount'), add(charges, 'previous')),
      row(['Résultat', 'النتيجة'], totals.result, totals.previousResult),
    ]) +
    heading(lang, ['Flux de trésorerie', 'تدفقات الخزينة']) +
    table(lang, ['Méthode directe', 'الطريقة المباشرة'], compare, flows.map(([label, key]) => row(label, flow[key], old?.[key] ?? 0))) +
    heading(lang, ['Variation des fonds propres', 'تغير الأموال الخاصة']) +
    table(lang, ['Comptes de fonds', 'حسابات الأموال'],
      [['Compte', 'الحساب'], ['Ouverture', 'الافتتاح'], ['Mouvement', 'الحركة'], ['Clôture', 'الإقفال']], [
        ...data.equity.map((item) => [bdi(item.code + ' · ' + item.label), money(item.opening), money(item.movement), money(item.closing)]),
        [t(lang, ['Résultats antérieurs et de l’exercice', 'النتائج السابقة ونتيجة السنة']), money(totals.retained),
          money(totals.result), money(totals.retained + totals.result)],
      ]) +
    heading(lang, ['Annexe', 'الملحق']) +
    '<p>' + t(lang, ['Comptabilité en partie double tenue par écritures numérotées et jamais modifiées ; une erreur se corrige par contre-passation. Les soldes d’ouverture sont le cumul des exercices précédents.',
      'محاسبة بالقيد المزدوج بقيود مرقمة لا تعدل أبدا، ويصحح الخطأ بقيد عكسي. أرصدة الافتتاح هي مجموع السنوات السابقة.']) + '</p>' +
    table(lang, ['Ressources affectées', 'الموارد المخصصة'],
      [['Fonds', 'الصندوق'], ['Affectation', 'التخصيص'], ['Reçu', 'المقبوض'], ['Employé', 'المستعمل']],
      data.funds.map((item) => [bdi(item.label), bdi(item.restriction), money(item.received), money(item.spent)])) +
    table(lang, ['Budgets approuvés', 'الميزانيات المصادق عليها'], [['Compte', 'الحساب'], ['Section', 'الفرع'], ['Enveloppe', 'الغلاف']],
      data.budgets.map((item) => [bdi(item.account), item.section === null ? '—' : bdi(item.section), money(item.amount)])) +
    heading(lang, ['Balance des comptes', 'ميزان المراجعة']) +
    table(lang, ['Soldes (débiteur positif)', 'الأرصدة (المدين موجب)'],
      [['Compte', 'الحساب'], ['Ouverture', 'الافتتاح'], ['Débit', 'مدين'], ['Crédit', 'دائن'], ['Solde', 'الرصيد']],
      data.balance.map((item) => [bdi(item.code + ' · ' + item.label), money(item.opening), money(item.debit), money(item.credit),
        money(item.closing)])) +
    heading(lang, ['Balance auxiliaire des débiteurs', 'الميزان المساعد للمدينين']) +
    table(lang, ['Créances par personne', 'الديون حسب الشخص'],
      [['Personne', 'الشخص'], ['Dû', 'المستحق'], ['Réglé', 'المسدد'], ['Solde', 'الرصيد']],
      data.debtors.map((item) => [bdi(item.name), money(item.due), money(item.paid), money(item.due - item.paid)])) +
    table(lang, ['Rapprochement avec le grand livre', 'المقاربة مع دفتر الأستاذ'], [['Élément', 'العنصر'], ['Montant', 'المبلغ']], [
      [t(lang, ['Total auxiliaire', 'مجموع الميزان المساعد']), money(owed)],
      [t(lang, ['Comptes de tiers du grand livre', 'حسابات الغير في دفتر الأستاذ']), money(data.thirdParty)],
      [t(lang, ['Écart à justifier (trop-perçus, autres écritures)', 'فارق يجب تبريره (مبالغ زائدة وقيود أخرى)']), money(data.thirdParty - owed)],
    ]) +
    heading(lang, ['Centralisation mensuelle', 'التركيز الشهري']) +
    table(lang, ['Totaux par mois et par journal', 'المجاميع حسب الشهر واليومية'],
      [['Mois', 'الشهر'], ['Journal', 'اليومية'], ['Débit', 'مدين'], ['Crédit', 'دائن']],
      data.months.map((item) => [`<bdi dir="ltr">${esc(item.month)}</bdi>`, esc(item.journal), money(item.debit), money(item.credit)])) +
    (frozen?.after ?? '') + '<button type="button" data-print>' + t(lang, ['Imprimer / enregistrer en PDF', 'طباعة / حفظ PDF']) + '</button>' +
    '<script src="/cards/camera.js" defer></script>';
  return page(lang, frozen?.title ?? ['États financiers de l’exercice', 'القوائم المالية للسنة'], sections(lang, content), recette,
    '/finance');
}

type Editions = Awaited<ReturnType<typeof editionList>>;
type Edition = Awaited<ReturnType<typeof editionDetail>>;
const roleNames: Record<SignerRole, Text> = { president: ['Président', 'الرئيس'], treasurer: ['Trésorier', 'أمين المال'] };
const form = (lang: Language, name: string, content: string, submit: Text) =>
  action(lang, '/finance/editions/command', hidden('action', name) + content + button(lang, submit));
const unique = (lang: Language, name: string, suffix: string) =>
  field(lang, name, ['Référence', 'المرجع'], 'required maxlength="120"')
    .replace('for="' + name + '"', 'for="' + name + suffix + '"').replace('id="' + name + '"', 'id="' + name + suffix + '"');

export function editionsPage(lang: Language, recette: boolean, data: Editions, error?: string) {
  const rows = data.editions.map((item) => [
    `<a href="/finance/editions/${esc(String(item.id))}?lang=${lang}">${t(lang, ['Édition', 'الطبعة'])} ${Number(item.number)}</a>`,
    t(lang, Number(item.definitive) ? ['définitive', 'نهائية'] : ['provisoire', 'مؤقتة']),
    `<bdi dir="ltr">${esc(String(item.created_at).slice(0, 16))}</bdi>`,
    Number(item.refused) ? t(lang, ['refusée', 'مرفوضة']) : `${Number(item.accepted)} / 2`,
  ]);
  const content = notice(lang, error) + '<p>' + t(lang, ['Une édition fige les états tels quels ; une correction passe par une nouvelle édition.',
    'تثبت الطبعة القوائم كما هي، ويتم التصحيح بطبعة جديدة.']) + `</p><p><a href="/finance/accounts/${esc(data.exercise)}?lang=${lang}">${t(lang, ['Retour aux états', 'العودة إلى القوائم'])}</a></p>` +
    form(lang, 'edition.prepare', hidden('exerciseId', data.exercise) + unique(lang, 'reference', '-new'), ['Figer une édition', 'تثبيت طبعة']) +
    table(lang, ['Éditions', 'الطبعات'], [['Édition', 'الطبعة'], ['Nature', 'الصنف'], ['Établie (UTC)', 'أعدت'], ['Acceptations', 'الموافقات']], rows);
  return page(lang, ['Éditions des états', 'طبعات القوائم'], sections(lang, content), recette, '/finance');
}

export function editionPage(lang: Language, recette: boolean, data: Edition, error?: string) {
  const decided = data.signatures.map((item) => t(lang, roleNames[item.role as SignerRole]) + ' : ' + bdi(item.name) + ' · ' +
    t(lang, item.decision === 'accepted' ? ['accepté', 'موافق'] : ['refusé', 'مرفوض']) + (item.reason ? ' · ' + bdi(item.reason) : ''));
  const refused = data.signatures.some((item) => item.decision === 'refused');
  const open = data.definitive && !refused
    ? data.roles.filter((role) => !data.signatures.some((item) => item.role === role)) : [];
  const before = notice(lang, error) + '<p><strong>' + t(lang, ['Édition', 'الطبعة']) + ' ' + data.number + ' · ' +
    t(lang, data.definitive ? ['définitive', 'نهائية'] : ['provisoire', 'مؤقتة']) + '</strong> · <bdi dir="ltr">' +
    esc(data.createdAt.slice(0, 16)) + ' UTC</bdi></p><p>' + t(lang, ['Empreinte', 'البصمة']) + ' SHA-256 : <bdi dir="ltr">' +
    esc(data.sha256) + '</bdi> · ' + t(lang, data.intact ? ['contenu intact', 'المحتوى سليم'] : ['contenu altéré', 'المحتوى محرف']) +
    `</p><p><a href="/finance/accounts/${esc(data.exercise)}/editions?lang=${lang}">${t(lang, ['Toutes les éditions', 'كل الطبعات'])}</a></p>`;
  const after = heading(lang, ['Revue du président et du trésorier', 'مراجعة الرئيس وأمين المال']) + '<p>' +
    t(lang, ['Acceptation interne tracée : elle ne vaut ni signature manuscrite ni signature électronique qualifiée. Joignez l’exemplaire signé.',
      'موافقة داخلية موثقة: ليست توقيعا خطيا ولا توقيعا إلكترونيا موصوفا. أرفقوا النسخة الموقعة.']) + '</p>' +
    (decided.length ? '<ul>' + decided.map((line) => '<li>' + line + '</li>').join('') + '</ul>'
      : '<p>' + t(lang, ['Aucune décision.', 'لا يوجد أي قرار.']) + '</p>') +
    open.map((role) => form(lang, 'edition.decide', hidden('editionId', data.id) + hidden('role', role) +
      hidden('decision', 'accepted') + unique(lang, 'reference', '-ok-' + role), ['Accepter les comptes', 'قبول الحسابات']) +
      form(lang, 'edition.decide', hidden('editionId', data.id) + hidden('role', role) + hidden('decision', 'refused') +
        field(lang, 'reason', ['Motif du refus', 'سبب الرفض'], 'required maxlength="500"') +
        unique(lang, 'reference', '-no-' + role), ['Refuser et demander une rectification', 'الرفض وطلب التصحيح'])).join('') +
    heading(lang, ['Exemplaire signé', 'النسخة الموقعة']) + (data.proofs.length ? '<ul>' + data.proofs.map((item, index) =>
      `<li><a href="/finance/documents/${esc(String(item.id))}">${t(lang, ['Pièce', 'وثيقة'])} ${index + 1}</a></li>`).join('') + '</ul>'
      : '<p>' + t(lang, ['Aucune pièce jointe.', 'لا توجد وثيقة مرفقة.']) + '</p>') +
    `<form class="panel" method="post" enctype="multipart/form-data" action="/finance/documents/${esc(data.id)}?lang=${lang}">` +
    `<div class="field"><label for="signed">${t(lang, ['PDF, PNG ou JPEG (2 Mo)', 'PDF أو PNG أو JPEG (2 ميغا)'])}</label>` +
    '<input id="signed" type="file" name="file" accept=".pdf,.png,.jpg,.jpeg" required></div>' +
    button(lang, ['Joindre l’exemplaire signé', 'إرفاق النسخة الموقعة']) + '</form>';
  return annualPage(lang, recette, data.report, { title: ['Édition des états financiers', 'طبعة القوائم المالية'], before, after });
}
