// FR/AR RTL views for ED-017 transversal configurable request catalog and multi-step workflow queue.
import { badge } from '../../../../packages/ui/src/kit.ts';
import type { Tone } from '../../../../packages/ui/src/kit.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { stepPermissions } from './engine.ts';
import type { requestWorkspace } from './engine.ts';

type Data = Awaited<ReturnType<typeof requestWorkspace>>;

const states: Record<string, { label: Text; tone: Tone }> = {
  submitted: { label: ['En cours d’examen', 'قيد الدراسة'], tone: 'neutral' },
  'needs-info': { label: ['Complément demandé', 'مطلوب استكمال'], tone: 'warn' },
  approved: { label: ['Approuvée', 'مصادق عليها'], tone: 'ok' },
  rejected: { label: ['Refusée', 'مرفوضة'], tone: 'danger' },
};

const permSelect = (lang: Language, name: string, label: Text, optional = false) =>
  `<div class="field"><label>${t(lang, label)}<select name="${name}"${optional ? '' : ' required'}>` +
  (optional ? `<option value="">${t(lang, ['Aucune deuxième étape', 'بدون مرحلة ثانية'])}</option>` : '') +
  stepPermissions.map((p) => `<option value="${p}">${esc(p)}</option>`).join('') + '</select></label></div>';

export function requestsPage(lang: Language, recette: boolean, data: Data, error?: string) {
  const activeCatalog = data.catalog.filter((c) => c.active);
  const catalogForm = data.canManageCatalog
    ? `<details class="panel"><summary><strong>${t(lang, ['Configurer un type de demande', 'إعداد نوع طلب جديد'])}</strong></summary>` +
      `<form action="/requests/catalog?lang=${lang}" method="post"><input type="hidden" name="action" value="catalog.create">` +
      field(lang, 'code', ['Code stable', 'الرمز الثابت'], 'required maxlength="40" pattern="[a-z0-9][a-z0-9\\-]{0,39}" dir="ltr"') +
      field(lang, 'labelFr', ['Intitulé (FR)', 'التسمية بالفرنسية'], 'required maxlength="120"') +
      field(lang, 'labelAr', ['Intitulé (AR)', 'التسمية بالعربية'], 'required maxlength="120" dir="rtl"') +
      permSelect(lang, 'step1Permission', ['Habilitation étape 1', 'صلاحية المرحلة 1']) +
      permSelect(lang, 'step2Permission', ['Habilitation étape 2 (facultative)', 'صلاحية المرحلة 2 (اختيارية)'], true) +
      `<label><input type="checkbox" name="attachmentRequired" value="yes"> ${t(lang, ['Pièce justificative obligatoire', 'وثيقة ثبوتية إلزامية'])}</label>` +
      field(lang, 'reference', ['Référence de la décision', 'مرجع القرار'], 'required maxlength="120"') +
      `<button>${t(lang, ['Enregistrer au catalogue', 'حفظ في الفهرس'])}</button></form></details>`
    : '';

  const submitForm = activeCatalog.length
    ? `<section class="panel"><h2>${t(lang, ['Déposer une demande', 'تقديم طلب'])}</h2>` +
      `<form action="/requests/command?lang=${lang}" method="post"><input type="hidden" name="action" value="request.submit">` +
      `<div class="field"><label>${t(lang, ['Type de demande', 'نوع الطلب'])}<select name="catalogId" required>` +
      activeCatalog.map((c) => `<option value="${esc(c.id)}">${esc(lang === 'ar' ? c.labelAr : c.labelFr)} (${c.steps.length})</option>`).join('') +
      '</select></label></div>' +
      field(lang, 'title', ['Objet', 'الموضوع'], 'required maxlength="160"') +
      field(lang, 'details', ['Détails de la demande', 'تفاصيل الطلب'], 'required maxlength="2000"') +
      `<button>${t(lang, ['Soumettre la demande', 'إرسال الطلب'])}</button></form></section>`
    : `<p class="panel">${t(lang, ['Aucun type de demande actif dans le catalogue.', 'لا يوجد نوع طلب مفعل في الفهرس.'])}</p>`;

  const list = data.requests.length
    ? `<ul>${data.requests.map((r) => {
      const st = states[r.state] ?? states.submitted!;
      const catLabel = r.catalog ? (lang === 'ar' ? r.catalog.labelAr : r.catalog.labelFr) : '';
      const files = r.files.length
        ? `<br>${t(lang, ['Pièces jointes', 'الوثائق المرفقة'])} : ` +
          r.files.map((f) => `<a href="/requests/files/${esc(f.id)}"><bdi dir="ltr">${esc(f.mime)} · ${esc(f.sha256.slice(0, 10))}</bdi></a>`).join(' · ')
        : '';
      const upload = r.state !== 'approved' && r.state !== 'rejected'
        ? `<details><summary>${t(lang, ['Joindre une pièce (PDF/image)', 'إرفاق وثيقة (PDF/صورة)'])}</summary>` +
          `<form action="/requests/files/${esc(r.id)}?lang=${lang}" method="post" enctype="multipart/form-data">` +
          `<input type="file" name="file" accept="application/pdf,image/png,image/jpeg" required>` +
          `<button>${t(lang, ['Joindre', 'إرفاق'])}</button></form></details>`
        : '';
      const resubmit = r.canResubmit
        ? `<form action="/requests/command?lang=${lang}" method="post"><input type="hidden" name="action" value="request.resubmit">` +
          `<input type="hidden" name="requestId" value="${esc(r.id)}">` +
          field(lang, 'details', ['Complément / précision', 'استكمال / توضيح'], `required maxlength="2000" value="${esc(r.details)}"`) +
          `<button>${t(lang, ['Resoumettre', 'إعادة الإرسال'])}</button></form>`
        : '';
      const decisions = r.canDecide
        ? `<details><summary>${t(lang, ['Statuer sur cette étape', 'البت في هذه المرحلة'])}</summary>` +
          `<form action="/requests/command?lang=${lang}" method="post"><input type="hidden" name="action" value="request.approve-step">` +
          `<input type="hidden" name="requestId" value="${esc(r.id)}">` +
          field(lang, 'note', ['Avis (facultatif)', 'ملاحظة (اختياري)'], 'maxlength="500"') +
          field(lang, 'reference', ['Référence', 'المرجع'], 'required maxlength="120"') +
          `<button>${t(lang, ['Valider l’étape', 'المصادقة على المرحلة'])}</button></form>` +
          `<form action="/requests/command?lang=${lang}" method="post"><input type="hidden" name="action" value="request.request-info">` +
          `<input type="hidden" name="requestId" value="${esc(r.id)}">` +
          field(lang, 'note', ['Complément attendu', 'الاستكمال المطلوب'], 'required maxlength="500"') +
          `<button>${t(lang, ['Demander un complément', 'طلب استكمال'])}</button></form>` +
          `<form action="/requests/command?lang=${lang}" method="post"><input type="hidden" name="action" value="request.reject">` +
          `<input type="hidden" name="requestId" value="${esc(r.id)}">` +
          field(lang, 'note', ['Motif du refus', 'سبب الرفض'], 'required maxlength="500"') +
          field(lang, 'reference', ['Référence', 'المرجع'], 'required maxlength="120"') +
          `<button>${t(lang, ['Refuser', 'رفض'])}</button></form></details>`
        : '';
      return `<li class="panel"><strong dir="auto">${esc(r.title)}</strong> ${badge(t(lang, st.label), st.tone)} ` +
        `· <bdi>${esc(catLabel)}</bdi> · <bdi dir="ltr">${r.current_step}/${r.total_steps}</bdi>` +
        `<br><bdi>${esc(r.details)}</bdi>${files}${upload}${resubmit}${decisions}</li>`;
    }).join('')}</ul>`
    : `<p>${t(lang, ['Aucune demande enregistrée.', 'لا توجد طلبات مسجلة.'])}</p>`;

  const body = notice(lang, error) + catalogForm + submitForm +
    `<section><h2>${t(lang, ['Suivi des demandes', 'متابعة الطلبات'])}</h2>${list}</section>`;
  return page(lang, ['Demandes et circuits de validation', 'الطلبات ومسارات المصادقة'], body, recette, '/governance');
}
