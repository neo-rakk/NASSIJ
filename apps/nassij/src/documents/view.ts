import { randomUUID } from 'node:crypto';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { placeholders } from './register.ts';
import type { documentRegister, issuedDocument, Issued } from './register.ts';

const form = (lang: Language, action: string, content: string, label: Text) =>
  '<form class="panel" action="/documents/command?lang=' + lang + '" method="post"><input type="hidden" name="action" value="' +
  action + '">' + content + '<button>' + t(lang, label) + '</button></form>';
const area = (lang: Language, name: string, label: Text, value: string, id: string) =>
  '<div class="field"><label for="' + id + '">' + t(lang, label) + '</label><textarea id="' + id + '" name="' + name +
  '" rows="6" maxlength="4000" required>' + esc(value) + '</textarea></div>';

type Data = Awaited<ReturnType<typeof documentRegister>>;
type Model = Data['models'][number];

function modelForm(lang: Language, model: Partial<Model>, id: string) {
  return form(lang, 'document.model',
    field(lang, 'code', ['Code du modèle (minuscules, chiffres, tirets)', 'رمز النموذج (أحرف لاتينية صغيرة وأرقام)'],
      'required pattern="[a-z0-9\\-]{2,40}" id="' + id + '-code" value="' + esc(model.code ?? '') + '"' +
      (model.code ? ' readonly' : '')) +
    field(lang, 'prefix', ['Préfixe de numérotation (majuscules)', 'بادئة الترقيم (أحرف لاتينية كبيرة)'],
      'required pattern="[A-Z0-9\\-]{2,12}" id="' + id + '-prefix" value="' + esc(model.prefix ?? '') + '"') +
    field(lang, 'titleFr', ['Titre en français', 'العنوان بالفرنسية'],
      'required maxlength="160" id="' + id + '-fr" value="' + esc(model.title_fr ?? '') + '"') +
    field(lang, 'titleAr', ['Titre en arabe', 'العنوان بالعربية'],
      'required maxlength="160" id="' + id + '-ar" value="' + esc(model.title_ar ?? '') + '"') +
    area(lang, 'bodyFr', ['Texte en français', 'النص بالفرنسية'], model.body_fr ?? '', id + '-bfr') +
    area(lang, 'bodyAr', ['Texte en arabe', 'النص بالعربية'], model.body_ar ?? '', id + '-bar') +
    '<p>' + t(lang, ['Champs remplis à l’établissement : ', 'حقول تملأ عند التحرير: ']) + '<bdi dir="ltr">' +
    placeholders.map((name) => '{{' + name + '}}').join(' ') + '</bdi></p>',
    model.code ? ['Enregistrer une nouvelle version', 'تسجيل نسخة جديدة'] : ['Créer le modèle', 'إنشاء النموذج']);
}

function issueForm(lang: Language, data: Data, model: Model) {
  const needsPerson = (model.body_fr + model.body_ar).includes('{{personne}}');
  return form(lang, 'document.issue',
    '<input type="hidden" name="operationId" value="' + randomUUID() + '">' +
    '<input type="hidden" name="modelId" value="' + esc(model.id) + '">' +
    (data.persons.length ? '<div class="field"><label for="p-' + esc(model.id) + '">' + t(lang, ['Personne concernée',
      'الشخص المعني']) + '</label><select id="p-' + esc(model.id) + '" name="personId"' + (needsPerson ? ' required' : '') +
      '><option value="">—</option>' + data.persons.map((person) => '<option value="' + esc(person.id) + '">' +
      esc(person.name) + '</option>').join('') + '</select></div>' : '') +
    field(lang, 'subject', ['Objet', 'الموضوع'], 'maxlength="200" id="o-' + esc(model.id) + '"' +
      ((model.body_fr + model.body_ar).includes('{{objet}}') ? ' required' : '')),
    ['Établir et numéroter', 'تحرير وترقيم']);
}

export function registerPage(lang: Language, recette: boolean, data: Data, error?: string) {
  const name = (item: { title_fr: string; title_ar: string }) => lang === 'ar' ? item.title_ar : item.title_fr;
  const models = data.models.map((model) => '<details class="panel"><summary><bdi>' + esc(name(model)) + '</bdi> · ' +
    t(lang, ['version', 'النسخة']) + ' ' + model.version + '</summary>' +
    (data.manage ? issueForm(lang, data, model) + modelForm(lang, model, 'm-' + esc(model.id)) : '') + '</details>').join('');
  const register = data.issued.length ? '<div class="scroll" tabindex="0"><table><thead><tr>' + [['Numéro', 'الرقم'],
    ['Date', 'التاريخ'], ['Document', 'الوثيقة'], ['Personne', 'الشخص'], ['État', 'الحالة']]
    .map((head) => '<th scope="col">' + t(lang, head as unknown as Text) + '</th>').join('') + '</tr></thead><tbody>' +
    data.issued.map((item) => '<tr><td><a href="/documents/' + esc(item.id) + '?lang=' + lang + '"><bdi dir="ltr">' +
      esc(item.number) + '</bdi></a></td><td><bdi dir="ltr">' + esc(item.issued_on) + '</bdi></td><td><bdi>' +
      esc(name(item)) + '</bdi></td><td><bdi>' + esc(item.person ?? '—') + '</bdi></td><td>' +
      t(lang, state(item)) + '</td></tr>').join('') + '</tbody></table></div>'
    : '<p>' + t(lang, ['Aucun document.', 'لا توجد وثائق.']) + '</p>';
  return page(lang, ['Modèles et documents', 'النماذج والوثائق'], notice(lang, error) +
    '<section class="panel"><h2>' + t(lang, ['Registre des documents établis', 'سجل الوثائق المحررة']) + '</h2>' +
    '<form action="/documents" method="get"><input type="hidden" name="lang" value="' + lang + '">' +
    field(lang, 'q', ['Rechercher un numéro, un titre ou un nom', 'البحث برقم أو عنوان أو اسم'],
      'maxlength="100" value="' + esc(data.search) + '"') + '<button>' + t(lang, ['Rechercher', 'بحث']) + '</button></form>' +
    register + '<p><a href="/documents.csv?lang=' + lang + '">' + t(lang, ['Télécharger (CSV)', 'تنزيل (CSV)']) +
    '</a></p></section><section><h2>' + t(lang, ['Modèles', 'النماذج']) + '</h2>' + models +
    (data.manage ? '<details class="panel"><summary>' + t(lang, ['Nouveau modèle', 'نموذج جديد']) + '</summary>' +
      modelForm(lang, {}, 'new') + '</details>' : '') + '</section>', recette, '/documents');
}

const state = (item: Issued): Text => item.cancelled_at ? ['Annulé', 'ملغاة'] : ['Établi', 'محررة'];
const notSignature: Text = ['Document interne établi dans NASSIJ : il ne vaut ni signature électronique qualifiée ni dépôt officiel.',
  'وثيقة داخلية محررة في نسيج: لا تعد توقيعا إلكترونيا موصوفا ولا إيداعا رسميا.'];

export function documentPage(lang: Language, recette: boolean, data: Awaited<ReturnType<typeof issuedDocument>>) {
  const item = data.document;
  return page(lang, ['Document', 'وثيقة'], '<article class="panel"><p><bdi dir="ltr">' + esc(item.number) + '</bdi> · <bdi dir="ltr">' +
    esc(item.issued_on) + '</bdi></p><h2><bdi>' + esc(lang === 'ar' ? item.title_ar : item.title_fr) +
    '</bdi></h2><p>' + esc(lang === 'ar' ? item.body_ar : item.body_fr).replace(/\r?\n/g, '<br>') + '</p>' +
    (item.cancelled_at ? '<p><strong>' + t(lang, ['Document annulé', 'وثيقة ملغاة']) + '</strong> · <bdi>' +
      esc(item.cancel_reason ?? '') + '</bdi></p>' : '') + '<p><small>' + t(lang, notSignature) + '</small></p></article>' +
    (data.manage && !item.cancelled_at ? form(lang, 'document.cancel',
      '<input type="hidden" name="documentId" value="' + esc(item.id) + '">' +
      field(lang, 'reason', ['Motif d’annulation (le numéro reste attribué)', 'سبب الإلغاء (يبقى الرقم محجوزا)'],
        'required maxlength="300"'), ['Annuler ce document', 'إلغاء هذه الوثيقة']) : '') +
    '<p><a href="/documents?lang=' + lang + '">' + t(lang, ['Retour au registre', 'العودة إلى السجل']) + '</a></p>',
  recette, '/documents');
}

// A text starting like a formula would be run by a spreadsheet: it is kept as text.
const cell = (value: string) => '"' + value.replace(/^(?=[=+\-@\t\r])/, "'").replaceAll('"', '""') + '"';
export const registerCsv = (lang: Language, data: Data) => {
  const of = (text: Text) => text[lang === 'ar' ? 1 : 0];
  return '\uFEFF' + [[of(['Numéro', 'الرقم']), of(['Date', 'التاريخ']), of(['Document', 'الوثيقة']),
    of(['Personne', 'الشخص']), of(['État', 'الحالة'])],
    ...data.issued.map((item) => [item.number, item.issued_on, lang === 'ar' ? item.title_ar : item.title_fr,
      item.person ?? '', of(state(item))])].map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n';
};
