import type { Language, Text } from '../view.ts';
import { esc, field, notice, page, t } from '../view.ts';
import { button, hidden } from '../identity/view.ts';
import type { attestationDesk, myAttestations } from './attestations.ts';

type Desk = Awaited<ReturnType<typeof attestationDesk>>;
type Records = Awaited<ReturnType<typeof myAttestations>>;
const title: Text = ['Attestations délivrées', 'الشهادات المسلّمة'];
const link = (lang: Language, path: string, label: Text) => `<a href="${path}?lang=${lang}">${t(lang, label)}</a>`;
const messages: Record<string, Text> = {
  ATTESTATION_NOT_ELIGIBLE: ['Le dossier doit être confirmé et rattaché à une personne.', 'يجب تأكيد الملف وربطه بشخص.'],
  ATTESTATION_PDF_REQUIRED: ['Déposez l’attestation délivrée au format PDF.', 'أودع الشهادة المسلّمة بصيغة PDF.'],
};
const problem = (lang: Language, error?: string) => error && messages[error]
  ? '<p class="error" role="alert">' + t(lang, messages[error]!) + '</p>' : notice(lang, error);
const issued = (lang: Language, records: Records, tools?: (id: string) => string) => records.length
  ? '<ul>' + records.map(record => '<li><bdi>' + esc(record.name) + '</bdi> · ' +
    esc(lang === 'ar' ? record.offer_ar : record.offer_fr) + ' · ' +
    esc(lang === 'ar' ? record.title_ar : record.title_fr) + ' · <bdi>' + esc(record.issued_on) + '</bdi> · ' +
    (record.withdrawn_at ? t(lang, ['Attestation retirée', 'شهادة مسحوبة']) :
      '<a href="/activities/attestation-files/' + esc(record.id) + '">' +
      t(lang, ['Télécharger le PDF', 'تحميل PDF']) +
      '<span class="sr-only"> · ' + esc(record.name) + ' · ' + esc(lang === 'ar' ? record.title_ar : record.title_fr) + '</span></a>' +
      (tools ? tools(record.id) : '')) + '</li>').join('') + '</ul>'
  : '<p>' + t(lang, ['Aucune attestation délivrée.', 'لا توجد شهادة مسلّمة.']) + '</p>';

export function myAttestationPage(lang: Language, recette: boolean, records: Records) {
  return page(lang, title, '<p>' + link(lang, '/activities/mine', ['Mes activités', 'نشاطاتي']) +
    ' · ' + link(lang, '/finance/mine', ['Mes reçus', 'وصولاتي']) + '</p>' +
    '<p>' + t(lang, ['Seuls les PDF effectivement déposés par la structure sont disponibles. Une inscription ou un pointage ne crée pas automatiquement une attestation.',
      'تتاح فقط ملفات PDF التي أودعها الهيكل فعليا. لا ينشئ التسجيل أو الحضور شهادة تلقائيا.']) + '</p>' +
    issued(lang, records), recette, '/activities/attestations/mine');
}

export function attestationDeskPage(lang: Language, recette: boolean, data: Desk, error?: string) {
  const { file, records, available } = data;
  const path = '/activities/attestations/' + esc(file.id);
  const canIssue = available && file.state === 'confirmed' && file.person_id !== null && file.name !== null;
  const withdrawal = (id: string) => `<form method="post" action="${path}/withdraw?lang=${lang}">` +
    hidden('attestationId', id) + field(lang, 'reference', ['Référence de retrait', 'مرجع السحب'], 'required maxlength="120"') +
    button(lang, ['Retirer l’attestation', 'سحب الشهادة']) + '</form>';
  const form = canIssue ? '<section class="panel"><h2>' + t(lang, ['Déposer une attestation délivrée', 'إيداع شهادة مسلّمة']) + '</h2>' +
    `<form method="post" action="${path}?lang=${lang}" enctype="multipart/form-data">` +
    field(lang, 'titleFr', ['Intitulé français', 'العنوان بالفرنسية'], 'required maxlength="160"') +
    field(lang, 'titleAr', ['Intitulé arabe', 'العنوان بالعربية'], 'required maxlength="160"') +
    field(lang, 'issuedOn', ['Date réelle de délivrance', 'تاريخ التسليم الفعلي'], 'required type="date"') +
    field(lang, 'reference', ['Référence de délivrance par l’autorité compétente', 'مرجع التسليم من الجهة المختصة'], 'required maxlength="120"') +
    '<label>' + t(lang, ['PDF nominatif (2 Mo maximum)', 'PDF اسمي (2 ميغابايت كحد أقصى)']) +
    '<input type="file" name="doc_attestation" accept="application/pdf" required></label>' +
    '<label><input type="checkbox" name="confirm" value="yes" required> ' + t(lang,
      ['Je confirme que ce document a réellement été délivré au seul bénéficiaire désigné. Aucun autre dossier personnel ne figure dans le PDF.',
        'أؤكد أن هذه الوثيقة سُلّمت فعليا للمستفيد المحدد وحده ولا يحتوي الملف على بيانات أشخاص آخرين.']) + '</label>' +
    '<p>' + t(lang, ['NASSIJ conserve la copie privée ; ce dépôt ne constitue pas une signature ni une délivrance automatique.',
      'يحفظ نظام نسيج النسخة الخاصة؛ لا يعد الإيداع توقيعا ولا تسليما آليا.']) + '</p>' +
    button(lang, ['Enregistrer la copie délivrée', 'حفظ النسخة المسلّمة']) + '</form></section>' : '';
  return page(lang, title, problem(lang, error) +
    '<p>' + link(lang, '/activities/applications/' + esc(file.id), ['Retour au dossier', 'العودة إلى الملف']) + '</p>' +
    '<p><bdi>' + esc(file.name ?? '') + '</bdi> · ' + esc(lang === 'ar' ? file.title_ar : file.title_fr) + '</p>' +
    (available ? '' : '<p>' + t(lang, ['Consultation seule : les nouvelles délivrances et retraits exigent Pro.',
      'استشارة فقط: يتطلب تسجيل التسليم والسحب النسخة الاحترافية.']) + '</p>') +
    issued(lang, records, available ? withdrawal : undefined) + form, recette, path);
}
