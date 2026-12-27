import { badge } from '../../../../packages/ui/src/kit.ts';
import { dinars } from '../finance/money.ts';
import { civilToday } from '../profile.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { Debt, debtRegister } from './commands.ts';

type Data = Awaited<ReturnType<typeof debtRegister>>;
const form = (lang: Language, content: string, submit: Text) =>
  `<form class="panel" action="/debts/command?lang=${lang}" method="post">${content}<button>${t(lang, submit)}</button></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
const proof = (lang: Language, id: string) => field(lang, 'reference', ['Référence du justificatif', 'مرجع الإثبات'],
  `required maxlength="120" id="${id}"`);

const addForm = (lang: Language) =>
  `<details><summary>${t(lang, ['Inscrire une dette', 'تسجيل دين'])}</summary>` + form(lang, hidden('action', 'debt.record') +
    field(lang, 'creditor', ['Créancier', 'الدائن'], 'required maxlength="160" id="debt-creditor"') +
    field(lang, 'label', ['Objet', 'الموضوع'], 'required maxlength="160" id="debt-label"') +
    field(lang, 'amount', ['Reste dû (DZD)', 'المبلغ المتبقي (دج)'], 'required maxlength="14" inputmode="decimal" id="debt-amount"') +
    field(lang, 'incurredOn', ['Née le, si la date est établie', 'تاريخ نشوء الدين إن كان ثابتا'], 'type="date" id="debt-date"') +
    field(lang, 'dueOn', ['Échéance d’origine, si elle est établie', 'تاريخ الاستحقاق الأصلي إن كان ثابتا'], 'type="date" id="debt-due"') +
    proof(lang, 'debt-reference'), ['Inscrire', 'تسجيل']) + '</details>';

function item(lang: Language, data: Data, debt: Debt) {
  const date = (value: string) => `<bdi dir="ltr">${esc(value)}</bdi>`;
  const state = debt.closed_on ? badge(t(lang, ['Soldée', 'مسددة']), 'ok')
    : debt.due_on && debt.due_on < civilToday() ? badge(t(lang, ['Échue', 'حل أجلها']), 'warn') : badge(t(lang, ['Due', 'مستحقة']), 'neutral');
  const close = debt.closed_on || !data.close ? '' : `<details><summary>${t(lang, ['Marquer soldée', 'تأشير التسديد'])}</summary>` +
    form(lang, hidden('action', 'debt.close') + hidden('debtId', debt.id) +
      field(lang, 'closedOn', ['Date du solde', 'تاريخ التسديد'], `type="date" required id="closed-${debt.id}"`) +
      proof(lang, 'proof-' + debt.id), ['Confirmer', 'تأكيد']) + '</details>';
  return `<li><strong dir="auto">${esc(debt.creditor)}</strong> ${state}<br><bdi>${esc(debt.label)}</bdi> · <bdi dir="ltr">${dinars(Number(debt.amount))}</bdi>` +
    (debt.incurred_on ? ` · ${t(lang, ['Née le', 'نشأ في'])} : ${date(debt.incurred_on)}` : '') +
    ` · ${t(lang, ['Échéance', 'الأجل'])} : ${debt.due_on ? date(debt.due_on) : t(lang, ['inconnue', 'غير معروف'])}` +
    ` · ${t(lang, ['Justificatif', 'الإثبات'])} : <bdi>${esc(debt.reference)}</bdi>` +
    (debt.closed_on ? ` · ${t(lang, ['Soldée le', 'سددت في'])} : ${date(debt.closed_on)} (<bdi>${esc(debt.closed_reference!)}</bdi>)` : '') +
    close + '</li>';
}

export function debtsPage(lang: Language, recette: boolean, data: Data, error?: string) {
  const body = notice(lang, error) +
    `<p>${t(lang, ['Cette liste ne passe aucune écriture et ne paie rien : le règlement suit le circuit des dépenses.',
      'هذه القائمة لا تسجل أي قيد ولا تسدد شيئا: التسديد يتبع مسار النفقات.'])}</p>` +
    (data.record ? addForm(lang) : '') +
    (data.debts.length ? `<ul>${data.debts.map((debt) => item(lang, data, debt)).join('')}</ul>`
      : `<p>${t(lang, ['Aucune dette inscrite.', 'لا يوجد أي دين مسجل.'])}</p>`);
  return page(lang, ['Dettes envers des tiers', 'الديون تجاه الغير'], body, recette, '/debts');
}
