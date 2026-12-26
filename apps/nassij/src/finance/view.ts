import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { action, button, dateLine, hidden, ref, select } from '../identity/view.ts';
import { dinars } from './money.ts';
import type { financeWorkspace, myAccount } from './queries.ts';

type Data = Awaited<ReturnType<typeof financeWorkspace>>;
const words: Record<string, Text> = {
  bank: ['Banque / CCP', 'بنك / حساب بريدي'], receivable: ['Créances', 'ديون'], revenue: ['Produits', 'إيرادات'],
  expense: ['Charges', 'أعباء'], other: ['Autre', 'أخرى'], contribution: ['Cotisation', 'اشتراك'],
  activity: ['Frais d’activité', 'رسوم نشاط'], transfer: ['Virement', 'تحويل'], ccp: ['CCP', 'بريد الجزائر CCP'],
  cheque: ['Chèque', 'صك'], declared: ['Déclaré, à contrôler', 'مصرح به، في انتظار المراقبة'],
  reconciled: ['Rapproché', 'تمت المطابقة'], rejected: ['Rejeté', 'مرفوض'], reversed: ['Contrepassé', 'ملغى بقيد عكسي'],
  requested: ['À autoriser', 'في انتظار الترخيص'], approved: ['Autorisée', 'مرخصة'], paid: ['Payée', 'مدفوعة'],
  sales: ['Produits', 'الإيرادات'], purchases: ['Achats', 'المشتريات'], operations: ['Opérations diverses', 'عمليات متنوعة'],
};
const word = (lang: Language, key: unknown) => words[String(key)] ? t(lang, words[String(key)]!) : esc(String(key));
const money = (value: unknown) => `<bdi dir="ltr">${dinars(Number(value ?? 0))}</bdi>`;
const heading = (lang: Language, text: Text) => '<h2>' + t(lang, text) + '</h2>';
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

function choices(lang: Language, data: Data, name: string, text: Text, kind: string) {
  return select(lang, name, text, data.accounts.filter((item) => item.kind === kind)
    .map((item) => ({ id: String(item.id), label: item.code + ' · ' + item.label })));
}
const optional = (lang: Language, name: string, text: Text, items: Data['sections']) =>
  select(lang, name, text, items.map((item) => ({ id: String(item.id), label: String(item.label) })), ['Aucun', 'بدون']);

export function financePage(lang: Language, recette: boolean, data: Data, error?: string) {
  const { record, approve } = data.rights;
  const open = data.debts.filter((item) => !item.cancelled_at);
  const debts = list(lang, data.debts.map((item) => {
    const rest = Number(item.amount) - Number(item.paid);
    const line = `${esc(`${item.name} · ${item.label}`)} · ${word(lang, item.kind)} · ${money(item.amount)} · ` +
      `${t(lang, ['réglé', 'مسدد'])} ${money(item.paid)} · ${t(lang, ['échéance', 'الأجل'])} ${dateLine(String(item.due_on))}` +
      (item.cancelled_at ? ' · ' + t(lang, ['Annulée', 'ملغاة'])
        : rest && String(item.due_on) < data.today ? ' · <strong>' + t(lang, ['En retard', 'متأخرة']) + '</strong>' : '');
    return line + (approve && !item.cancelled_at && !Number(item.paid) && !Number(item.pending)
      ? details(t(lang, ['Annuler la créance', 'إلغاء الدين']) + ' · ' + esc(String(item.name)),
        command(lang, 'receivable.cancel', '', ['Confirmer l’annulation', 'تأكيد الإلغاء'], hidden('receivableId', String(item.id)))) : '');
  }));
  const receivableForm = record ? command(lang, 'receivable.create',
    select(lang, 'personId', ['Débiteur', 'المدين'], data.persons.map((item) => ({ id: String(item.id), label: String(item.label) }))) +
    select(lang, 'kind', ['Nature', 'الطبيعة'], ['contribution', 'activity', 'other'].map((id) => ({ id, label: word(lang, id) }))) +
    input(lang, 'label', ['Libellé', 'البيان'], 'required maxlength="160"') + amount(lang, 'amount', ['Montant (DZD)', 'المبلغ (دج)']) +
    input(lang, 'dueOn', ['Échéance', 'الأجل'], 'type="date" required') +
    choices(lang, data, 'receivableAccountId', ['Compte de créance', 'حساب الدين'], 'receivable') +
    choices(lang, data, 'revenueAccountId', ['Compte de produit', 'حساب الإيراد'], 'revenue') +
    optional(lang, 'sectionId', ['Section', 'الفرع'], data.sections), ['Constater la créance', 'إثبات الدين']) : '';
  const common = () => input(lang, 'payer', ['Payeur ou origine des fonds', 'الدافع أو مصدر الأموال'], 'required maxlength="160"') +
    select(lang, 'method', ['Moyen', 'الوسيلة'], ['transfer', 'ccp', 'cheque'].map((id) => ({ id, label: word(lang, id) }))) +
    input(lang, 'externalReference', ['Référence bancaire', 'المرجع البنكي'], 'required maxlength="80" dir="ltr"') +
    input(lang, 'receivedOn', ['Date de réception', 'تاريخ الاستلام'], 'type="date" required') +
    choices(lang, data, 'bankAccountId', ['Compte bancaire', 'الحساب البنكي'], 'bank');
  const due = open.filter((item) => Number(item.amount) > Number(item.paid) + Number(item.pending));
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
      (approve && item.state === 'requested' ? details(t(lang, ['Autoriser ou refuser', 'ترخيص أو رفض']) + who,
        command(lang, 'expense.approve', '', ['Autoriser', 'ترخيص'], hiddenId) +
        command(lang, 'expense.reject', '', ['Refuser', 'رفض'], hiddenId)) : '') +
      (record && item.state === 'approved' ? details(t(lang, ['Payer', 'دفع']) + who,
        command(lang, 'expense.pay', choices(lang, data, 'bankAccountId', ['Compte bancaire', 'الحساب البنكي'], 'bank') +
          input(lang, 'paidOn', ['Date du paiement', 'تاريخ الدفع'], 'type="date" required'),
        ['Enregistrer le paiement', 'تسجيل الدفع'], hiddenId)) : '');
  }));
  const expenseForm = record ? details(t(lang, ['Demander une dépense', 'طلب نفقة']), command(lang, 'expense.request',
    input(lang, 'label', ['Objet', 'الموضوع'], 'required maxlength="160"') +
    input(lang, 'payee', ['Bénéficiaire', 'المستفيد'], 'required maxlength="160"') + amount(lang, 'amount', ['Montant (DZD)', 'المبلغ (دج)']) +
    choices(lang, data, 'expenseAccountId', ['Compte de charge', 'حساب العبء'], 'expense') +
    optional(lang, 'sectionId', ['Section', 'الفرع'], data.sections) + optional(lang, 'fundId', ['Fonds affecté', 'أموال مخصصة'], data.funds) +
    input(lang, 'proofReference', ['Référence du justificatif', 'مرجع الوثيقة'], 'required maxlength="120"'), ['Soumettre', 'إرسال'])) : '';
  const setup = (record ? details(t(lang, ['Ajouter un compte', 'إضافة حساب']), command(lang, 'account.create',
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
    (approve && !item.closed_at && String(item.ends_on) < data.today ? details(t(lang, ['Clôturer', 'إقفال']),
      command(lang, 'exercise.close', '', ['Confirmer la clôture', 'تأكيد الإقفال'], hidden('exerciseId', String(item.id)))) : '')));
  const journal = table(lang, ['Journal (200 dernières écritures)', 'اليومية (آخر 200 قيد)'],
    [['N°', 'رقم'], ['Date', 'التاريخ'], ['Journal', 'اليومية'], ['Libellé', 'البيان'], ['Montant', 'المبلغ']],
    data.journal.map((item) => [String(item.number), dateLine(String(item.entry_date)), word(lang, item.journal),
      esc(String(item.label)), money(item.total)]));
  const reports = table(lang, ['Balance des comptes', 'ميزان الحسابات'],
    [['Compte', 'الحساب'], ['Débit', 'مدين'], ['Crédit', 'دائن'], ['Solde', 'الرصيد']],
    data.trial.map((item) => [esc(`${item.code} · ${item.label}`), money(item.debit), money(item.credit),
      money(Number(item.debit) - Number(item.credit))])) +
    table(lang, ['Résultat par section', 'النتيجة حسب الفرع'], [['Section', 'الفرع'], ['Produits', 'الإيرادات'], ['Charges', 'الأعباء']],
      data.analytic.map((item) => [esc(String(item.label)), money(item.revenue), money(item.expense)])) +
    table(lang, ['Fonds affectés', 'الأموال المخصصة'], [['Fonds', 'الصندوق'], ['Destination', 'التخصيص'], ['Disponible', 'المتاح']],
      data.funds.map((item) => [esc(String(item.label)), esc(String(item.restriction_text)), money(item.balance)]));
  return page(lang, ['Finances', 'المالية'], notice(lang, error) +
    `<p><a href="/finance/mine?lang=${lang}">${t(lang, ['Mes créances', 'ديوني'])}</a></p><p>` +
    t(lang, ['Aucun encaissement en espèces ni en ligne. Un règlement n’est acquis qu’après rapprochement par une autre personne. Le plan de comptes et la fiscalité restent à valider par un professionnel.',
      'لا قبض نقدي ولا دفع إلكتروني. لا يعتبر التسديد نهائياً إلا بعد مطابقته من شخص آخر. يبقى المخطط المحاسبي والجباية للتحقق من طرف مختص.']) + '</p>' +
    heading(lang, ['Créances', 'الديون']) + debts + receivableForm +
    heading(lang, ['Règlements et produits', 'التسديدات والإيرادات']) + payments + paymentForms +
    heading(lang, ['Dépenses', 'النفقات']) + expenses + expenseForm +
    heading(lang, ['Comptes et exercices', 'الحسابات والسنوات المالية']) + exercises + setup +
    heading(lang, ['États', 'القوائم']) + reports + journal, recette, '/finance');
}

export function myAccountPage(lang: Language, recette: boolean, data: Awaited<ReturnType<typeof myAccount>>) {
  const content = data.map((person) => `<section class="panel"><h2>${esc(person.name)}</h2>` + list(lang, person.debts.map((item) =>
    `${esc(String(item.label))} · ${money(item.amount)} · ${t(lang, ['réglé', 'مسدد'])} ${money(item.paid)}` +
    (Number(item.pending) ? ` · ${t(lang, ['en cours de contrôle', 'قيد المراقبة'])} ${money(item.pending)}` : '') +
    ` · ${t(lang, ['échéance', 'الأجل'])} ${dateLine(String(item.due_on))}`)) + '</section>').join('');
  return page(lang, ['Mes créances', 'ديوني'], content +
    `<p><a href="/identity?lang=${lang}">${t(lang, ['Retour à mon dossier', 'العودة إلى ملفي'])}</a></p>`, recette, '/finance/mine');
}
