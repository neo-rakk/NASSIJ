import { action, button, dateLine, hidden } from '../identity/view.ts';
import { localised } from '../site/view.ts';
import { richText } from '../site/text.ts';
import { esc, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { Received, SenderRegister } from './queries.ts';

const arabic = 'lang="ar" dir="rtl"';
const home = (lang: Language) => `<p><a href="/identity?lang=${lang}">${t(lang, ['Mon dossier', 'ملفي'])}</a></p>`;

export function inboxPage(lang: Language, recette: boolean, messages: Received[]) {
  const items = messages.map((message) => {
    const subject = localised(lang, message.subject_fr, message.subject_ar);
    const content = localised(lang, message.body_fr, message.body_ar);
    return `<li class="panel"><h2${subject.attrs}>${esc(subject.text)}</h2><p>${dateLine(message.created_at)}
${message.read_at ? '' : ' · <strong>' + t(lang, ['Non lu', 'غير مقروءة']) + '</strong>'}</p>
<div${content.attrs}>${richText(content.text)}</div>${message.read_at ? '' : action(lang, '/notifications/read',
      hidden('messageId', message.id) + button(lang, ['Marquer comme lu', 'وضع علامة مقروءة']))}</li>`;
  }).join('');
  return page(lang, ['Mes messages', 'رسائلي'], home(lang) +
    (items ? '<ul>' + items + '</ul>' : '<p>' + t(lang, ['Aucun message.', 'لا توجد رسائل.']) + '</p>'), recette, '/notifications');
}

export function messagesPage(
  lang: Language, recette: boolean, register: SenderRegister, mail: boolean, error?: string,
) {
  const field = (name: string, label: Text, attrs: string) => `<label>${t(lang, label)}<input name="${name}" ${attrs}></label>`;
  const area = (name: string, label: Text, attrs: string) =>
    `<label>${t(lang, label)}<textarea name="${name}" rows="6" ${attrs}></textarea></label>`;
  const targets = (rows: { id: string; label: string }[], audience: string, label: Text) => rows.length
    ? `<optgroup label="${t(lang, label)}">${rows.map((row) =>
      `<option value="${audience}:${esc(row.id)}">${esc(row.label)}</option>`).join('')}</optgroup>` : '';
  const form = action(lang, '/communication/messages', hidden('action', 'message.send') +
    `<label>${t(lang, ['Destinataires', 'المرسل إليهم'])}<select name="recipients" required>
<option value="members">${t(lang, ['Tous les adhérents', 'كل المنخرطين'])}</option>
${targets(register.sections, 'section', ['Une section', 'فرع'])}${targets(register.groups, 'group', ['Un groupe', 'فوج'])}</select></label>` +
    field('subjectFr', ['Objet (français)', 'الموضوع (بالفرنسية)'], 'required maxlength="160"') +
    field('subjectAr', ['Objet (arabe)', 'الموضوع (بالعربية)'], `maxlength="160" ${arabic}`) +
    area('bodyFr', ['Message (français)', 'الرسالة (بالفرنسية)'], 'required maxlength="4000"') +
    area('bodyAr', ['Message (arabe)', 'الرسالة (بالعربية)'], `maxlength="4000" ${arabic}`) +
    field('sendAt', ['Programmer à (heure d’Alger, Pro, facultatif)', 'برمجة الإرسال (بتوقيت الجزائر، برو، اختياري)'],
      'type="datetime-local"') +
    button(lang, ['Envoyer', 'إرسال']));
  const planned = register.campaigns.map((row) => `<li><bdi>${esc(row.subject_fr)}</bdi> · ${dateLine(row.send_at)}${row.failure
    ? ' · <strong>' + t(lang, ['Non envoyée : droits ou destinataires à revoir', 'لم ترسل: راجعوا الصلاحيات أو المرسل إليهم']) + '</strong>'
    : ''}${action(lang, '/communication/messages', hidden('action', 'campaign.cancel') + hidden('campaignId', row.id) +
      button(lang, ['Annuler la programmation', 'إلغاء البرمجة']))}</li>`).join('');
  const sent = register.sent.map((row) => `<li><bdi>${esc(row.subject_fr)}</bdi> · ${dateLine(row.created_at)} ·
${row.total} ${t(lang, ['comptes destinataires', 'حساب مرسل إليه'])} · ${row.seen} ${t(lang, ['lus', 'مقروءة'])}
(${row.total ? Math.round(Number(row.seen) * 100 / row.total) : 0} %) ·
${row.mailed} ${t(lang, ['courriels remis à l’envoi', 'رسالة إلكترونية أحيلت للإرسال'])} ·
${row.failed} ${t(lang, ['en échec', 'فاشلة'])} · ${row.uncertain} ${t(lang, ['remise incertaine, à vérifier', 'تسليم غير مؤكد، يتطلب التحقق'])}${row.unreached ? ' · <strong>' + row.unreached + ' ' +
    t(lang, ['personnes sans compte : à prévenir autrement', 'أشخاص بلا حساب: يجب إعلامهم بوسيلة أخرى']) + '</strong>' : ''}</li>`).join('');
  const contacts = register.contacts.map((row) => `<li><h3><bdi>${esc(row.subject)}</bdi></h3>
<p><bdi>${esc(row.name)}</bdi> · <a href="mailto:${esc(row.email)}"><bdi>${esc(row.email)}</bdi></a> · ${dateLine(row.created_at)}
${row.handled_at ? ' · ' + t(lang, ['Traité', 'تمت المعالجة']) : ''}</p><p dir="auto">${esc(row.body).replaceAll('\n', '<br>')}</p>
${row.handled_at ? '' : action(lang, '/communication/messages', hidden('action', 'contact.handle') + hidden('requestId', row.id) +
    button(lang, ['Marquer comme traité', 'وضع علامة معالجة']))}${action(lang, '/communication/messages',
    hidden('action', 'contact.erase') + hidden('requestId', row.id) + button(lang, ['Effacer définitivement', 'حذف نهائي']))}</li>`).join('');
  return page(lang, ['Messages et contacts', 'الرسائل والاتصالات'], notice(lang, error) + home(lang) +
    (mail ? '' : '<p class="notice">' + t(lang, ['L’envoi de courriels n’est pas configuré : les messages se lisent dans l’espace personnel.',
      'إرسال البريد غير مهيأ: تقرأ الرسائل في الفضاء الشخصي.']) + '</p>') +
    `<h2>${t(lang, ['Nouveau message', 'رسالة جديدة'])}</h2>${form}
${planned ? '<h2>' + t(lang, ['Envois programmés', 'الإرسال المبرمج']) +
    '</h2><ul>' + planned + '</ul>' : ''}
<h2>${t(lang, ['Messages envoyés', 'الرسائل المرسلة'])}</h2><ul>${sent}</ul>
<details><summary>${t(lang, ['Conservation : effacer les anciens messages', 'الحفظ: محو الرسائل القديمة'])}</summary>
<p>${t(lang, ['Aucune durée n’est présumée. Les messages antérieurs à la date choisie et leurs accusés de lecture sont effacés définitivement ; le journal garde la date et la décision.',
    'لا تفترض أي مدة. تمحى نهائيا الرسائل السابقة للتاريخ المختار وإشعارات قراءتها، ويحتفظ السجل بالتاريخ والقرار.'])}</p>
${action(lang, '/communication/messages', hidden('action', 'message.purge') +
    field('before', ['Effacer les messages antérieurs au', 'محو الرسائل السابقة لتاريخ'], 'type="date" required') +
    field('reference', ['Décision ou règle interne appliquée', 'القرار أو القاعدة الداخلية المطبقة'], 'required maxlength="140"') +
    '<p><label class="check"><input type="checkbox" name="confirm" value="yes" required> ' +
    t(lang, ['Je confirme l’effacement définitif', 'أؤكد المحو النهائي']) + '</label></p>' +
    button(lang, ['Effacer', 'محو']))}</details>
<h2>${t(lang, ['Demandes reçues du site', 'الطلبات الواردة من الموقع'])}</h2><ul>${contacts}</ul>`, recette, '/communication/messages');
}

export function contactForm(lang: Language, state?: { sent?: boolean; error?: string }) {
  const field = (name: string, label: Text, attrs: string) => `<label>${t(lang, label)}<input name="${name}" ${attrs}></label>`;
  if (state?.sent) {
    return `<h1>${t(lang, ['Nous écrire', 'راسلونا'])}</h1><p role="status">${t(lang, ['Votre message est enregistré.', 'تم تسجيل رسالتكم.'])}</p>`;
  }
  return `<h1>${t(lang, ['Nous écrire', 'راسلونا'])}</h1>${notice(lang, state?.error)}
<form class="panel" action="/site/contact?lang=${lang}" method="post">
${field('name', ['Nom', 'الاسم'], 'required maxlength="120" autocomplete="name"')}
${field('email', ['Adresse électronique', 'البريد الإلكتروني'], 'type="email" required maxlength="254" autocomplete="email"')}
${field('subject', ['Objet', 'الموضوع'], 'required maxlength="160"')}
<label>${t(lang, ['Message', 'الرسالة'])}<textarea name="body" rows="8" required maxlength="3000"></textarea></label>
<div class="trap" aria-hidden="true"><label>Site<input name="website" tabindex="-1" autocomplete="off"></label></div>
<p><label class="check"><input type="checkbox" name="consent" value="yes" required> ${t(lang, [
    'J’accepte que ces informations servent à me répondre.', 'أوافق على استعمال هذه المعلومات للرد علي.'])}</label></p>
<button>${t(lang, ['Envoyer', 'إرسال'])}</button></form>`;
}
