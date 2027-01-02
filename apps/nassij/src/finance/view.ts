import { sections } from '../../../../packages/ui/src/kit.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { action, button, dateLine, hidden, ref, select } from '../identity/view.ts';
import { categoryNames, natureNames } from './club-view.ts';
import { manualKinds } from './entries.ts';
import { dinars, dinarsBigInt } from './money.ts';
import type { financeProjection } from './projection.ts';
import { recoveryAges, recoveryKinds } from './queries.ts';
import type { financeWorkspace, myAccount, receipt, statements, recoveryPortfolio, RecoveryFilter } from './queries.ts';

type Data = Awaited<ReturnType<typeof financeWorkspace>>;
const words: Record<string, Text> = {
  bank: ['Banque / CCP', 'بنك / حساب بريدي'], receivable: ['Créances', 'ديون'], revenue: ['Produits', 'إيرادات'],
  expense: ['Charges', 'أعباء'], other: ['Autre', 'أخرى'], contribution: ['Cotisation', 'اشتراك'],
  activity: ['Frais d’activité', 'رسوم نشاط'], transfer: ['Virement', 'تحويل'], ccp: ['CCP', 'بريد الجزائر CCP'],
  cheque: ['Chèque', 'صك'], declared: ['Déclaré, à contrôler', 'مصرح به، في انتظار المراقبة'],
  reconciled: ['Rapproché', 'تمت المطابقة'], rejected: ['Rejeté', 'مرفوض'], reversed: ['Contrepassé', 'ملغى بقيد عكسي'],
  requested: ['À autoriser', 'في انتظار الترخيص'], approved: ['Autorisée', 'مرخصة'], paid: ['Payée', 'مدفوعة'],
  membership: ['Adhésion', 'انخراط'], training: ['Formation', 'تكوين'], stage: ['Stage', 'تربص'],
  'grade-exam': ['Examen de grade', 'امتحان الدرجة'], service: ['Prestation', 'خدمة'],
  posted: ['Comptabilisée', 'مقيدة'], proposed: ['Proposé', 'مقترحة'], opening: ['Reprise d’ouverture', 'أرصدة الافتتاح'],
  'bank-adjustment': ['Frais ou intérêts bancaires', 'مصاريف أو فوائد بنكية'], reclassification: ['Reclassement', 'إعادة تصنيف'],
  accrual: ['Régularisation', 'تسوية'], reminder: ['Relance', 'تذكير'], reschedule: ['Échéance reportée', 'تأجيل الأجل'],
  credit: ['Avoir ou exonération', 'إشعار دائن أو إعفاء'], terms: ['Paiement partiel autorisé', 'دفع جزئي مرخص'], accepted: ['Accepté', 'مقبول'], confirmed: ['Confirmé', 'مؤكد'],
  withdrawn: ['Retiré', 'مسحوب'], member: ['Adhésion à vérifier', 'انخراط يجب التحقق منه'],
  assigned: ['Affectation sans règlement', 'تعيين بدون تسديد'], deviation: ['Montant hors tarif', 'مبلغ خارج التعريفة'],
  'amount-approved': ['Montant approuvé', 'مبلغ مصادق عليه'], replaced: ['Remplacé', 'معوضة'],
  sales: ['Produits', 'الإيرادات'], purchases: ['Achats', 'المشتريات'], operations: ['Opérations diverses', 'عمليات متنوعة'],
};
const word = (lang: Language, key: unknown) => words[String(key)] ? t(lang, words[String(key)]!) : esc(String(key));
const money = (value: unknown) => `<bdi dir="ltr">${dinars(Number(value ?? 0))}</bdi>`;
const heading = (lang: Language, text: Text, about?: Text) => '<h2>' + t(lang, text) + '</h2>' +
  (about ? '<p>' + t(lang, about) + '</p>' : '');
const list = (lang: Language, items: string[]) => items.length ? '<ul>' + items.map((item) => '<li>' + item + '</li>').join('') + '</ul>'
  : '<p>' + t(lang, ['Aucun élément pour le moment.', 'لا يوجد أي عنصر حالياً.']) + '</p>';
const table = (lang: Language, caption: Text, head: Text[], body: string[][]) => body.length
  ? `<div class="scroll" tabindex="0" role="region" aria-label="${t(lang, caption)}"><table><caption>${t(lang, caption)}</caption><thead><tr>` +
    head.map((cell) => `<th scope="col">${t(lang, cell)}</th>`).join('') + '</tr></thead><tbody>' +
    body.map((row) => '<tr>' + row.map((cell) => '<td>' + cell + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'
  : list(lang, []);

let sequence = 0;
function command(lang: Language, name: string, content: string, submit: Text, extra = '') {
  // Each form has its own identifiers: the same field names repeat along the page.
  const unique = 'f' + (sequence = (sequence + 1) % 1_000_000);
  const body = content.replaceAll(/<label for="([^"]+)"/g, `<label for="${unique}-$1"`)
    .replaceAll(/<select id="([^"]+)"/g, `<select id="${unique}-$1"`);
  return action(lang, '/finance/command', hidden('action', name) + extra + body + ref(lang) + button(lang, submit));
}
const details = (summary: string, content: string) => `<details><summary>${summary}</summary>${content}</details>`;
const input = (lang: Language, name: string, text: Text, attrs = 'required') => field(lang, name, text, attrs);
const amount = (lang: Language, name: string, text: Text, required = true) =>
  input(lang, name, text, `inputmode="decimal" dir="ltr" maxlength="14"${required ? ' required' : ''}`);

// Supporting documents: sent by a separate form because it carries a file.
function proofs(lang: Language, data: Data, subject: string, about: string) {
  const files = data.documents.filter((item) => item.subject_id === subject).map((item, index) =>
    `<a href="/finance/documents/${esc(String(item.id))}">${t(lang, ['Pièce', 'وثيقة'])} ${index + 1}<span class="sr-only"> · ${about}</span></a>`);
  const unique = 'd' + (sequence = (sequence + 1) % 1_000_000);
  const add = data.rights.record || data.rights.approve ? details(t(lang, ['Joindre une pièce', 'إرفاق وثيقة']) + ' · ' + about,
    `<form class="panel" method="post" enctype="multipart/form-data" action="/finance/documents/${esc(subject)}?lang=${lang}">` +
    '<p>' + t(lang, ['La pièce justifie l’opération : facture, reçu, décision, convention. Elle reste attachée à la ligne et n’est lisible que par les personnes habilitées aux finances.',
      'الوثيقة تبرر العملية: فاتورة أو وصل أو قرار أو اتفاقية. تبقى مرفقة بالسطر ولا يطلع عليها إلا المخولون بالمالية.']) + '</p>' +
    `<div class="field"><label for="${unique}">${t(lang, ['PDF, PNG ou JPEG (2 Mo)', 'PDF أو PNG أو JPEG (2 ميغا)'])}</label>` +
    `<input id="${unique}" type="file" name="file" accept=".pdf,.png,.jpg,.jpeg" required></div>` +
    button(lang, ['Joindre', 'إرفاق']) + '</form>') : '';
  return (files.length ? ' · ' + files.join(' · ') : '') + add;
}
const persons = (lang: Language, data: Data, name: string, text: Text) =>
  select(lang, name, text, data.persons.map((item) => ({ id: String(item.id), label: String(item.label) })), ['Non identifié', 'غير محدد']);

function choices(lang: Language, data: Data, name: string, text: Text, kind: string) {
  return select(lang, name, text, data.accounts.filter((item) => item.kind === kind)
    .map((item) => ({ id: String(item.id), label: item.code + ' · ' + item.label })));
}
const optional = (lang: Language, name: string, text: Text, items: Data['sections']) =>
  select(lang, name, text, items.map((item) => ({ id: String(item.id), label: String(item.label) })), ['Aucun', 'بدون']);

const statementErrors: Record<string, Text> = {
  STATEMENT_COLUMNS_MISSING: ['La première ligne doit nommer les colonnes date, montant et référence.',
    'يجب أن يسمي السطر الأول أعمدة التاريخ والمبلغ والمرجع.'],
  STATEMENT_LINE_INVALID: ['Le fichier est refusé : chaque ligne doit être un encaissement avec une date passée, un montant positif et une référence.',
    'رفض الملف: كل سطر يجب أن يكون مبلغاً مقبوضاً بتاريخ سابق ومبلغ موجب ومرجع.'],
  STATEMENT_DUPLICATE_LINE: ['Le fichier contient deux fois la même ligne.', 'يحتوي الملف على السطر نفسه مرتين.'],
};

function statementSection(lang: Language, data: Data) {
  const { record, approve } = data.rights;
  const lines = list(lang, data.statement.map((item) => {
    const about = `<bdi dir="ltr">${esc(String(item.bank_reference))}</bdi> · ${money(item.amount)}`;
    const status = Number(item.matches) > 1 ? t(lang, ['Plusieurs règlements possibles : contrôlez-les ci-dessus', 'عدة تسديدات ممكنة: راقبوها أعلاه'])
      : item.state === 'reconciled' ? t(lang, ['Rapproché', 'تمت المطابقة'])
      : item.state === 'declared' ? t(lang, ['Correspond à un règlement déclaré', 'يوافق تسديداً مصرحاً به']) + ' · ' + esc(String(item.payer))
      : Number(item.same_reference) ? t(lang, ['Même référence, montant différent', 'المرجع نفسه بمبلغ مختلف'])
      : t(lang, ['Aucun règlement déclaré', 'لا يوجد تسديد مصرح به']);
    return `${dateLine(String(item.operated_on))} · ${about} · ${esc(String(item.code))} <bdi>${esc(String(item.label))}</bdi> · <strong>${status}</strong>` +
      (approve && Number(item.matches) === 1 && item.state === 'declared'
        ? details(t(lang, ['Confirmer la correspondance', 'تأكيد المطابقة']) + ' · ' + about,
          command(lang, 'payment.reconcile', '', ['Rapprocher ce règlement', 'مطابقة هذا التسديد'],
            hidden('paymentId', String(item.payment_id)))) : '');
  }));
  const unique = 's' + (sequence = (sequence + 1) % 1_000_000);
  const banks = data.accounts.filter((item) => item.kind === 'bank');
  const form = record && banks.length ? details(t(lang, ['Importer un relevé bancaire', 'استيراد كشف بنكي']),
    `<form class="panel" method="post" enctype="multipart/form-data" action="/finance/bank-statement?lang=${lang}">` +
    `<p>${t(lang, ['Fichier CSV ou XLSX des encaissements, colonnes : date, montant, référence, libellé (facultatif). Rien n’est rapproché automatiquement.',
      'ملف CSV أو XLSX للمبالغ المقبوضة، بالأعمدة: التاريخ، المبلغ، المرجع، البيان (اختياري). لا تتم أي مطابقة تلقائياً.'])}</p>` +
    `<div class="field"><label for="${unique}-bank">${t(lang, ['Compte bancaire', 'الحساب البنكي'])}</label><select id="${unique}-bank" name="bankAccountId" required>` +
    banks.map((item) => `<option value="${esc(String(item.id))}">${esc(item.code + ' · ' + item.label)}</option>`).join('') + '</select></div>' +
    `<div class="field"><label for="${unique}-ref">${t(lang, ['Référence du relevé', 'مرجع الكشف'])}</label><input id="${unique}-ref" name="reference" required maxlength="120"></div>` +
    `<div class="field"><label for="${unique}-file">${t(lang, ['Fichier du relevé', 'ملف الكشف'])}</label><input id="${unique}-file" type="file" name="file" accept=".csv,.xlsx" required></div>` +
    button(lang, ['Importer', 'استيراد']) + '</form>') : '';
  return heading(lang, ['Relevé bancaire', 'الكشف البنكي']) + lines + form;
}

const fundingKinds: Record<string, Text> = {
  donation: ['Don', 'هبة'], grant: ['Subvention', 'إعانة'], contract: ['Contrat', 'عقد'],
};

function fundingSection(lang: Language, data: Data, record: boolean) {
  const state = (item: Data['funding'][number]) => item.reported_on
    ? t(lang, ['Compte rendu remis le', 'سلم التقرير بتاريخ']) + ' ' + dateLine(String(item.reported_on)) + ' · ' +
      esc(String(item.report_reference))
    : !item.report_due_on ? t(lang, ['Aucune échéance enregistrée', 'لا يوجد أجل مسجل'])
      : t(lang, String(item.report_due_on) < data.today ? ['Compte rendu en retard depuis le', 'التقرير متأخر منذ']
        : ['Compte rendu attendu le', 'التقرير منتظر بتاريخ']) + ' ' + dateLine(String(item.report_due_on));
  const rows = table(lang, ['Dons, subventions et contrats', 'الهبات والإعانات والعقود'],
    [['Origine', 'المصدر'], ['Objet', 'الموضوع'], ['Montant', 'المبلغ'], ['Suivi', 'المتابعة']],
    data.funding.map((item) => [t(lang, fundingKinds[String(item.kind)]!) + ' · <bdi>' + esc(String(item.origin)) + '</bdi> · ' +
      dateLine(String(item.decided_on)) + ' · <bdi>' + esc(String(item.reference)) + '</bdi>',
    esc(String(item.purpose)) + (item.fund ? ' · ' + esc(String(item.fund)) : ''),
    item.amount === null ? '—' : money(item.amount),
    state(item) + (record && !item.reported_on ? details(t(lang, ['Noter la remise du compte rendu', 'تسجيل تسليم التقرير']) +
      ' · ' + esc(String(item.origin)), command(lang, 'funding.report', '', ['Enregistrer', 'تسجيل'],
      hidden('fundingId', String(item.id)))) : '') + proofs(lang, data, String(item.id), esc(String(item.origin)))]));
  if (!record) return rows;
  return rows + details(t(lang, ['Enregistrer un don, une subvention ou un contrat', 'تسجيل هبة أو إعانة أو عقد']),
    command(lang, 'funding.record',
      select(lang, 'kind', ['Nature', 'الطبيعة'], Object.entries(fundingKinds).map(([id, label]) => ({ id, label: t(lang, label) }))) +
      input(lang, 'origin', ['Origine', 'المصدر'], 'required maxlength="160"') +
      input(lang, 'purpose', ['Objet et conditions', 'الموضوع والشروط'], 'required maxlength="500"') +
      amount(lang, 'amount', ['Montant, si fixé (DZD)', 'المبلغ إن كان محددا (دج)'], false) +
      input(lang, 'decidedOn', ['Date de l’acceptation ou de la signature', 'تاريخ القبول أو التوقيع'], 'type="date" required') +
      input(lang, 'reportDueOn', ['Compte rendu attendu le, si prévu', 'تاريخ التقرير المنتظر إن وجد'], 'type="date"') +
      optional(lang, 'fundId', ['Fonds affecté', 'أموال مخصصة'], data.funds) + (data.club
        ? optional(lang, 'category', ['Catégorie de ressource', 'صنف المورد'], Object.entries(categoryNames).map(([id, label]) => ({ id, label: t(lang, label) })) as unknown as typeof data.funds) +
          input(lang, 'currency', ['Devise si autre que DZD (code)', 'العملة إن لم تكن دج (الرمز)'], 'maxlength="3" pattern="[A-Z]{3}" dir="ltr"') +
          amount(lang, 'foreignAmount', ['Montant en devise', 'المبلغ بالعملة الأجنبية'], false)
        : ''), ['Enregistrer', 'تسجيل']));
}

function campaignForm(lang: Language) {
  return details(t(lang, ['Relancer les retards en une fois (Pro)', 'تذكير المتأخرين دفعة واحدة (برو)']), '<p>' +
    t(lang, ['Un avis interne sans montant est déposé pour chaque débiteur disposant d’un compte. Les autres ne sont pas notés comme relancés. Aucune pénalité ni effet sur les droits.',
      'يودع إشعار داخلي دون مبلغ لكل مدين له حساب. لا يسجل تذكير لمن لا حساب له. لا غرامة ولا أثر على الحقوق.']) + '</p>' +
    command(lang, 'receivable.remind-campaign',
      input(lang, 'minDaysLate', ['Retard minimal en jours', 'أدنى تأخير بالأيام'],
        'type="number" min="1" max="999" value="30" required') +
      select(lang, 'kind', ['Nature', 'الطبيعة'], [{ id: '', label: t(lang, ['Toutes', 'الكل']) },
        ...recoveryKinds.filter((id) => id !== 'all').map((id) => ({ id, label: t(lang, recoveryKindLabels[id]) }))]) +
      note(lang), ['Relancer', 'تذكير']));
}

function reminderRules(lang: Language, data: Data, approve: boolean) {
  const kinds = [{ id: '', label: t(lang, ['Toutes', 'الكل']) },
    ...recoveryKinds.filter((id) => id !== 'all').map((id) => ({ id, label: t(lang, recoveryKindLabels[id]) }))];
  const existing = list(lang, data.reminderRules.map((rule) => t(lang, ['Après', 'بعد']) + ' ' + rule.min_days_late + ' ' +
    t(lang, ['jours de retard, tous les', 'يوما من التأخير، كل']) + ' ' + rule.repeat_days + ' ' +
    t(lang, ['jours, au plus', 'يوما، بحد أقصى']) + ' ' + rule.max_reminders + ' · ' +
    t(lang, rule.mail ? ['avis interne et courriel', 'إشعار داخلي وبريد'] : ['avis interne', 'إشعار داخلي']) + ' · <bdi>' +
    esc(String(rule.note)) + '</bdi>' + (approve ? command(lang, 'reminder-rule.stop', '', ['Arrêter', 'إيقاف'],
      hidden('ruleId', String(rule.id))) : '')));
  return details(t(lang, ['Relances planifiées (Pro)', 'التذكيرات المبرمجة (برو)']), '<p>' +
    t(lang, ['La tâche planifiée du serveur exécute chaque règle au plus une fois par jour. Sans tâche planifiée, rien n’est envoyé.',
      'تنفذ المهمة المبرمجة في الخادم كل قاعدة مرة واحدة على الأكثر يوميا. دون مهمة مبرمجة لا يرسل شيء.']) + '</p>' +
    existing + (approve ? command(lang, 'reminder-rule.create',
      input(lang, 'minDaysLate', ['Retard minimal en jours', 'أدنى تأخير بالأيام'], 'type="number" min="1" max="999" value="30" required') +
      select(lang, 'kind', ['Nature', 'الطبيعة'], kinds) +
      input(lang, 'repeatDays', ['Intervalle entre deux relances (jours)', 'الفاصل بين تذكيرين (بالأيام)'],
        'type="number" min="7" max="999" value="15" required') +
      input(lang, 'maxReminders', ['Nombre maximal de relances par dette', 'أقصى عدد للتذكيرات لكل دين'],
        'type="number" min="1" max="12" value="3" required') +
      select(lang, 'channel', ['Canal', 'القناة'], [{ id: 'inbox', label: t(lang, ['Avis interne', 'إشعار داخلي']) },
        { id: 'mail', label: t(lang, ['Avis interne et courriel', 'إشعار داخلي وبريد']) }]) +
      note(lang), ['Planifier', 'برمجة']) : ''));
}

// Only the latest plan, and only while the debt still ends where it ends.
function planLines(lang: Language, data: Data, debt: string, dueOn: string, paid: number) {
  const all = data.installments.filter((part) => part.receivable_id === debt);
  const parts = all.filter((part) => part.plan_id === all[0]?.plan_id)
    .sort((a, b) => Number(a.position) - Number(b.position));
  if (!parts.length || String(parts.at(-1)!.due_on) !== dueOn) return '';
  let expected = Number(parts[0]!.covered_before);
  return details(t(lang, ['Échéancier', 'جدول الدفع']), list(lang, parts.map((part) => {
    expected += Number(part.amount);
    const state: Text = paid >= expected ? ['réglée', 'مسددة']
      : String(part.due_on) < data.today ? ['en retard', 'متأخرة'] : ['à venir', 'قادمة'];
    return dateLine(String(part.due_on)) + ' · ' + money(part.amount) + ' · ' + t(lang, state);
  })));
}

export function financePage(lang: Language, recette: boolean, data: Data, error?: string, activityRegistration = false, advancedRecovery = false) {
  const { record, approve } = data.rights;
  const open = data.debts.filter((item) => !item.cancelled_at);
  const debts = list(lang, data.debts.map((item) => {
    const due = Number(item.due);
    const paid = Number(item.paid);
    const overdue = !item.cancelled_at && paid < due && String(item.due_on) < data.today;
    const hiddenId = hidden('receivableId', String(item.id));
    const who = ' · ' + esc(`${item.name} · ${item.label}`);
    const history = data.followups.filter((entry) => entry.receivable_id === item.id)
      .map((entry) => ' · ' + word(lang, entry.kind) + ' <bdi>' + esc(String(entry.note)) + '</bdi>').join('');
    const line = `${esc(`${item.name} · ${item.label}`)} · ${word(lang, item.kind)} · ${money(due)} · ` +
      `${t(lang, ['réglé', 'مسدد'])} ${money(paid)} · ${t(lang, ['échéance', 'الأجل'])} ${dateLine(String(item.due_on))}` +
      (item.cancelled_at ? ' · ' + t(lang, ['Annulée', 'ملغاة'])
        : overdue ? ' · <strong>' + t(lang, ['En retard', 'متأخرة']) + '</strong>'
        : item.amount_state === 'pending' ? ' · <strong>' +
          t(lang, ['Montant à approuver avant d’ouvrir un droit', 'مبلغ يجب المصادقة عليه قبل فتح أي حق']) + '</strong>'
        : paid > due ? ' · <strong>' + t(lang, ['Trop-perçu à rembourser', 'مبلغ زائد يجب رده']) + '</strong>' : '') + history +
      planLines(lang, data, String(item.id), String(item.due_on), paid);
    if (item.cancelled_at) return line;
    const actions =
      (approve && item.amount_state === 'pending' ? details(t(lang, ['Approuver le montant', 'المصادقة على المبلغ']) + who,
        command(lang, 'receivable.approve-amount', note(lang), ['Approuver', 'مصادقة'], hiddenId)) : '') +
      (approve && !paid && !Number(item.pending) && !Number(item.credited) ? details(t(lang, ['Annuler la créance', 'إلغاء الدين']) + who,
        command(lang, 'receivable.cancel', '', ['Confirmer l’annulation', 'تأكيد الإلغاء'], hiddenId)) : '') +
      (approve && due > 0 ? details(t(lang, ['Accorder un avoir ou une exonération', 'منح إشعار دائن أو إعفاء']) + who, command(lang, 'receivable.credit',
        amount(lang, 'amount', ['Montant (DZD)', 'المبلغ (دج)']) + note(lang), ['Enregistrer l’avoir', 'تسجيل الإشعار'], hiddenId)) : '') +
      (approve && paid < due ? details(t(lang, ['Autoriser un paiement partiel avant confirmation', 'الترخيص بدفع جزئي قبل التأكيد']) + who,
        command(lang, 'receivable.terms', amount(lang, 'amount', ['Montant exigé d’abord (DZD)', 'المبلغ المطلوب أولا (دج)']) + note(lang),
          ['Autoriser', 'ترخيص'], hiddenId)) : '') +
      (record && overdue ? details(t(lang, ['Noter une relance', 'تسجيل تذكير']) + who,
        command(lang, 'receivable.remind', note(lang), ['Enregistrer', 'حفظ'], hiddenId)) : '') +
      (approve && paid < due ? details(t(lang, ['Reporter l’échéance', 'تأجيل الأجل']) + who, command(lang, 'receivable.reschedule',
        input(lang, 'dueOn', ['Nouvelle échéance', 'الأجل الجديد'], 'type="date" required') + note(lang),
        ['Reporter', 'تأجيل'], hiddenId)) : '') +
      (approve && paid < due && advancedRecovery ? details(t(lang, ['Établir un échéancier (Pro)', 'وضع جدول دفع (برو)']) + who,
        command(lang, 'receivable.plan',
          input(lang, 'count', ['Nombre de mensualités', 'عدد الأقساط'], 'type="number" min="2" max="12" value="3" required') +
          input(lang, 'firstDueOn', ['Première échéance', 'أجل القسط الأول'], 'type="date" required') + note(lang),
          ['Établir', 'وضع'], hiddenId)) : '') +
      (record && paid > due ? details(t(lang, ['Demander un remboursement', 'طلب استرداد']) + who, command(lang, 'refund.request',
        input(lang, 'payee', ['Bénéficiaire', 'المستفيد'], 'required maxlength="160"') +
        persons(lang, data, 'payeePersonId', ['Fiche du bénéficiaire', 'بطاقة المستفيد']) +
        amount(lang, 'amount', ['Montant (DZD)', 'المبلغ (دج)']) +
        input(lang, 'proofReference', ['Référence du justificatif', 'مرجع الوثيقة'], 'required maxlength="120"'),
        ['Soumettre', 'إرسال'], hiddenId)) : '');
    return line + actions;
  }));
  const receivableFields = () => amount(lang, 'amount', ['Montant (DZD)', 'المبلغ (دج)']) +
    input(lang, 'dueOn', ['Échéance', 'الأجل'], 'type="date" required') +
    input(lang, 'note', ['Motif si le montant s’écarte du tarif', 'السبب إذا اختلف المبلغ عن التعريفة'], 'maxlength="500"') +
    choices(lang, data, 'receivableAccountId', ['Compte de créance', 'حساب الدين'], 'receivable') +
    choices(lang, data, 'revenueAccountId', ['Compte de produit', 'حساب الإيراد'], 'revenue') +
    optional(lang, 'sectionId', ['Section', 'الفرع'], data.sections);
  const invoicing = data.invoicing.length ? heading(lang, ['Inscriptions acceptées à constater', 'تسجيلات مقبولة يجب إثبات مبلغها']) +
    list(lang, data.invoicing.map((item) => {
      const about = esc(`${item.name} · ${lang === 'ar' ? item.title_ar : item.title_fr}`);
      return about + (record ? details(t(lang, ['Constater le montant dû', 'إثبات المبلغ المستحق']) + ' · ' + about,
        command(lang, 'application.invoice', receivableFields(), ['Constater', 'إثبات'], hidden('applicationId', String(item.id)))) : '');
    })) : '';
  const warnings = [
    ...data.funds.filter((item) => Number(item.balance) < 0).map((item) =>
      t(lang, ['Fonds en déficit', 'صندوق في عجز']) + ' : ' + esc(String(item.label)) + ' · ' + money(item.balance)),
    ...data.alerts.map((item) => t(lang, ['Situation à régulariser', 'وضعية تحتاج تسوية']) + ' : ' +
      esc(`${item.name} · ${item.label}`) + ' · ' + word(lang, item.state)),
  ];
  const alertList = warnings.length
    ? '<div class="notice" role="status">' + heading(lang, ['Alertes', 'تنبيهات']) + list(lang, warnings) + '</div>' : '';
  const receivableForm = record ? details(t(lang, ['Constater une créance', 'إثبات دين']), command(lang, 'receivable.create',
    select(lang, 'personId', ['Débiteur', 'المدين'], data.persons.map((item) => ({ id: String(item.id), label: String(item.label) }))) +
    select(lang, 'kind', ['Nature', 'الطبيعة'], ['contribution', 'membership', 'activity', 'training', 'stage', 'grade-exam',
      'service', 'other'].map((id) => ({ id, label: word(lang, id) }))) +
    input(lang, 'label', ['Libellé', 'البيان'], 'required maxlength="160"') + receivableFields(),
    ['Constater la créance', 'إثبات الدين'])) : '';
  const common = () => input(lang, 'payer', ['Payeur ou origine des fonds', 'الدافع أو مصدر الأموال'], 'required maxlength="160"') +
    persons(lang, data, 'payerPersonId', ['Fiche du payeur', 'بطاقة الدافع']) +
    select(lang, 'method', ['Moyen', 'الوسيلة'], ['transfer', 'ccp', 'cheque'].map((id) => ({ id, label: word(lang, id) }))) +
    input(lang, 'externalReference', ['Référence bancaire', 'المرجع البنكي'], 'required maxlength="80" dir="ltr"') +
    input(lang, 'receivedOn', ['Date de réception', 'تاريخ الاستلام'], 'type="date" required') +
    choices(lang, data, 'bankAccountId', ['Compte bancaire', 'الحساب البنكي'], 'bank');
  const due = open.filter((item) => Number(item.due) > Number(item.paid) + Number(item.pending));
  const paymentForms = record ? (due.length ? details(t(lang, ['Déclarer un règlement de créances', 'التصريح بتسديد ديون']),
    command(lang, 'payment.declare', common() + '<fieldset><legend>' + t(lang, ['Répartition', 'التوزيع']) + '</legend>' +
      due.slice(0, 50).map((item) => amount(lang, 'pay_' + item.id,
        [esc(`${item.name} · ${item.label}`), esc(`${item.name} · ${item.label}`)], false)).join('') + '</fieldset>',
    ['Déclarer le règlement', 'التصريح بالتسديد'])) : '') +
    details(t(lang, ['Déclarer un don, une subvention ou un autre produit', 'التصريح بهبة أو إعانة أو إيراد آخر']),
      command(lang, 'payment.declare', common() + amount(lang, 'amount', ['Montant (DZD)', 'المبلغ (دج)']) +
        choices(lang, data, 'revenueAccountId', ['Compte de produit', 'حساب الإيراد'], 'revenue') +
        optional(lang, 'fundId', ['Fonds affecté', 'أموال مخصصة'], data.funds), ['Déclarer le produit', 'التصريح بالإيراد'])) : '';
  const payments = list(lang, data.payments.map((item) => {
    const hiddenId = hidden('paymentId', String(item.id));
    const who = ' · ' + esc(String(item.payer));
    return `${esc(String(item.payer))} · ${money(item.amount)} · ${word(lang, item.method)} <bdi dir="ltr">${esc(String(item.external_reference))}</bdi>
      · ${dateLine(String(item.received_on))} · ${word(lang, item.state)}` +
      (['reconciled', 'reversed'].includes(String(item.state))
        ? ` · <a href="/finance/receipt/${esc(String(item.id))}?lang=${lang}">${t(lang, ['Reçu', 'وصل'])}<span class="sr-only">${who}</span></a>`
        : '') + proofs(lang, data, String(item.id), esc(String(item.payer))) +
      (approve && item.state === 'declared' ? details(t(lang, ['Contrôler', 'مراقبة']) + who,
        command(lang, 'payment.reconcile', '', ['Rapprocher avec le relevé', 'مطابقة مع الكشف'], hiddenId) +
        command(lang, 'payment.reject', '', ['Rejeter', 'رفض'], hiddenId)) : '') +
      (approve && item.state === 'reconciled' ? details(t(lang, ['Contrepasser', 'قيد عكسي']) + who,
        command(lang, 'payment.reverse', '', ['Confirmer la contrepassation', 'تأكيد القيد العكسي'], hiddenId)) : '');
  }));
  const expenses = list(lang, data.expenses.map((item) => {
    const hiddenId = hidden('expenseId', String(item.id));
    const who = ' · ' + esc(String(item.label));
    return `${esc(`${item.label} · ${item.payee}`)} · ${money(item.amount)} · ${word(lang, item.state)} · <bdi>${esc(String(item.proof_reference))}</bdi>` +
      proofs(lang, data, String(item.id), esc(`${item.label} · ${item.payee}`)) +
      (approve && item.state === 'requested' ? details(t(lang, ['Autoriser ou refuser', 'ترخيص أو رفض']) + who,
        command(lang, 'expense.approve', '', ['Autoriser', 'ترخيص'], hiddenId) +
        command(lang, 'expense.reject', '', ['Refuser', 'رفض'], hiddenId)) : '') +
      (record && item.state === 'approved' ? details(t(lang, ['Payer', 'دفع']) + who,
        command(lang, 'expense.pay', choices(lang, data, 'bankAccountId', ['Compte bancaire', 'الحساب البنكي'], 'bank') +
          input(lang, 'paidOn', ['Date du paiement', 'تاريخ الدفع'], 'type="date" required'),
        ['Enregistrer le paiement', 'تسجيل الدفع'], hiddenId)) : '') +
      (approve && item.state === 'paid' ? details(t(lang, ['Contrepasser le paiement', 'إلغاء الدفع بقيد عكسي']) + who,
        command(lang, 'expense.reverse', '', ['Confirmer la contrepassation', 'تأكيد القيد العكسي'], hiddenId)) : '');
  }));
  const expenseForm = record ? details(t(lang, ['Demander une dépense', 'طلب نفقة']), command(lang, 'expense.request',
    input(lang, 'label', ['Objet', 'الموضوع'], 'required maxlength="160"') +
    input(lang, 'payee', ['Bénéficiaire', 'المستفيد'], 'required maxlength="160"') +
    persons(lang, data, 'payeePersonId', ['Fiche du bénéficiaire', 'بطاقة المستفيد']) + amount(lang, 'amount', ['Montant (DZD)', 'المبلغ (دج)']) +
    choices(lang, data, 'expenseAccountId', ['Compte de charge', 'حساب العبء'], 'expense') +
    optional(lang, 'sectionId', ['Section', 'الفرع'], data.sections) + optional(lang, 'fundId', ['Fonds affecté', 'أموال مخصصة'], data.funds) +
    optional(lang, 'offerId', ['Activité', 'النشاط'], data.offers) + (data.club
      ? optional(lang, 'nature', ['Nature (obligatoire sur une subvention publique)', 'الطبيعة (إلزامية على إعانة عمومية)'],
        Object.entries(natureNames).map(([id, label]) => ({ id, label: t(lang, label) })) as unknown as typeof data.funds) +
        input(lang, 'natureNote', ['Contrôle effectué pour une prime, une indemnité ou un cas particulier', 'المراقبة المنجزة لمنحة أو تعويض أو حالة خاصة'], 'maxlength="300"')
      : '') +
    input(lang, 'proofReference', ['Référence du justificatif', 'مرجع الوثيقة'], 'required maxlength="120"'), ['Soumettre', 'إرسال'])) : '';
  const setup = (record ? details(t(lang, ['Plan comptable de départ (provisoire)', 'مخطط محاسبي أولي (مؤقت)']),
    '<p>' + t(lang, ['Modèle selon les classes du système comptable financier, à confirmer par le comptable. Seuls les numéros absents sont ajoutés.',
      'نموذج حسب أصناف النظام المحاسبي المالي، يؤكده المحاسب. تضاف الأرقام الناقصة فقط.']) + '</p>' +
    command(lang, 'chart.load', '', ['Ajouter les comptes du modèle', 'إضافة حسابات النموذج'], hidden('model', 'SCF-ASSOCIATION-PROVISOIRE-1'))) +
    details(t(lang, ['Ajouter un compte', 'إضافة حساب']), command(lang, 'account.create',
    input(lang, 'code', ['Numéro du plan comptable', 'رقم الحساب'], 'required inputmode="numeric" maxlength="20" dir="ltr"') +
    input(lang, 'label', ['Intitulé', 'التسمية'], 'required maxlength="160"') +
    select(lang, 'kind', ['Usage', 'الاستعمال'], ['bank', 'receivable', 'revenue', 'expense', 'other'].map((id) => ({ id, label: word(lang, id) }))),
    ['Créer le compte', 'إنشاء الحساب'])) +
    details(t(lang, ['Ajouter un fonds affecté', 'إضافة أموال مخصصة']), command(lang, 'fund.create',
      input(lang, 'label', ['Nom du fonds', 'اسم الصندوق'], 'required maxlength="160"') +
      input(lang, 'restriction', ['Destination imposée', 'وجهة التخصيص'], 'required maxlength="500"'), ['Créer le fonds', 'إنشاء الصندوق'])) : '') +
    (approve ? details(t(lang, ['Ouvrir un exercice', 'فتح سنة مالية']), command(lang, 'exercise.open',
      input(lang, 'startsOn', ['Début', 'البداية'], 'type="date" required') +
      input(lang, 'endsOn', ['Fin', 'النهاية'], 'type="date" required'), ['Ouvrir', 'فتح'])) : '');
  const exercises = list(lang, data.exercises.map((item) => dateLine(String(item.starts_on)) + ' – ' + dateLine(String(item.ends_on)) +
    ' · ' + (item.closed_at ? t(lang, ['Clôturé', 'مقفلة']) : t(lang, ['Ouvert', 'مفتوحة'])) +
    (data.club ? ` · <a href="/finance/club/${esc(String(item.id))}?lang=${lang}">${t(lang, ['Dossier du club', 'ملف النادي'])}</a>` : '') +
    (approve && !item.closed_at && String(item.ends_on) < data.today ? details(t(lang, ['Clôturer', 'إقفال']),
      command(lang, 'exercise.close', '', ['Confirmer la clôture', 'تأكيد الإقفال'], hidden('exerciseId', String(item.id)))) : '')));
  const entryLine = (index: number) => '<fieldset><legend>' + t(lang, ['Ligne', 'سطر']) + ' ' + (index + 1) + '</legend>' +
    select(lang, `line${index}_accountId`, ['Compte', 'الحساب'], data.accounts.filter((item) => item.kind !== 'receivable')
      .map((item) => ({ id: String(item.id), label: item.code + ' · ' + item.label }))) +
    optional(lang, `line${index}_sectionId`, ['Section', 'الفرع'], data.sections) +
    amount(lang, `line${index}_debit`, ['Débit', 'مدين'], false) + amount(lang, `line${index}_credit`, ['Crédit', 'دائن'], false) +
    '</fieldset>';
  const manualForm = record ? details(t(lang, ['Proposer une écriture manuelle', 'اقتراح قيد يدوي']), command(lang, 'entry.request',
    select(lang, 'kind', ['Nature', 'الطبيعة'], manualKinds.map((id) => ({ id, label: word(lang, id) }))) +
    input(lang, 'entryDate', ['Date', 'التاريخ'], 'type="date" required') +
    input(lang, 'label', ['Libellé', 'البيان'], 'required maxlength="160"') +
    input(lang, 'justification', ['Justification', 'التبرير'], 'required maxlength="500"') +
    input(lang, 'proofReference', ['Référence de la pièce', 'مرجع الوثيقة'], 'required maxlength="120"') +
    input(lang, 'statementReference', ['Référence du relevé bancaire (frais, intérêts)', 'مرجع الكشف البنكي (مصاريف، فوائد)'], 'maxlength="120"') +
    [0, 1, 2, 3].map(entryLine).join(''), ['Soumettre à validation', 'إرسال للمصادقة'])) : '';
  const manual = list(lang, data.manual.map((item) => {
    const hiddenId = hidden('manualId', String(item.id));
    const about = esc(String(item.label));
    return `${about} · ${word(lang, item.kind)} · ${dateLine(String(item.entry_date))} · ${word(lang, item.state)} · ` +
      `<bdi>${esc(String(item.justification))}</bdi> · <bdi>${esc(String(item.proof_reference))}</bdi>` +
      proofs(lang, data, String(item.id), about) +
      (approve && item.state === 'requested' ? details(t(lang, ['Valider ou refuser', 'مصادقة أو رفض']) + ' · ' + about,
        command(lang, 'entry.approve', '', ['Valider', 'مصادقة'], hiddenId) +
        command(lang, 'entry.reject', '', ['Refuser', 'رفض'], hiddenId)) : '');
  }));
  const covers = list(lang, data.covers.map((item) => {
    const about = esc(String(item.label));
    return `${about} · ${money(item.amount)} · ${word(lang, item.state)} · <bdi>${esc(String(item.reason))}</bdi>` +
      proofs(lang, data, String(item.id), about) +
      (approve && item.state === 'requested' ? details(t(lang, ['Décider', 'البت']) + ' · ' + about,
        command(lang, 'fund.cover.approve', '', ['Approuver', 'مصادقة'], hidden('transferId', String(item.id))) +
        command(lang, 'fund.cover.reject', '', ['Refuser', 'رفض'], hidden('transferId', String(item.id)))) : '');
  }));
  const coverForms = record ? data.funds.filter((item) => Number(item.balance) < 0).map((item) =>
    details(t(lang, ['Proposer une régularisation', 'اقتراح تسوية']) + ' · ' + esc(String(item.label)), command(lang,
      'fund.cover.request', choices(lang, data, 'bankAccountId', ['Compte bancaire', 'الحساب البنكي'], 'bank') +
      amount(lang, 'amount', ['Montant pris sur les ressources non affectées (DZD)', 'المبلغ من الموارد غير المخصصة (دج)']) +
      input(lang, 'reason', ['Motif et décision', 'السبب والقرار'], 'required maxlength="500"'), ['Soumettre', 'إرسال'],
      hidden('fundId', String(item.id))))).join('') : '';
  const budgets = table(lang, ['Budget', 'الميزانية'],
    [['Compte', 'الحساب'], ['Section', 'الفرع'], ['Prévu', 'المقدر'], ['Engagé', 'الملتزم'], ['Réalisé', 'المنجز'], ['État', 'الحالة']],
    data.budgets.map((item) => [esc(`${item.code} · ${item.label}`) + ' · ' + dateLine(String(item.starts_on)),
      esc(String(item.section ?? '—')), money(item.amount), money(item.engaged), money(item.spent), word(lang, item.state) +
      (approve && item.state === 'proposed' ? details(t(lang, ['Décider', 'البت']) + ' · ' + esc(String(item.code)),
        command(lang, 'budget.approve', '', ['Approuver', 'مصادقة'], hidden('budgetId', String(item.id))) +
        command(lang, 'budget.reject', '', ['Refuser', 'رفض'], hidden('budgetId', String(item.id)))) : '')]));
  const openExercises = data.exercises.filter((item) => !item.closed_at);
  const budgetForm = record && openExercises.length ? details(t(lang, ['Proposer une ligne de budget', 'اقتراح بند ميزانية']),
    command(lang, 'budget.propose', select(lang, 'exerciseId', ['Exercice', 'السنة المالية'], openExercises.map((item) =>
      ({ id: String(item.id), label: `${item.starts_on} – ${item.ends_on}` }))) +
      choices(lang, data, 'expenseAccountId', ['Compte de charge', 'حساب العبء'], 'expense') +
      optional(lang, 'sectionId', ['Section', 'الفرع'], data.sections) + amount(lang, 'amount', ['Montant (DZD)', 'المبلغ (دج)']),
    ['Proposer', 'اقتراح'])) : '';
  const journal = table(lang, ['Journal (200 dernières écritures)', 'اليومية (آخر 200 قيد)'],
    [['N°', 'رقم'], ['Date', 'التاريخ'], ['Journal', 'اليومية'], ['Libellé', 'البيان'], ['Montant', 'المبلغ']],
    data.journal.map((item) => [String(item.number), dateLine(String(item.entry_date)), word(lang, item.journal),
      esc(String(item.label)) + (approve && !item.reverses_id && item.journal !== 'sales' && item.journal !== 'purchases' &&
        !data.journal.some((other) => other.reverses_id === item.id) && item.manual
        ? details(t(lang, ['Contrepasser', 'قيد عكسي']) + ' · ' + esc(`${item.number}`),
          command(lang, 'entry.reverse', '', ['Confirmer la contrepassation', 'تأكيد القيد العكسي'], hidden('entryId', String(item.id))))
        : ''), money(item.total)]));
  const reports = table(lang, ['Résultat par exercice (indicatif)', 'نتيجة السنة المالية (إرشادية)'],
    [['Exercice', 'السنة المالية'], ['Produits', 'الإيرادات'], ['Charges', 'الأعباء'], ['Résultat', 'النتيجة']],
    data.results.map((item) => [dateLine(String(item.starts_on)) + ' – ' + dateLine(String(item.ends_on)), money(item.revenue),
      money(item.expense), money(Number(item.revenue) - Number(item.expense))])) +
    table(lang, ['Balance des comptes', 'ميزان الحسابات'],
    [['Compte', 'الحساب'], ['Débit', 'مدين'], ['Crédit', 'دائن'], ['Solde', 'الرصيد']],
    data.trial.map((item) => [esc(`${item.code} · ${item.label}`), money(item.debit), money(item.credit),
      money(Number(item.debit) - Number(item.credit))])) +
    table(lang, ['Résultat par section', 'النتيجة حسب الفرع'], [['Section', 'الفرع'], ['Produits', 'الإيرادات'], ['Charges', 'الأعباء']],
      data.analytic.map((item) => [esc(String(item.label)), money(item.revenue), money(item.expense)])) +
    table(lang, ['Fonds affectés', 'الأموال المخصصة'], [['Fonds', 'الصندوق'], ['Destination', 'التخصيص'], ['Disponible', 'المتاح']],
      data.funds.map((item) => [esc(String(item.label)), esc(String(item.restriction_text)), money(item.balance)]));
  const statementLinks = list(lang, data.exercises.map((item) => `<a href="/finance/statements/${esc(String(item.id))}?lang=${lang}">` +
    `${t(lang, ['États détaillés', 'القوائم المفصلة'])} ${dateLine(String(item.starts_on))} – ${dateLine(String(item.ends_on))}</a>`));
  const about = (item: Data['tariffs'][number]) => item.title_fr
    ? '<bdi>' + esc(String(lang === 'ar' ? item.title_ar : item.title_fr)) + '</bdi>' : word(lang, item.kind);
  const rates: Record<string, Text> = {
    member: ['Adhérents', 'المنخرطون'], external: ['Personnes extérieures', 'غير المنخرطين'],
  };
  const tariffs = table(lang, ['Tarifs', 'التعريفات'], [['Objet', 'الموضوع'], ['Montant', 'المبلغ'], ['État', 'الحالة']],
    data.tariffs.map((item) => [about(item) + (rates[String(item.participant_rate)]
      ? ' · ' + t(lang, rates[String(item.participant_rate)]!) : ''), money(item.amount), word(lang, item.state) +
      (approve && item.state === 'proposed' ? details(t(lang, ['Décider', 'البت']) + ' · ' + about(item),
        (activityRegistration || item.participant_rate === 'standard'
          ? command(lang, 'tariff.approve', '', ['Approuver', 'مصادقة'], hidden('tariffId', String(item.id))) : '') +
        command(lang, 'tariff.reject', '', ['Refuser', 'رفض'], hidden('tariffId', String(item.id)))) : '')]));
  const tariffForm = record ? details(t(lang, ['Proposer un tarif', 'اقتراح تعريفة']), command(lang, 'tariff.propose',
    select(lang, 'kind', ['Nature', 'الطبيعة'], ['membership', 'activity', 'training', 'stage', 'grade-exam', 'contribution',
      'service', 'other'].map((id) => ({ id, label: word(lang, id) }))) +
    optional(lang, 'offerId', ['Campagne précise (remplace la nature)', 'حملة محددة (تعوض الطبيعة)'], data.offers) +
    (activityRegistration ? select(lang, 'participantRate', ['Public de la campagne (facultatif)', 'جمهور الحملة (اختياري)'],
      [{ id: '', label: t(lang, ['Tarif standard', 'التعريفة العادية']) },
        ...Object.entries(rates).map(([id, label]) => ({ id, label: t(lang, label) }))]) : '') +
    amount(lang, 'amount', ['Montant (DZD)', 'المبلغ (دج)']), ['Proposer', 'اقتراح'])) : '';
  return page(lang, ['Finances', 'المالية'], sections(lang, (error && statementErrors[error]
    ? `<p class="error" role="alert">${t(lang, statementErrors[error]!)}</p>` : notice(lang, error)) +
    `<p><a href="/finance/mine?lang=${lang}">${t(lang, ['Mes créances', 'ديوني'])}</a></p><p>` +
    t(lang, ['Aucun encaissement en espèces ni en ligne. Un règlement n’est acquis qu’après rapprochement par une autre personne. Le plan de comptes et la fiscalité restent à valider par un professionnel.',
      'لا قبض نقدي ولا دفع إلكتروني. لا يعتبر التسديد نهائياً إلا بعد مطابقته من شخص آخر. يبقى المخطط المحاسبي والجباية للتحقق من طرف مختص.']) + '</p>' +
    (data.exercises.length ? '' : '<p class="notice">' + t(lang, ['Aucun exercice comptable n’est ouvert. Commencez par la rubrique « Comptes et exercices » : les comptes, puis l’année.',
      'لا توجد سنة مالية مفتوحة. ابدأوا بقسم «الحسابات والسنوات المالية»: الحسابات ثم السنة.']) + '</p>') +
    alertList + invoicing + heading(lang, ['Créances', 'الديون'], ['Les sommes que les membres et les tiers doivent à l’organisation.', 'المبالغ المستحقة للمنظمة على المنخرطين والغير.']) +
    (advancedRecovery ? `<p><a href="/finance/recovery?lang=${lang}">${t(lang, ['Tableau de recouvrement Pro', 'لوحة تحصيل الديون برو'])}</a> · <a href="/finance/cash?lang=${lang}">${t(lang,
      ['Trésorerie prévisible et rapprochement assisté', 'الخزينة المتوقعة والمطابقة المساعدة'])}</a></p>` +
      (record ? campaignForm(lang) : '') + reminderRules(lang, data, data.rights.approve) :
      `<p>🔒 ${t(lang, ['Pro : tableau de recouvrement par nature et ancienneté', 'برو: لوحة تحصيل الديون حسب النوع والمدة'])}</p>`) + debts + receivableForm +
    heading(lang, ['Tarifs', 'التعريفات'], ['Le prix de chaque cotisation ou inscription.', 'سعر كل اشتراك أو تسجيل.']) + tariffs + tariffForm +
    heading(lang, ['Règlements et produits', 'التسديدات والإيرادات'], ['L’argent reçu : à enregistrer, puis à faire confirmer par une autre personne.', 'الأموال المستلمة: تسجل ثم يؤكدها شخص آخر.']) + payments + paymentForms + statementSection(lang, data) +
    heading(lang, ['Dépenses', 'النفقات'], ['L’argent à payer : demande, approbation, puis paiement.', 'الأموال الواجب دفعها: طلب ثم مصادقة ثم دفع.']) + expenses + expenseForm +
    heading(lang, ['Fonds affectés', 'الأموال المخصصة'], ['L’argent réservé à un usage précis, qui ne sert à rien d’autre.', 'أموال محجوزة لغرض محدد ولا تصرف في غيره.']) + covers + coverForms +
    heading(lang, ['Origine des ressources', 'مصدر الموارد'], ['Les subventions, dons et conventions, avec leurs pièces.', 'الإعانات والتبرعات والاتفاقيات مع وثائقها.']) + fundingSection(lang, data, record) +
    heading(lang, ['Budget', 'الميزانية'], ['Ce qui est prévu pour l’année, comparé à ce qui est réalisé.', 'المتوقع للسنة مقارنة بالمنجز.']) + budgets + budgetForm +
    heading(lang, ['Écritures manuelles', 'القيود اليدوية'], ['Corrections et opérations que les autres rubriques ne couvrent pas.', 'التصحيحات والعمليات التي لا تغطيها الأقسام الأخرى.']) + manual + manualForm +
    heading(lang, ['Comptes et exercices', 'الحسابات والسنوات المالية'], ['À préparer en premier : les comptes et l’année comptable.', 'يحضر أولاً: الحسابات والسنة المالية.']) + exercises + setup +
    heading(lang, ['États', 'القوائم'], ['Les documents de fin d’année et le journal des opérations.', 'وثائق نهاية السنة ويومية العمليات.']) + statementLinks + reports + journal), recette, '/finance');
}

export function myAccountPage(lang: Language, recette: boolean, data: Awaited<ReturnType<typeof myAccount>>) {
  const content = data.map((person) => `<section class="panel"><h2>${esc(person.name)}</h2>` + list(lang, person.debts.map((item) =>
    `${esc(String(item.label))} · ${money(item.due)} · ${t(lang, ['réglé', 'مسدد'])} ${money(item.paid)}` +
    (Number(item.pending) ? ` · ${t(lang, ['en cours de contrôle', 'قيد المراقبة'])} ${money(item.pending)}` : '') +
    ` · ${t(lang, ['échéance', 'الأجل'])} ${dateLine(String(item.due_on))}`)) +
    (person.receipts.length ? '<h3>' + t(lang, ['Reçus', 'الوصولات']) + '</h3>' + list(lang, person.receipts.map((item) =>
      `<a href="/finance/receipt/${esc(String(item.id))}?lang=${lang}">${t(lang, ['Reçu du', 'وصل بتاريخ'])} ${dateLine(String(item.received_on))}` +
      `<span class="sr-only"> · ${esc(person.name)}</span></a> · ${word(lang, item.state)}`)) : '') + '</section>').join('');
  return page(lang, ['Mes créances', 'ديوني'], content +
    `<p><a href="/identity?lang=${lang}">${t(lang, ['Retour à mon dossier', 'العودة إلى ملفي'])}</a></p>`, recette, '/finance/mine');
}

export function receiptPage(lang: Language, recette: boolean, data: Awaited<ReturnType<typeof receipt>>) {
  const values = data as unknown as Record<string, unknown>;
  const exact = (amount: bigint) => `<bdi dir="ltr">${dinarsBigInt(amount)}</bdi>`;
  return page(lang, ['Reçu de règlement', 'وصل تسديد'], '<section class="panel">' +
    `<p><strong>${esc(String(values.legal_name))}</strong></p>` +
    `<p>${t(lang, ['Pièce comptable', 'سند محاسبي'])} <bdi dir="ltr">${esc(String(values.starts_on).slice(0, 4))}-${esc(String(values.number))}</bdi> · ` +
    `${dateLine(String(values.received_on))} · ${word(lang, values.method)}${data.scoped ? '' : ' <bdi dir="ltr">' + esc(String(values.external_reference)) + '</bdi>'}</p>` +
    (data.scoped ? '<p>' + t(lang, ['Copie limitée aux bénéficiaires autorisés.', 'نسخة محدودة للمستفيدين المصرح بهم.']) + '</p>' :
      `<p>${t(lang, ['Reçu de', 'استلم من'])} <bdi>${esc(String(values.payer))}</bdi></p>`) +
    '<p><strong>' + exact(data.total) + '</strong></p>' +
    list(lang, data.lines.map((line) => `${esc(`${line.name} · ${line.label}`)} · ${exact(BigInt(String(line.amount)))}`)) +
    (values.state === 'reversed' ? '<p><strong>' + t(lang, ['Règlement contrepassé : ce reçu n’a plus d’effet.',
      'ألغي التسديد بقيد عكسي: هذا الوصل بلا أثر.']) + '</strong></p>' : '') +
    '<p>' + t(lang, ['Ce document atteste un règlement rapproché. Ce n’est ni une facture ni un document fiscal.',
      'يثبت هذا المستند تسديدا تمت مطابقته. وهو ليس فاتورة ولا وثيقة جبائية.']) + '</p></section>' +
    '<button type="button" data-print>' + t(lang, ['Imprimer / enregistrer en PDF', 'طباعة / حفظ PDF']) + '</button>' +
    '<script src="/cards/camera.js" defer></script>', recette, '/finance/mine');
}
function note(lang: Language) {
  return input(lang, 'note', ['Motif', 'السبب'], 'required maxlength="500"');
}

// Executive decree 15-74, statute article 34: the treasurer signs the accounts with the president. The page only leaves
// room for the handwritten signatures: it does not stand for them.
const signatures = (lang: Language) => heading(lang, ['Signatures (décret 15-74, art. 34)', 'التوقيعات (المرسوم 15-74، المادة 34)']) +
  [['Le président du club', 'رئيس النادي'], ['Le trésorier', 'أمين المال']].map(([fr, ar]) =>
    `<p>${t(lang, [fr!, ar!])} : ${t(lang, ['nom, date et signature manuscrite', 'الاسم والتاريخ والتوقيع بخط اليد'])} ………………………………</p>`).join('');


export function projectionPage(lang: Language, recette: boolean, data: Awaited<ReturnType<typeof financeProjection>>) {
  const id = esc(String(data.period.id));
  const exact = (amount: bigint) => `<bdi dir="ltr">${dinarsBigInt(amount)}</bdi>`;
  const integer = (value: unknown) => BigInt(String(value ?? 0));
  const range = (period: typeof data.period) => dateLine(String(period.starts_on)) + ' – ' + dateLine(String(period.ends_on));
  const form = action(lang, '/finance/statements/' + id + '/projection',
    field(lang, 'additionalRevenue', ['Produits supplémentaires hypothétiques (DZD)', 'إيرادات إضافية افتراضية (دج)'],
      `inputmode="decimal" dir="ltr" maxlength="13" required value="${esc(data.scenario.additionalRevenue)}"`) +
    field(lang, 'additionalExpense', ['Charges supplémentaires hypothétiques (DZD)', 'أعباء إضافية افتراضية (دج)'],
      `inputmode="decimal" dir="ltr" maxlength="13" required value="${esc(data.scenario.additionalExpense)}"`) +
    button(lang, ['Calculer le scénario', 'حساب السيناريو']));
  const amounts = table(lang, ['Comparaison du réalisé comptable et du scénario', 'مقارنة المحاسبة الفعلية والسيناريو'],
    [['Indicateur', 'المؤشر'], ['Comptabilisé', 'مقيد محاسبياً'], ['Hypothèse', 'افتراض']],
    [[t(lang, ['Produits', 'الإيرادات']), exact(data.actualRevenue), exact(data.projectedRevenue)],
      [t(lang, ['Charges', 'الأعباء']), exact(data.actualExpense), exact(data.projectedExpense)],
      [t(lang, ['Résultat', 'النتيجة']), exact(data.actualRevenue - data.actualExpense), exact(data.projectedResult)]]);
  const budgets = table(lang, ['Enveloppes approuvées et charges comptabilisées', 'الأغلفة المصادق عليها والأعباء المقيدة محاسبياً'],
    [['Compte', 'الحساب'], ['Section', 'القسم'], ['Enveloppe', 'الغلاف'], ['Charges comptabilisées', 'الأعباء المقيدة'], ['Écart indicatif', 'الفرق الاسترشادي']],
    data.budget.map((item) => [esc(String(item.code) + ' · ' + String(item.label)), item.section ? esc(String(item.section)) :
      t(lang, ['Sans section', 'بدون قسم']), exact(integer(item.envelope)), exact(integer(item.booked)),
      exact(integer(item.envelope) - integer(item.booked))]));
  const history = table(lang, ['Comparaison des exercices comptables', 'مقارنة السنوات المالية'],
    [['Exercice', 'السنة المالية'], ['Produits', 'الإيرادات'], ['Charges', 'الأعباء'], ['Résultat', 'النتيجة']],
    data.periods.map((item) => [
      `<a href="/finance/statements/${esc(String(item.id))}/projection?lang=${lang}">${range(item)}</a> · ` +
      (item.closed_at ? t(lang, ['clos', 'مغلقة']) : t(lang, ['ouvert', 'مفتوحة'])),
      exact(integer(item.revenue)), exact(integer(item.expense)), exact(integer(item.revenue) - integer(item.expense))]));
  return page(lang, ['Scénarios financiers Pro', 'السيناريوهات المالية برو'], '<section class="panel"><p>' + range(data.period) +
    ' · ' + (data.period.closed_at ? t(lang, ['Exercice clos', 'سنة مالية مغلقة']) : t(lang, ['Exercice ouvert', 'سنة مالية مفتوحة'])) + '</p><p>' +
    t(lang, ['Simulation non enregistrée, fondée sur les produits et charges des écritures de cet exercice. Les montants ajoutés sont des hypothèses, pas des encaissements ni des dépenses réelles. Aucun engagement, paiement ou écriture n’est modifié.',
      'محاكاة غير محفوظة تعتمد على إيرادات وأعباء القيود المحاسبية لهذه السنة. المبالغ المضافة افتراضية وليست مقبوضات أو نفقات فعلية. لا يتم تعديل أي التزام أو تسديد أو قيد محاسبي.']) +
    '</p>' + form + amounts + '</section><section class="panel">' + '<p>' +
    t(lang, ['L’écart entre l’enveloppe et les charges comptabilisées sert à l’analyse. Il ne tient pas lieu de solde d’autorisation, lequel inclut notamment les dépenses engagées non payées. Des charges peuvent ne pas avoir d’enveloppe.',
      'الفرق بين الغلاف والأعباء المقيدة يستعمل للتحليل فقط. ولا يمثل رصيد الترخيص الذي يشمل خاصة النفقات الملتزم بها وغير المدفوعة. قد توجد أعباء بدون غلاف.']) +
    '</p>' + budgets + '</section><section class="panel">' + history +
    `<p><a href="/finance/statements/${id}?lang=${lang}">${t(lang, ['Retour aux états de l’exercice', 'العودة إلى قوائم السنة المالية'])}</a></p></section>`, recette, '/finance');
}

export function statementsPage(lang: Language, recette: boolean, data: Awaited<ReturnType<typeof statements>>, advancedProjection = false) {
  const net = (item: (typeof data.balance)[number]) => Number(item.debit) - Number(item.credit);
  const inClass = (classes: string) => data.balance.filter((item) => classes.includes(String(item.code)[0]!));
  const sum = (items: typeof data.balance) => items.reduce((total, item) => total + net(item), 0);
  const statement = (caption: Text, items: typeof data.balance, sign: number) => table(lang, caption,
    [['Compte', 'الحساب'], ['Montant', 'المبلغ']],
    items.map((item) => [esc(`${item.code} · ${item.label}`), money(sign * net(item))]));
  const position = inClass('12345');
  const assets = position.filter((item) => net(item) >= 0);
  const liabilities = position.filter((item) => net(item) < 0);
  const result = -sum(inClass('67'));
  const total = (label: Text, value: number) => `<p><strong>${t(lang, label)} : ${money(value)}</strong></p>`;
  const late = (due: string) => Math.round((Date.parse(data.today) - Date.parse(due)) / 86_400_000);
  const age = (days: number) => days > 90 ? t(lang, ['plus de 90 jours', 'أكثر من 90 يوماً'])
    : days > 30 ? t(lang, ['31 à 90 jours', 'من 31 إلى 90 يوماً']) : t(lang, ['30 jours au plus', '30 يوماً على الأكثر']);
  const general = table(lang, ['Grand livre', 'دفتر الأستاذ'],
    [['Compte', 'الحساب'], ['Date', 'التاريخ'], ['N°', 'رقم'], ['Libellé', 'البيان'], ['Pièce', 'الوثيقة'], ['Débit', 'مدين'],
      ['Crédit', 'دائن']],
    data.lines.map((item) => [esc(String(item.code)), dateLine(String(item.entry_date)), String(item.number),
      esc(String(item.title)), esc(String(item.reference)), money(item.debit), money(item.credit)]));
  const id = esc(String(data.period.id));
  const analytic = ([
    ['section', ['Analytique par section', 'المحاسبة التحليلية حسب الفرع'], ['Sans section', 'بدون فرع']],
    ['activity', ['Analytique par activité', 'المحاسبة التحليلية حسب النشاط'], ['Sans activité', 'بدون نشاط']],
    ['funding', ['Analytique par financement', 'المحاسبة التحليلية حسب التمويل'], ['Ressources non affectées', 'موارد غير مخصصة']],
  ] as const).map(([key, caption, none]) => {
    const group = data.analytic[key];
    const add = (side: 'revenue' | 'expense') => group.reduce((total, item) => total + Number(item[side]), 0);
    return table(lang, [...caption], [['Rubrique', 'البند'], ['Produits', 'الإيرادات'], ['Charges', 'الأعباء'], ['Résultat', 'النتيجة']],
      [...group.map((item) => [item.label === null ? t(lang, [...none]) : '<bdi>' + esc(String(lang === 'ar' ? item.label_ar : item.label)) + '</bdi>',
        money(item.revenue), money(item.expense), money(Number(item.revenue) - Number(item.expense))]),
      [t(lang, ['Total consolidé', 'المجموع الموحد']), money(add('revenue')), money(add('expense')),
        money(add('revenue') - add('expense'))]]);
  }).join('');
  return page(lang, ['États de l’exercice', 'قوائم السنة المالية'],
    `<p>${dateLine(String(data.period.starts_on))} – ${dateLine(String(data.period.ends_on))} · ` +
    (data.period.closed_at ? t(lang, ['clos', 'مغلقة']) : t(lang, ['ouvert, provisoire', 'مفتوحة، مؤقتة'])) + '</p><p>' +
    t(lang, ['Présentation de travail tirée des écritures. Elle n’est ni certifiée ni signée, et le format légal des états reste à valider par le commissaire aux comptes.',
      'عرض عمل مستخرج من القيود. غير مصادق عليه وغير موقع، ويبقى الشكل القانوني للقوائم للتحقق من طرف محافظ الحسابات.']) +
    `</p><p><a href="/finance/statements/${id}/ledger.csv">${t(lang, ['Télécharger le grand livre (CSV)', 'تنزيل دفتر الأستاذ (CSV)'])}</a></p>` +
    `<p><a href="/finance/accounts/${id}?lang=${lang}">${t(lang, ['États financiers : bilan, résultat, flux et annexe', 'القوائم المالية: الميزانية والنتائج والتدفقات والملحق'])}</a></p>` +
    (advancedProjection ? `<p><a href="/finance/statements/${id}/projection?lang=${lang}">${t(lang, ['Scénarios financiers Pro', 'السيناريوهات المالية برو'])}</a></p>` :
      `<p>🔒 ${t(lang, ['Pro : simulations et comparaison des exercices', 'برو: المحاكاة ومقارنة السنوات المالية'])}</p>`) +
    heading(lang, ['Bilan (classes 1 à 5)', 'الميزانية (الأصناف 1 إلى 5)']) + statement(['Soldes débiteurs', 'أرصدة مدينة'], assets, 1) +
    total(['Total débiteur', 'المجموع المدين'], sum(assets)) + statement(['Soldes créditeurs', 'أرصدة دائنة'], liabilities, -1) +
    total(['Résultat de l’exercice', 'نتيجة السنة المالية'], result) +
    total(['Total créditeur avec résultat', 'المجموع الدائن مع النتيجة'], -sum(liabilities) + result) +
    heading(lang, ['Compte de résultat (classes 6 et 7)', 'حساب النتائج (الصنفان 6 و7)']) +
    statement(['Produits', 'الإيرادات'], inClass('7'), -1) + statement(['Charges', 'الأعباء'], inClass('6'), 1) +
    heading(lang, ['Comptabilité analytique', 'المحاسبة التحليلية']) + analytic +
    heading(lang, ['Impayés individuels à ce jour', 'الديون غير المسددة إلى اليوم']) +
    table(lang, ['Impayés', 'غير المسدد'], [['Personne', 'الشخص'], ['Objet', 'الموضوع'], ['Échéance', 'الأجل'], ['Ancienneté', 'المدة'],
      ['Reste dû', 'الباقي'], ['Relances', 'التذكيرات']],
      data.arrears.map((item) => [esc(String(item.name)), esc(String(item.label)), dateLine(String(item.due_on)),
        age(late(String(item.due_on))), money(Number(item.due) - Number(item.paid)), String(item.reminders)])) +
    heading(lang, ['Grand livre', 'دفتر الأستاذ']) + general + (data.club ? signatures(lang) : '') +
    `<p><a href="/finance?lang=${lang}">${t(lang, ['Retour aux finances', 'العودة إلى المالية'])}</a></p>`, recette, '/finance');
}


const recoveryAgeLabels: Record<RecoveryFilter['age'], Text> = {
  all: ['Toutes les échéances', 'جميع الآجال'], current: ['À échéance aujourd’hui ou plus tard', 'أجلها اليوم أو لاحقاً'],
  '1-30': ['1 à 30 jours de retard', 'من 1 إلى 30 يوماً تأخير'], '31-60': ['31 à 60 jours de retard', 'من 31 إلى 60 يوماً تأخير'],
  '61-90': ['61 à 90 jours de retard', 'من 61 إلى 90 يوماً تأخير'], '91+': ['Plus de 90 jours de retard', 'أكثر من 90 يوماً تأخير'],
};
const recoveryKindLabels: Record<RecoveryFilter['kind'], Text> = {
  all: ['Toutes les natures', 'جميع الأنواع'], contribution: ['Cotisations', 'الاشتراكات'],
  activity: ['Frais d’activité', 'رسوم النشاط'], membership: ['Adhésion', 'انخراط'], training: ['Formation', 'تكوين'],
  stage: ['Stage', 'تربص'], 'grade-exam': ['Examen de grade', 'امتحان الدرجة'], service: ['Prestation', 'خدمة'], other: ['Autres', 'أخرى'],
};

// Long-running associations may exceed the safe integer range in portfolio totals.
function exactMoney(value: unknown) {
  const n = BigInt(String(value ?? 0));
  const absolute = n < 0n ? -n : n;
  return `<bdi dir="ltr">${n < 0n ? '-' : ''}${absolute / 100n},${String(absolute % 100n).padStart(2, '0')} DZD</bdi>`;
}

export function recoveryPage(lang: Language, recette: boolean, data: Awaited<ReturnType<typeof recoveryPortfolio>>) {
  const kind = data.filter.kind;
  const age = data.filter.age;
  const address = (selectedAge: RecoveryFilter['age'], pageNumber = 1) =>
    `/finance/recovery?lang=${lang}&amp;kind=${kind}&amp;age=${encodeURIComponent(selectedAge)}&amp;page=${pageNumber}`;
  const options = (values: readonly string[], current: string, labels: Record<string, Text>) =>
    values.map((key) => `<option value="${esc(key)}"${key === current ? ' selected' : ''}>${t(lang, labels[key]!)}</option>`).join('');
  const filter = `<form class="panel" method="get" action="/finance/recovery">${hidden('lang', lang)}` +
    `<div class="field"><label for="recovery-kind">${t(lang, ['Nature', 'النوع'])}</label><select id="recovery-kind" name="kind">` +
    options(recoveryKinds, kind, recoveryKindLabels) + '</select></div>' +
    `<div class="field"><label for="recovery-age">${t(lang, ['Échéance', 'الأجل'])}</label><select id="recovery-age" name="age">` +
    options(recoveryAges, age, recoveryAgeLabels) + '</select></div>' + button(lang, ['Filtrer', 'تصفية']) + '</form>';
  const summary = table(lang, ['Répartition des créances non soldées par échéance', 'توزيع الديون غير المسددة حسب الأجل'],
    [['Ancienneté', 'المدة'], ['Créances', 'الديون'], ['Reste dû', 'الباقي'], ['Règlements déclarés, non rapprochés', 'التسديدات المصرح بها وغير المطابقة']],
    recoveryAges.slice(1).map((bucket) => {
      const group = data.groups.find((item) => item.bucket === bucket);
      return [`<a href="${address(bucket)}">${t(lang, recoveryAgeLabels[bucket])}</a>`,
        String(group?.count ?? 0), exactMoney(group?.balance), exactMoney(group?.pending)];
    }));
  const detail = table(lang, ['Créances non soldées correspondant au filtre', 'الديون غير المسددة المطابقة للتصفية'],
    [['Personne', 'الشخص'], ['Objet', 'الموضوع'], ['Nature', 'النوع'], ['Échéance', 'الأجل'], ['Reste dû', 'الباقي'],
      ['Non rapproché', 'غير مطابق'], ['Relances enregistrées', 'التذكيرات المسجلة']],
    data.items.map((item) => [esc(String(item.name)), esc(String(item.label)) +
      (item.amount_state === 'pending' ? ' · ' + t(lang, ['Montant à approuver', 'مبلغ في انتظار المصادقة']) : ''),
      word(lang, item.kind), dateLine(String(item.due_on)), exactMoney(item.balance), exactMoney(item.pending), String(item.reminders)]));
  const pageNumber = data.filter.page;
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const pagination = `<p>${t(lang, ['Nombre de créances correspondant au filtre', 'عدد الديون المطابقة للتصفية'])} : ${data.total} · ` +
    `${t(lang, ['Page', 'الصفحة'])} ${pageNumber} / ${pages}</p><p>` +
    (pageNumber > 1 ? `<a href="${address(age, Math.min(pageNumber - 1, pages))}">${t(lang, ['Précédente', 'السابقة'])}</a> · ` : '') +
    (pageNumber < pages ? `<a href="${address(age, pageNumber + 1)}">${t(lang, ['Suivante', 'التالية'])}</a>` : '') + '</p>';
  return page(lang, ['Recouvrement Pro', 'تحصيل الديون برو'], '<section class="panel"><p>' +
    t(lang, ['Situation au', 'الوضع في']) + ' ' + dateLine(data.today) + '. ' +
    t(lang, ['Les tranches servent uniquement à classer les échéances. Un règlement déclaré ne réduit pas le reste dû avant rapprochement. Aucun envoi de relance n’est effectué ici.',
      'تستخدم الفترات لتصنيف الآجال فقط. لا يخفض التسديد المصرح به المبلغ المتبقي قبل المطابقة. لا ترسل أي تذكيرات من هذه الصفحة.']) +
    '</p>' + filter + summary + heading(lang, ['Détail des créances', 'تفاصيل الديون']) + detail + pagination +
    `<p><a href="/finance?lang=${lang}">${t(lang, ['Retour aux finances', 'العودة إلى المالية'])}</a></p></section>`, recette, '/finance');
}
