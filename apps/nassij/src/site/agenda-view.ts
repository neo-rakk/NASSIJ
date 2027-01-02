// Choosing what the public agenda shows, one record at a time.
import { action, button, hidden } from '../identity/view.ts';
import { esc, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { Listing, Source } from './agenda.ts';
import type { MediaRow } from './queries.ts';

const arabic = 'lang="ar" dir="rtl"';
const value = (text: unknown) => text === null || text === undefined ? '' : esc(String(text));
const input = (lang: Language, name: string, label: Text, current: unknown, attrs = '') =>
  `<label>${t(lang, label)}<input name="${name}" value="${value(current)}" ${attrs}></label>`;
const check = (lang: Language, name: string, label: Text, on: unknown) =>
  `<p><label class="check"><input type="checkbox" name="${name}" value="yes"${on ? ' checked' : ''}> ${t(lang, label)}</label></p>`;
const select = (lang: Language, name: string, label: Text, options: [string, string][], current: unknown) =>
  `<label>${t(lang, label)}<select name="${name}">${options.map(([id, text]) =>
    `<option value="${esc(id)}"${id === (current ?? '') ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
const command = (lang: Language, name: string, content: string, submit: Text) =>
  action(lang, '/communication/command', hidden('action', name) + content + button(lang, submit));
const local = (instant: string | undefined) => instant
  ? new Date(Date.parse(instant.replace(' ', 'T') + 'Z') + 3_600_000).toISOString().slice(0, 16) : '';

export function agendaPage(lang: Language, recette: boolean, data: {
  sources: Source[]; listings: Map<string, Listing>; publish: boolean; media: MediaRow[];
}, error?: string, selected?: string) {
  const entries = data.sources.map((source) => {
    const listing = data.listings.get(source.id);
    const when = local(source.starts_at).replace('T', ' ').slice(0, source.kind === 'session' ? 16 : 10);
    const form = !data.publish ? '' : command(lang, 'listing.save', hidden('sourceId', source.id) + hidden('kind', source.kind) +
      input(lang, 'titleFr', ['Titre public (français)', 'العنوان العمومي (بالفرنسية)'], listing ? listing.title_fr : source.title_fr, 'maxlength="160"') +
      input(lang, 'titleAr', ['Titre public (arabe)', 'العنوان العمومي (بالعربية)'], listing ? listing.title_ar : source.title_ar, `maxlength="160" ${arabic}`) +
      input(lang, 'summaryFr', ['Présentation (français)', 'التعريف (بالفرنسية)'], listing?.summary_fr, 'maxlength="600"') +
      input(lang, 'summaryAr', ['Présentation (arabe)', 'التعريف (بالعربية)'], listing?.summary_ar, `maxlength="600" ${arabic}`) +
      select(lang, 'audience', ['Lecteurs', 'القراء'], [['public', t(lang, ['Tout le monde', 'الجميع'])],
        ['members', t(lang, ['Adhérents connectés', 'المنخرطون المتصلون'])]], listing?.audience ?? 'public') +
      input(lang, 'publishAt', ['Visible à partir du (heure d’Alger, facultatif)', 'يظهر ابتداء من (بتوقيت الجزائر، اختياري)'],
        local(listing?.publish_at), 'type="datetime-local"') +
      select(lang, 'mediaId', ['Image (avec accord de publication)', 'الصورة (بموافقة على النشر)'],
        [['', t(lang, ['Aucune', 'بدون'])], ...data.media.filter((item) => item.mime.startsWith('image/')).map((item) => [item.id, item.alt_fr] as [string, string])], listing?.media_id) +
      input(lang, 'videoUrl', ['Lien vidéo YouTube ou Vimeo (https)', 'رابط فيديو يوتيوب أو فيميو (https)'], listing?.video_url,
        'type="url" maxlength="300" dir="ltr"') +
      check(lang, 'featured', ['Mettre à la une', 'إبراز'], listing?.featured) +
      check(lang, 'postponed', ['Annoncé comme reporté', 'معلن كمؤجل'], listing?.postponed),
      listing ? ['Mettre à jour', 'تحديث'] : ['Afficher sur le site public', 'إظهار في الموقع العمومي']);
    return `<li><details class="panel" id="s-${esc(source.id)}"${source.id === selected ? ' open' : ''}><summary><bdi dir="ltr">${esc(when)}</bdi> · <bdi>${esc(source.label)}</bdi>${
      listing ? ' · ' + t(lang, ['affiché', 'معروض']) : ''}</summary>${listing ? `<p><a href="/communication/agenda/preview/${
      esc(source.id)}?lang=${lang}" target="_blank">${t(lang, ['Aperçu', 'معاينة'])}</a></p>` : ''}${form}${listing && data.publish
      ? command(lang, 'listing.remove', hidden('sourceId', source.id), ['Retirer du site', 'سحب من الموقع']) : ''}</details></li>`;
  }).join('');
  return page(lang, ['Agenda du site public', 'رزنامة الموقع العمومي'], notice(lang, error) +
    `<p><a href="/communication?lang=${lang}">${t(lang, ['Retour au site et aux publications', 'العودة إلى الموقع والمنشورات'])}</a></p>` +
    '<p>' + t(lang, ['Rien n’apparaît sans votre choix. Les dates, le lieu et les annulations viennent de la fiche ; aucun participant n’est nommé.',
      'لا يظهر شيء دون اختياركم. التواريخ والمكان والإلغاءات تأتي من البطاقة، ولا يذكر اسم أي مشارك.']) + '</p>' +
    (entries ? `<ul>${entries}</ul>` : '<p>' + t(lang, ['Aucune séance ni campagne à venir.', 'لا توجد حصص ولا حملات قادمة.']) + '</p>'), recette);
}
