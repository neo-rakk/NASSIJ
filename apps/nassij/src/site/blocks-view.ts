// The block editor: plain forms, no markup to learn and no script needed.
import { action, button, hidden } from '../identity/view.ts';
import { esc, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { dataBlocks, freeBlocks, itemBlocks, linkTargets, maxItems, maxPictures, variants } from './blocks.ts';
import type { Block, BlockType } from './blocks.ts';
import type { MediaRow } from './queries.ts';

export const blockNames: Record<BlockType, Text> = {
  about: ['Présentation', 'التعريف'], news: ['Actualités', 'الأخبار'], events: ['Agenda à venir', 'الأحداث القادمة'],
  offers: ['Inscriptions ouvertes', 'التسجيلات المفتوحة'], sections: ['Sections et activités', 'الفروع والنشاطات'],
  contact: ['Contact', 'الاتصال'], text: ['Texte et image', 'نص وصورة'], steps: ['Bénéfices et fonctionnement', 'المزايا وطريقة العمل'],
  proof: ['Réalisations vérifiées', 'إنجازات موثقة'], team: ['Encadrement et équipe', 'التأطير والفريق'],
  partners: ['Partenaires', 'الشركاء'], practical: ['Lieux et horaires', 'الأماكن والمواقيت'], faq: ['Questions fréquentes', 'أسئلة متكررة'],
  gallery: ['Galerie de photos', 'معرض الصور'], documents: ['Documents à télécharger', 'وثائق للتحميل'], cta: ['Appel à l’action', 'دعوة إلى المشاركة'],
};
const targetNames: Record<typeof linkTargets[number], Text> = {
  offers: ['Les inscriptions', 'التسجيلات'], contact: ['Le contact', 'الاتصال'], events: ['Le calendrier', 'الرزنامة'],
  news: ['Les actualités', 'الأخبار'],
};
const variantNames: Record<typeof variants[number], Text> = {
  plain: ['Simple', 'بسيط'], framed: ['Encadré', 'مؤطر'], accent: ['Mis en valeur', 'بارز'],
};
const arabic = 'lang="ar" dir="rtl"';
const value = (text: string | undefined) => esc(text ?? '');
const input = (lang: Language, name: string, label: Text, current: string | undefined, attrs = '') =>
  `<label>${t(lang, label)}<input name="${name}" value="${value(current)}" ${attrs}></label>`;
const area = (lang: Language, name: string, label: Text, current: string | undefined, attrs = '') =>
  `<label>${t(lang, label)}<textarea name="${name}" rows="4" ${attrs}>${value(current)}</textarea></label>`;
const select = (lang: Language, name: string, label: Text, options: [string, string][], current: string | undefined, none: Text) =>
  `<label>${t(lang, label)}<select name="${name}"><option value="">${t(lang, none)}</option>${options.map(([id, text]) =>
    `<option value="${esc(id)}"${id === current ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
const command = (lang: Language, name: string, content: string, submit: Text) =>
  action(lang, '/communication/command', hidden('action', name) + content + button(lang, submit));

const isPicture = (item: MediaRow) => item.mime.startsWith('image/');
const choices = (media: MediaRow[], pictures: boolean) => media.filter((item) => isPicture(item) === pictures)
  .map((item) => [item.id, item.alt_fr] as [string, string]);

function items(lang: Language, block: Block, media: MediaRow[]) {
  return Array.from({ length: maxItems }, (_, index) => {
    const item = block.items?.[index];
    const name = (field: string) => 'item' + index + field;
    return `<fieldset><legend>${t(lang, ['Élément', 'عنصر'])} ${index + 1}</legend>` +
      input(lang, name('titleFr'), ['Titre (français)', 'العنوان (بالفرنسية)'], item?.titleFr, 'maxlength="120"') +
      input(lang, name('titleAr'), ['Titre (arabe)', 'العنوان (بالعربية)'], item?.titleAr, `maxlength="120" ${arabic}`) +
      area(lang, name('textFr'), ['Texte (français)', 'النص (بالفرنسية)'], item?.textFr, 'maxlength="600"') +
      area(lang, name('textAr'), ['Texte (arabe)', 'النص (بالعربية)'], item?.textAr, `maxlength="600" ${arabic}`) +
      (block.type === 'team' || block.type === 'partners' ? select(lang, name('mediaId'),
        block.type === 'team' ? ['Photo (avec accord)', 'الصورة (بموافقة)'] : ['Logo (avec accord)', 'الشعار (بموافقة)'],
        choices(media, true), item?.mediaId, ['Aucune', 'بدون']) : '') +
      (block.type === 'partners' ? input(lang, name('url'), ['Site du partenaire (https)', 'موقع الشريك (https)'], item?.url,
        'type="url" maxlength="200" dir="ltr"') : '') + '</fieldset>';
  }).join('');
}

function editForm(lang: Language, block: Block, media: MediaRow[]) {
  const free = (freeBlocks as readonly string[]).includes(block.type);
  return command(lang, 'layout.edit', hidden('blockId', block.id) +
    input(lang, 'titleFr', ['Titre affiché (français)', 'العنوان الظاهر (بالفرنسية)'], block.titleFr, 'maxlength="80"') +
    input(lang, 'titleAr', ['Titre affiché (arabe)', 'العنوان الظاهر (بالعربية)'], block.titleAr, `maxlength="80" ${arabic}`) +
    (free ? area(lang, 'textFr', ['Texte d’introduction (français)', 'نص تمهيدي (بالفرنسية)'], block.textFr, 'maxlength="2000"') +
      area(lang, 'textAr', ['Texte d’introduction (arabe)', 'نص تمهيدي (بالعربية)'], block.textAr, `maxlength="2000" ${arabic}`) : '') +
    (itemBlocks.includes(block.type) ? items(lang, block, media) : '') +
    (block.type === 'documents' ? '<p>' + t(lang, ['Ajoutez d’abord le fichier PDF dans « Images et documents », avec l’accord de publication. Tout le monde pourra le télécharger.',
      'أضيفوا أولا ملف PDF في « الصور والوثائق » مع الإذن بالنشر. يمكن للجميع تحميله.']) + '</p>' + Array.from({ length: maxItems }, (_, index) =>
      select(lang, 'file' + index, ['Document', 'وثيقة'], choices(media, false), block.files?.[index], ['Aucun', 'بدون'])).join('') : '') +
    (block.type === 'text' ? select(lang, 'mediaId', ['Image', 'الصورة'], choices(media, true), block.mediaId,
      ['Aucune', 'بدون']) : '') +
    (block.type === 'gallery' ? '<p>' + t(lang, ['Les légendes sont les descriptions saisies dans la bibliothèque d’images.',
      'التعليقات هي الأوصاف المدخلة في مكتبة الصور.']) + '</p>' + Array.from({ length: maxPictures }, (_, index) =>
      select(lang, 'image' + index, ['Photo', 'صورة'], choices(media, true), block.images?.[index],
        ['Aucune', 'بدون'])).join('') : '') +
    (block.type === 'cta' ? select(lang, 'target', ['Le bouton mène vers', 'الزر يؤدي إلى'],
      linkTargets.map((name) => [name, t(lang, targetNames[name])]), block.target, ['Aucun bouton', 'بدون زر']) +
      input(lang, 'buttonFr', ['Texte du bouton (français)', 'نص الزر (بالفرنسية)'], block.buttonFr, 'maxlength="40"') +
      input(lang, 'buttonAr', ['Texte du bouton (arabe)', 'نص الزر (بالعربية)'], block.buttonAr, `maxlength="40" ${arabic}`) : '') +
    select(lang, 'variant', ['Apparence', 'المظهر'], variants.map((name) => [name, t(lang, variantNames[name])]),
      block.variant, ['Par défaut', 'افتراضي']),
    ['Enregistrer ce bloc', 'حفظ هذا القسم']);
}

export function blocksPage(
  lang: Language, recette: boolean, data: { blocks: Block[]; drafted: boolean; publish: boolean; media: MediaRow[] }, error?: string,
) {
  const step = (block: Block, name: string, label: Text, extra = '') =>
    `<form class="nj-inline" method="post" action="/communication/command?lang=${lang}">${hidden('action', name) + hidden('blockId', block.id) + extra}`+
    `<button class="secondary">${t(lang, label)}</button></form>`;
  const list = data.blocks.map((block, index) => {
    const single = (dataBlocks as readonly string[]).includes(block.type);
    return `<li><details class="panel"><summary>${t(lang, blockNames[block.type])}${block.titleFr ? ' · <bdi>' + esc(block.titleFr) + '</bdi>' : ''}${block.hidden ? ' · ' + t(lang, ['masqué', 'مخفي']) : ''}</summary>` +
      editForm(lang, block, data.media) + '<div class="nj-actions">' +
      (index ? step(block, 'layout.move', ['Monter', 'إلى الأعلى'], hidden('direction', 'up')) : '') +
      (index < data.blocks.length - 1 ? step(block, 'layout.move', ['Descendre', 'إلى الأسفل'], hidden('direction', 'down')) : '') +
      step(block, 'layout.toggle', block.hidden ? ['Afficher', 'إظهار'] : ['Masquer', 'إخفاء']) +
      (single ? '' : step(block, 'layout.duplicate', ['Dupliquer', 'نسخ'])) +
      step(block, 'layout.remove', ['Retirer', 'حذف']) + '</div></details></li>';
  }).join('');
  const available = [...dataBlocks.filter((type) => !data.blocks.some((block) => block.type === type)), ...freeBlocks];
  return page(lang, ['Blocs de la page d’accueil', 'أقسام الصفحة الرئيسية'], notice(lang, error) +
    `<p><a href="/communication?lang=${lang}">${t(lang, ['Retour au site et aux publications', 'العودة إلى الموقع والمنشورات'])}</a> · ` +
    `<a href="/communication/blocks/preview?lang=ar" target="_blank">${t(lang, ['Aperçu en arabe', 'معاينة بالعربية'])}</a> · ` +
    `<a href="/communication/blocks/preview?lang=fr" target="_blank">${t(lang, ['Aperçu en français', 'معاينة بالفرنسية'])}</a></p>` +
    '<p role="status">' + t(lang, data.drafted ? ['Brouillon en cours : les visiteurs voient encore la version publiée.', 'مسودة قيد الإعداد: يرى الزوار النسخة المنشورة.']
      : ['La page affiche la version publiée.', 'تعرض الصفحة النسخة المنشورة.']) + '</p>' +
    '<p>' + t(lang, ['N’annoncez que des informations vraies, avec l’accord des personnes citées. Les mentions du pied de page restent toujours affichées.',
      'لا تنشروا إلا معلومات صحيحة وبموافقة الأشخاص المذكورين. تبقى بيانات أسفل الصفحة معروضة دائما.']) + '</p>' +
    `<ol>${list}</ol>` +
    command(lang, 'layout.add', `<label>${t(lang, ['Ajouter un bloc', 'إضافة قسم'])}<select name="type">${available.map((type) =>
      `<option value="${type}">${t(lang, blockNames[type])}</option>`).join('')}</select></label>`, ['Ajouter', 'إضافة']) +
    (data.drafted ? (data.publish ? command(lang, 'layout.publish', '', ['Publier ces blocs', 'نشر هذه الأقسام']) : '') +
      command(lang, 'layout.discard', '', ['Abandonner le brouillon', 'التخلي عن المسودة']) : ''), recette);
}
