// ED-042. The yearly financial file of a sports club.
import { sections } from '../../../../packages/ui/src/kit.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { action, button, dateLine, hidden, select } from '../identity/view.ts';
import type { clubFile } from './club.ts';
import { filingKinds } from './club.ts';
import { dinars } from './money.ts';

type Data = Awaited<ReturnType<typeof clubFile>>;
export const categoryNames: Record<string, Text> = {
  'member-dues': ['Cotisations des membres', 'اشتراكات الأعضاء'], 'public-subsidy': ['Subvention publique', 'إعانة عمومية'],
  sponsoring: ['Parrainage (sponsoring)', 'رعاية'], donation: ['Dons et legs', 'هبات ووصايا'],
  'own-activity': ['Produits d’activité', 'مداخيل النشاط'], foreign: ['Ressource d’origine étrangère', 'مورد من أصل أجنبي'],
  other: ['Autre', 'أخرى'],
};
export const natureNames: Record<string, Text> = {
  'goods-services': ['Biens et services', 'سلع وخدمات'], 'athlete-allowance': ['Prime ou indemnité d’athlète', 'منحة أو تعويض رياضي'],
  'athlete-remuneration': ['Rémunération d’athlète', 'أجر رياضي'], 'pro-club-transfer': ['Transfert à un club professionnel', 'تحويل إلى نادٍ محترف'],
  other: ['Autre, à contrôler', 'أخرى للمراقبة'],
};
const kindNames: Record<string, Text> = {
  'budget-adopted': ['Budget adopté par l’assemblée générale', 'ميزانية صادقت عليها الجمعية العامة'],
  'accounts-adopted': ['Comptes adoptés par l’assemblée générale', 'حسابات صادقت عليها الجمعية العامة'],
  'budget-transmitted': ['Budget transmis', 'ميزانية مرسلة'], 'accounts-transmitted': ['Dossier financier transmis', 'ملف مالي مرسل'],
};
const money = (value: unknown) => `<bdi dir="ltr">${dinars(Number(value ?? 0))}</bdi>`;
const bdi = (value: unknown) => '<bdi>' + esc(String(value ?? '—')) + '</bdi>';
const named = (lang: Language, names: Record<string, Text>, key: unknown) =>
  names[String(key)] ? t(lang, names[String(key)]!) : t(lang, ['À qualifier', 'يجب تصنيفه']);
const table = (lang: Language, caption: Text, head: Text[], body: string[][]) => body.length
  ? `<div class="scroll" tabindex="0" role="region" aria-label="${t(lang, caption)}"><table><caption>${t(lang, caption)}</caption><thead><tr>` +
    head.map((cell) => `<th scope="col">${t(lang, cell)}</th>`).join('') + '</tr></thead><tbody>' +
    body.map((row) => '<tr>' + row.map((cell) => '<td>' + cell + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'
  : '<p>' + t(lang, caption) + ' : ' + t(lang, ['aucun élément.', 'لا يوجد أي عنصر.']) + '</p>';
const own = (markup: string, name: string, suffix: string) =>
  markup.replace('for="' + name + '"', 'for="' + name + suffix + '"').replace('id="' + name + '"', 'id="' + name + suffix + '"');
const input = (lang: Language, name: string, label: Text, attrs: string, suffix: string) =>
  own(field(lang, name, label, attrs), name, suffix);
const form = (lang: Language, name: string, content: string, submit: Text) =>
  action(lang, '/finance/club/command', hidden('action', name) + content + button(lang, submit));

export function clubPage(lang: Language, recette: boolean, data: Data, error?: string) {
  const id = String(data.period.id);
  const heading = (text: Text) => '<h2>' + t(lang, text) + '</h2>';
  const proofs = (subject: string) => data.documents.filter((item) => item.subject_id === subject).map((item, index) =>
    ` · <a href="/finance/documents/${esc(String(item.id))}">${t(lang, ['Pièce', 'وثيقة'])} ${index + 1}</a>`).join('');
  const attach = (subject: string) => data.record || data.approve
    ? `<form method="post" enctype="multipart/form-data" action="/finance/documents/${esc(subject)}?lang=${lang}">` +
      `<label for="proof-${esc(subject)}">${t(lang, ['Joindre la preuve (PDF, PNG, JPEG)', 'إرفاق الإثبات (PDF أو PNG أو JPEG)'])}</label>` +
      `<input id="proof-${esc(subject)}" type="file" name="file" accept=".pdf,.png,.jpg,.jpeg" required>` +
      button(lang, ['Joindre', 'إرفاق']) + '</form>' : '';
  const totals = data.budget.reduce((sum, row) => ({ budget: sum.budget + Number(row.budget), spent: sum.spent + Number(row.spent) }),
    { budget: 0, spent: 0 });
  const content = notice(lang, error) + '<p>' + t(lang, ['Loi 13-05, art. 182 à 187, et décret 15-74. Les preuves jointes sont à vérifier par les personnes compétentes ; rien ici ne vaut autorisation administrative.',
    'القانون 13-05، المواد 182 إلى 187، والمرسوم 15-74. يتحقق المختصون من الوثائق المرفقة، ولا يعد ما هنا ترخيصا إداريا.']) + '</p>' +
    `<p><a href="/finance/accounts/${esc(id)}?lang=${lang}">${t(lang, ['États et signatures de l’exercice', 'قوائم السنة وتوقيعاتها'])}</a></p>` +
    heading(['Budget consolidé par section', 'الميزانية الموحدة حسب الفرع']) +
    table(lang, ['Enveloppes approuvées et charges', 'الأغلفة المصادق عليها والأعباء'],
      [['Section', 'الفرع'], ['Budget', 'الميزانية'], ['Dépensé', 'المصروف']], data.budget.length ? [
        ...data.budget.map((row) => [row.section === null ? t(lang, ['Club', 'النادي']) : bdi(row.section), money(row.budget), money(row.spent)]),
        [t(lang, ['Total', 'المجموع']), money(totals.budget), money(totals.spent)]] : []) +
    heading(['Ressources par nature', 'الموارد حسب الطبيعة']) +
    table(lang, ['Dossiers de ressources', 'ملفات الموارد'],
      [['Nature', 'الطبيعة'], ['Origine', 'المصدر'], ['Objet', 'الموضوع'], ['Montant (DZD)', 'المبلغ (دج)'], ['Devise', 'العملة'], ['Fonds', 'الصندوق']],
      data.resources.map((row) => [named(lang, categoryNames, row.category), bdi(row.origin), bdi(row.purpose),
        row.amount === null ? '—' : money(row.amount), String(row.currency) === 'DZD' ? 'DZD'
          : `<bdi dir="ltr">${(Number(row.foreign_amount ?? 0) / 100).toFixed(2)} ${esc(String(row.currency))}</bdi>`, bdi(row.fund)])) +
    heading(['Emploi des subventions publiques', 'استعمال الإعانات العمومية']) +
    table(lang, ['Dépenses sur fonds subventionnés', 'نفقات من أموال الإعانات'],
      [['Fonds', 'الصندوق'], ['Objet', 'الموضوع'], ['Bénéficiaire', 'المستفيد'], ['Nature', 'الطبيعة'], ['Contrôle', 'المراقبة'], ['Montant', 'المبلغ']],
      data.uses.map((row) => [bdi(row.fund), bdi(row.label), bdi(row.payee), named(lang, natureNames, row.nature), bdi(row.nature_note), money(row.amount)])) +
    heading(['Destination des fonds', 'وجهة الأموال']) +
    table(lang, ['Changements tracés', 'التغييرات الموثقة'],
      [['Fonds', 'الصندوق'], ['Ancienne destination', 'الوجهة السابقة'], ['Nouvelle destination', 'الوجهة الجديدة'], ['Accord', 'الموافقة'], ['Date', 'التاريخ']],
      data.changes.map((row) => [bdi(row.label), bdi(row.previous_text), bdi(row.new_text), bdi(row.agreement_reference), dateLine(String(row.decided_on))])) +
    (data.approve && data.funds.length ? form(lang, 'fund.redirect',
      own(select(lang, 'fundId', ['Fonds', 'الصندوق'], data.funds.map((row) => ({ id: String(row.id), label: String(row.label) }))), 'fundId', '-change') +
      input(lang, 'restriction', ['Nouvelle destination', 'الوجهة الجديدة'], 'required maxlength="500"', '-change') +
      input(lang, 'agreementReference', ['Accord de l’administration compétente (obligatoire pour une subvention publique)', 'موافقة الإدارة المختصة (إلزامية للإعانة العمومية)'], 'maxlength="160"', '-change') +
      input(lang, 'decidedOn', ['Date de la décision', 'تاريخ القرار'], 'type="date" required', '-change') +
      input(lang, 'reference', ['Référence', 'المرجع'], 'required maxlength="120"', '-change'), ['Changer la destination', 'تغيير الوجهة']) : '') +
    heading(['Adoption et transmission', 'المصادقة والإرسال']) +
    (data.filings.length ? '<ul>' + data.filings.map((row) => '<li>' + named(lang, kindNames, row.kind) + ' · ' + dateLine(String(row.decided_on)) +
      (row.recipient ? ' · ' + bdi(row.recipient) : '') + ' · ' + bdi(row.reference) + proofs(String(row.id)) + attach(String(row.id)) + '</li>').join('') + '</ul>'
      : '<p>' + t(lang, ['Aucune étape enregistrée.', 'لا توجد أي مرحلة مسجلة.']) + '</p>') +
    (data.record ? form(lang, 'filing.record', hidden('exerciseId', id) +
      own(select(lang, 'kind', ['Étape', 'المرحلة'], filingKinds.map((kind) => ({ id: kind, label: t(lang, kindNames[kind]!) }))), 'kind', '-filing') +
      input(lang, 'decidedOn', ['Date', 'التاريخ'], 'type="date" required', '-filing') +
      input(lang, 'recipient', ['Destinataire (pour une transmission)', 'المرسل إليه (عند الإرسال)'], 'maxlength="160"', '-filing') +
      input(lang, 'reference', ['Référence du procès-verbal ou du bordereau', 'مرجع المحضر أو وصل الإرسال'], 'required maxlength="120"', '-filing'),
      ['Enregistrer l’étape', 'تسجيل المرحلة']) : '');
  return page(lang, ['Dossier financier du club', 'الملف المالي للنادي'], sections(lang, content), recette, '/finance');
}
