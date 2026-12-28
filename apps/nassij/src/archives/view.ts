import { badge } from '../../../../packages/ui/src/kit.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { documentKinds } from './commands.ts';
import type { archiveRegister, ArchivedDocument, ArchivedFile } from './commands.ts';

type Data = Awaited<ReturnType<typeof archiveRegister>>;
const kindNames: Record<(typeof documentKinds)[number], Text> = {
  statutes: ['Statuts et règlement', 'القانون الأساسي والنظام الداخلي'], approval: ['Agrément', 'الاعتماد'],
  minutes: ['Procès-verbal', 'محضر'], correspondence: ['Courrier', 'مراسلة'], agreement: ['Convention ou contrat', 'اتفاقية أو عقد'],
  accounting: ['Pièce comptable', 'وثيقة محاسبية'], register: ['Registre', 'سجل'], other: ['Autre', 'أخرى'],
};

const form = (lang: Language, content: string, submit: Text) =>
  `<form class="panel" action="/archives/command?lang=${lang}" method="post">${content}<button>${t(lang, submit)}</button></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
const proof = (lang: Language, id: string) => field(lang, 'reference', ['Référence du justificatif', 'مرجع الإثبات'],
  `required maxlength="120" id="${id}"`);
const place = (lang: Language, value: string, id: string) =>
  field(lang, 'location', ['Lieu de conservation', 'مكان الحفظ'], `required maxlength="160" id="${id}" value="${esc(value)}"`);

const addForm = (lang: Language) =>
  `<details><summary>${t(lang, ['Inscrire un document', 'تسجيل وثيقة'])}</summary>` + form(lang, hidden('action', 'archive.record') +
    `<div class="field"><label for="document-kind">${t(lang, ['Nature', 'الطبيعة'])}</label><select id="document-kind" name="kind">` +
    documentKinds.map((value) => `<option value="${value}">${t(lang, kindNames[value])}</option>`).join('') + '</select></div>' +
    field(lang, 'title', ['Intitulé', 'العنوان'], 'required maxlength="200" id="document-title"') +
    field(lang, 'documentDate', ['Date du document, si elle est établie', 'تاريخ الوثيقة إن كان ثابتا'], 'type="date" id="document-date"') +
    place(lang, '', 'document-location') + proof(lang, 'document-reference'), ['Inscrire', 'تسجيل']) + '</details>';

function item(lang: Language, document: ArchivedDocument, files: ArchivedFile[]) {
  const date = document.document_date ? `<bdi dir="ltr">${esc(document.document_date)}</bdi>` : t(lang, ['inconnue', 'غير معروف']);
  const attached = files.length
    ? `<br>${t(lang, ['Copies numérisées', 'النسخ الرقمية'])} : ` + files.map((file) =>
      `<a href="/archives/files/${esc(file.id)}"><bdi dir="ltr">${esc(file.mime)} · ${Math.max(1, Math.round(file.size / 1024))} Ko · ${esc(file.sha256.slice(0, 10))}</bdi></a>`).join(' · ')
    : '';
  const upload = `<details><summary>${t(lang, ['Joindre une copie numérisée (PDF/image)', 'إرفاق نسخة رقمية (PDF/صورة)'])}</summary>` +
    `<form class="panel" action="/archives/files/${esc(document.id)}?lang=${lang}" method="post" enctype="multipart/form-data">` +
    `<div class="field"><label for="file-${esc(document.id)}">${t(lang, ['Fichier privé (PDF, PNG ou JPEG, 2 Mo max)', 'ملف خاص (PDF أو PNG أو JPEG، حد 2 ميغابايت)'])}</label>` +
    `<input id="file-${esc(document.id)}" type="file" name="file" accept="application/pdf,image/png,image/jpeg" required></div>` +
    `<button>${t(lang, ['Enregistrer la copie', 'حفظ النسخة'])}</button></form></details>`;
  return `<li><strong dir="auto">${esc(document.title)}</strong> ${badge(t(lang, kindNames[document.kind]), 'neutral')}` +
    `<br>${t(lang, ['Date', 'التاريخ'])} : ${date} · ${t(lang, ['Conservé à', 'محفوظ في'])} : <bdi>${esc(document.location)}</bdi>` +
    ` · ${t(lang, ['Justificatif', 'الإثبات'])} : <bdi>${esc(document.reference)}</bdi>${attached}` +
    `<details><summary>${t(lang, ['Déplacer', 'نقل'])}</summary>` + form(lang, hidden('action', 'archive.move') +
      hidden('documentId', document.id) + place(lang, document.location, 'at-' + document.id) + proof(lang, 'proof-' + document.id),
    ['Enregistrer', 'حفظ']) + `</details>${upload}</li>`;
}

export function archivesPage(lang: Language, recette: boolean, data: Data, error?: string) {
  const byDoc = new Map<string, ArchivedFile[]>();
  for (const file of data.files) byDoc.set(file.document_id, [...byDoc.get(file.document_id) ?? [], file]);
  const body = notice(lang, error) +
    `<p>${t(lang, ['Ce registre recense les documents conservés par l’organisation, leur emplacement et, au besoin, des copies privées numérisées (PDF/image) accessibles aux seuls responsables habilités. Il ne fixe aucune durée légale de conservation.',
      'يحصر هذا السجل الوثائق التي تحتفظ بها المنظمة ومكانها، وعند الحاجة نسخاً خاصة رقمية (PDF/صورة) متاحة للمسؤولين المؤهلين فقط. ولا يحدد أي مدة قانونية للحفظ.'])}</p>` +
    addForm(lang) + (data.documents.length ? `<ul>${data.documents.map((entry) => item(lang, entry, byDoc.get(entry.id) ?? [])).join('')}</ul>`
    : `<p>${t(lang, ['Aucun document inscrit.', 'لا توجد أي وثيقة مسجلة.'])}</p>`);
  return page(lang, ['Documents et archives', 'الوثائق والأرشيف'], body, recette, '/archives');
}
