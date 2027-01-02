// The editors' workspace. Plain forms: everything works without script.
import { action, button, hidden } from '../identity/view.ts';
import { esc, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { corners, densities, fonts, heroTargets, homeBlocks, socialNetworks, templates } from './content.ts';
import type { PageRow, PostRow, Register } from './queries.ts';
import { pageTemplateIds, pageTemplates } from './page-templates.ts';

const states: Record<string, Text> = {
  draft: ['Brouillon', 'مسودة'], published: ['Publié', 'منشور'], archived: ['Archivé', 'مؤرشف'],
};
const fontNames: Record<typeof fonts[number], Text> = {
  system: ['Moderne', 'عصري'], serif: ['Classique', 'كلاسيكي'], rounded: ['Arrondi', 'دائري'],
};
const templateNames: Record<typeof templates[number], Text> = {
  classic: ['Classique : titre et image côte à côte', 'كلاسيكي: العنوان والصورة جنباً إلى جنب'],
  banner: ['Bannière : grande image au-dessus', 'لافتة: صورة كبيرة في الأعلى'],
  columns: ['Colonnes : blocs sur deux colonnes', 'أعمدة: الأقسام في عمودين'],
};
const targetNames: Record<typeof heroTargets[number], Text> = {
  offers: ['S’inscrire (si des inscriptions sont ouvertes)', 'التسجيل (عند فتح التسجيلات)'], contact: ['Nous écrire', 'مراسلتنا'],
  events: ['Le calendrier', 'الرزنامة'], news: ['Les actualités', 'الأخبار'],
};
const cornerNames: Record<typeof corners[number], Text> = {
  soft: ['Adoucis', 'ملطفة'], square: ['Droits', 'مستقيمة'], round: ['Très arrondis', 'مستديرة جداً'],
};
const densityNames: Record<typeof densities[number], Text> = {
  normal: ['Normal', 'عادي'], compact: ['Resserré', 'متقارب'], airy: ['Aéré', 'متباعد'],
};
// Snippets the script inserts into the text being written; the syntax is also explained for use without script.
const snippets: [Text, string][] = [
  [['Titre', 'عنوان'], '## '], [['Sous-titre', 'عنوان فرعي'], '### '], [['Liste', 'قائمة'], '- '],
  [['Liste numérotée', 'قائمة مرقمة'], '1. '], [['Citation', 'اقتباس'], '> '], [['Encadré', 'إطار تنبيه'], '! '],
  [['Bouton', 'زر'], '=> Libellé | https://'], [['Séparateur', 'فاصل'], '---'],
  [['Deux colonnes (Pro)', 'عمودان (برو)'], '|| Gauche | Droite'],
];
const writing = (lang: Language) => '<p class="nj-insert" hidden>' + snippets.map(([label, text]) =>
  `<button type="button" class="secondary" data-insert="${esc(text)}">${t(lang, label)}</button>`).join(' ') + '</p>' +
  '<p>' + t(lang, ['Un paragraphe par bloc, séparé par une ligne vide. Repères en début de ligne : ',
    'كل قسم في فقرة يفصلها سطر فارغ. علامات في بداية السطر: ']) + '<bdi dir="ltr">## ### - 1. > ! =&gt; ---</bdi></p>';
const textPreview = (lang: Language) =>
  `<button class="secondary" formaction="/communication/preview-text?lang=${lang}" formtarget="_blank">${t(lang,
    ['Aperçu du texte', 'معاينة النص'])}</button>`;
const blockNames: Record<typeof homeBlocks[number], Text> = {
  about: ['Présentation', 'التعريف'], news: ['Actualités', 'الأخبار'], events: ['Calendrier', 'الرزنامة'], offers: ['Inscriptions ouvertes', 'التسجيلات المفتوحة'],
  sections: ['Sections', 'الفروع'], contact: ['Contact', 'الاتصال'],
};
const value = (text: unknown) => text === null || text === undefined ? '' : esc(String(text));
const input = (lang: Language, name: string, label: Text, current: unknown, attrs = '') =>
  `<label>${t(lang, label)}<input name="${name}" value="${value(current)}" ${attrs}></label>`;
const area = (lang: Language, name: string, label: Text, current: unknown, attrs = '') =>
  `<label>${t(lang, label)}<textarea name="${name}" rows="6" ${attrs}>${value(current)}</textarea></label>`;
const arabic = 'lang="ar" dir="rtl"';
const check = (lang: Language, name: string, label: Text, on: unknown) =>
  `<p><label class="check"><input type="checkbox" name="${name}" value="yes"${on ? ' checked' : ''}> ${t(lang, label)}</label></p>`;
const choose = (lang: Language, name: string, label: Text, options: [string, string][], current: unknown, none?: Text) =>
  `<label>${t(lang, label)}<select name="${name}">${none ? `<option value="">${t(lang, none)}</option>` : ''}${options.map(([id, text]) =>
    `<option value="${esc(id)}"${id === current ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
const command = (lang: Language, name: string, content: string, submit: Text) =>
  action(lang, '/communication/command', hidden('action', name) + content + button(lang, submit));
const block = (lang: Language, title: Text, content: string, open = false) =>
  `<details class="panel"${open ? ' open' : ''}><summary>${t(lang, title)}</summary>${content}</details>`;
// Stored instants are UTC; Algeria is UTC+1 throughout the year.
const localInput = (instant: string | null | undefined) => instant
  ? new Date(Date.parse(instant.replace(' ', 'T') + 'Z') + 3_600_000).toISOString().slice(0, 16) : '';

function stateForms(lang: Language, name: string, key: string, id: string, state: string) {
  const next: [string, Text][] = state === 'published'
    ? [['draft', ['Retirer de la publication', 'سحب من النشر']], ['archived', ['Archiver', 'أرشفة']]]
    : [['published', ['Publier', 'نشر']], ...state === 'draft' ? [['archived', ['Archiver', 'أرشفة']] as [string, Text]] : []];
  // Small buttons beside the title, not one boxed form each.
  return '<div class="nj-actions">' + next.map(([to, label]) => 
    `<form class="nj-inline" method="post" action="/communication/command?lang=${lang}">${hidden('action', name) + hidden(key, id) + hidden('state', to)}`+
    `<button class="secondary">${t(lang, label)}</button></form>`).join('') + '</div>';
}

function settingsForm(lang: Language, register: Register, optionalSignature: boolean) {
  const s = register.draft ?? register.site.settings;
  const accent = register.draft?.accent ?? register.site.accent;
  const media = pictures(register);
  const send = (name: string, label: Text, attrs = '') =>
    `<button name="action" value="${name}"${attrs}>${t(lang, label)}</button>`;
  const networks: Record<typeof socialNetworks[number], Text> = { facebook: ['Facebook (https)', 'فيسبوك (https)'],
    instagram: ['Instagram (https)', 'إنستغرام (https)'], youtube: ['YouTube (https)', 'يوتيوب (https)'],
    website: ['Autre site (https)', 'موقع آخر (https)'] };
  const pending = register.draft ? '<p role="status">' + t(lang, ['Brouillon enregistré : les visiteurs voient encore la présentation publiée.',
    'مسودة محفوظة: يرى الزوار الواجهة المنشورة.']) + '</p>' +
    (register.rights.publish ? command(lang, 'settings.publish', '', ['Publier ce brouillon', 'نشر هذه المسودة']) : '') +
    command(lang, 'settings.discard', '', ['Abandonner ce brouillon', 'التخلي عن هذه المسودة']) : '';
  return pending + action(lang, '/communication/command',
    check(lang, 'enabled', ['Le site public est en ligne', 'الموقع العمومي متاح'], s.enabled) +
    choose(lang, 'defaultLang', ['Première langue du site', 'اللغة الأولى للموقع'],
      [['ar', 'العربية'], ['fr', 'Français']], s.defaultLang) +
    choose(lang, 'ctaTarget', ['Bouton principal de l’accueil', 'الزر الرئيسي في الصفحة الأولى'],
      heroTargets.map((name) => [name, t(lang, targetNames[name])]), s.ctaTarget) +
    choose(lang, 'secondTarget', ['Second bouton de l’accueil (facultatif)', 'زر ثان في الصفحة الأولى (اختياري)'],
      heroTargets.map((name) => [name, t(lang, targetNames[name])]), s.secondTarget, ['Aucun', 'بدون']) +
    input(lang, 'heroTitleFr', ['Grand titre de l’accueil (français, sinon le nom)', 'العنوان الكبير (بالفرنسية، وإلا الاسم)'], s.heroTitleFr, 'maxlength="100"') +
    input(lang, 'heroTitleAr', ['Grand titre de l’accueil (arabe)', 'العنوان الكبير (بالعربية)'], s.heroTitleAr, `maxlength="100" ${arabic}`) +
    input(lang, 'ctaLabelFr', ['Texte du bouton (français, facultatif)', 'نص الزر (بالفرنسية، اختياري)'], s.ctaLabelFr, 'maxlength="40"') +
    input(lang, 'ctaLabelAr', ['Texte du bouton (arabe, facultatif)', 'نص الزر (بالعربية، اختياري)'], s.ctaLabelAr, `maxlength="40" ${arabic}`) +
    input(lang, 'taglineFr', ['Devise (français)', 'الشعار النصي (بالفرنسية)'], s.taglineFr, 'maxlength="160"') +
    input(lang, 'taglineAr', ['Devise (arabe)', 'الشعار النصي (بالعربية)'], s.taglineAr, `maxlength="160" ${arabic}`) +
    area(lang, 'aboutFr', ['Présentation (français)', 'التعريف (بالفرنسية)'], s.aboutFr, 'maxlength="4000"') +
    area(lang, 'aboutAr', ['Présentation (arabe)', 'التعريف (بالعربية)'], s.aboutAr, `maxlength="4000" ${arabic}`) +
    input(lang, 'newsLabelFr', ['Nom de la rubrique d’actualités (français)', 'اسم ركن الأخبار (بالفرنسية)'], s.newsLabelFr, 'maxlength="40"') +
    input(lang, 'newsLabelAr', ['Nom de la rubrique d’actualités (arabe)', 'اسم ركن الأخبار (بالعربية)'], s.newsLabelAr, `maxlength="40" ${arabic}`) +
    input(lang, 'accent', ['Couleur principale', 'اللون الرئيسي'], accent || '#14645c', 'type="color"') +
    input(lang, 'secondary', ['Couleur secondaire (pied de page)', 'اللون الثانوي (أسفل الصفحة)'], s.secondary ?? (accent || '#14645c'), 'type="color"') +
    choose(lang, 'font', ['Police du texte', 'خط النص'], fonts.map((font) => [font, t(lang, fontNames[font])]), s.font) +
    choose(lang, 'headingFont', ['Police des titres', 'خط العناوين'], fonts.map((font) => [font, t(lang, fontNames[font])]), s.headingFont ?? s.font) +
    choose(lang, 'template', ['Modèle de présentation', 'نموذج العرض'], templates.map((name) => [name, t(lang, templateNames[name])]), s.template) +
    choose(lang, 'corners', ['Angles des cartes', 'زوايا البطاقات'], corners.map((name) => [name, t(lang, cornerNames[name])]),
      s.corners ?? 'soft') +
    choose(lang, 'density', ['Espacement des blocs', 'تباعد الأقسام'], densities.map((name) => [name, t(lang, densityNames[name])]),
      s.density ?? 'normal') +
    (s.blocks ? '<p>' + t(lang, ['L’ordre et l’affichage des blocs se règlent dans « Composer la page d’accueil ».',
      'يضبط ترتيب الأقسام وإظهارها في « تركيب الصفحة الرئيسية ».']) + '</p>' : homeFields(lang, s.home ?? [...homeBlocks])) +
    check(lang, 'hideNewsMenu', ['Retirer les actualités du menu', 'إزالة الأخبار من القائمة'], s.hideNewsMenu) +
    check(lang, 'hideEventsMenu', ['Retirer les événements du menu', 'إزالة الأحداث من القائمة'], s.hideEventsMenu) +
    check(lang, 'hideOffersMenu', ['Retirer les inscriptions du menu', 'إزالة التسجيلات من القائمة'], s.hideOffersMenu) +
    choose(lang, 'logoId', ['Logo (français)', 'الشعار (بالفرنسية)'], media, s.logoId, ['Aucun', 'بدون']) +
    choose(lang, 'logoArId', ['Logo arabe (sinon le même)', 'الشعار بالعربية (وإلا نفسه)'], media, s.logoArId, ['Aucun', 'بدون']) +
    choose(lang, 'heroId', ['Image d’accueil', 'صورة الواجهة'], media, s.heroId, ['Aucune', 'بدون']) +
    input(lang, 'address', ['Adresse', 'العنوان'], s.address, 'maxlength="240"') +
    input(lang, 'email', ['Courriel de contact', 'بريد الاتصال'], s.email, 'type="email" maxlength="254"') +
    input(lang, 'phone', ['Téléphone', 'الهاتف'], s.phone, 'type="tel" maxlength="30" dir="ltr"') +
    socialNetworks.map((network) => input(lang, network, networks[network], s[network], 'type="url" maxlength="200" dir="ltr"')).join('') +
    input(lang, 'footerFr', ['Pied de page (français)', 'أسفل الصفحة (بالفرنسية)'], s.footerFr, 'maxlength="300"') +
    input(lang, 'footerAr', ['Pied de page (arabe)', 'أسفل الصفحة (بالعربية)'], s.footerAr, `maxlength="300" ${arabic}`)
    + (optionalSignature ? choose(lang, 'hideNassijSignature', ['Signature de NASSIJ', 'توقيع نسيج'],
      [['no', t(lang, ['Afficher', 'إظهار'])], ['yes', t(lang, ['Masquer', 'إخفاء'])]],
      s.hideNassijSignature ? 'yes' : 'no') : '')
    + '<div class="nj-actions">' + `<button class="secondary" formaction="/communication/preview?lang=${lang}" formtarget="_blank">${t(lang,
      ['Aperçu', 'معاينة'])}</button>` + send('settings.draft', ['Enregistrer le brouillon', 'حفظ المسودة'], ' class="secondary"') +
    (register.rights.publish ? send('settings.save', ['Publier la présentation', 'نشر الواجهة']) : '') + '</div>');
}
const pictures = (register: Register) => register.media.filter((item) => item.mime.startsWith('image/'))
  .map((item) => [item.id, item.alt_fr] as [string, string]);

// Order and visibility of the home page blocks, with plain fields: no script needed.
function homeFields(lang: Language, shown: readonly string[]) {
  const rows = [...homeBlocks].sort((a, b) => (shown.indexOf(a) + 1 || 99) - (shown.indexOf(b) + 1 || 99))
    .map((block, index) => check(lang, 'show_' + block, blockNames[block], shown.includes(block)) +
      input(lang, 'order_' + block, ['Position', 'الترتيب'], index + 1, 'type="number" min="1" max="9"'));
  return `<fieldset><legend>${t(lang, ['Page d’accueil : blocs affichés et ordre', 'الصفحة الرئيسية: الأقسام المعروضة وترتيبها'])}</legend>${rows.join('')}</fieldset>`;
}

function postForm(lang: Language, register: Register, post?: PostRow) {
  const media = pictures(register);
  return command(lang, 'post.save', (post ? hidden('postId', post.id) : '') +
    input(lang, 'titleFr', ['Titre (français)', 'العنوان (بالفرنسية)'], post?.title_fr, 'required maxlength="160"') +
    input(lang, 'titleAr', ['Titre (arabe)', 'العنوان (بالعربية)'], post?.title_ar, `maxlength="160" ${arabic}`) +
    input(lang, 'summaryFr', ['Résumé (français)', 'الملخص (بالفرنسية)'], post?.summary_fr, 'maxlength="300"') +
    input(lang, 'summaryAr', ['Résumé (arabe)', 'الملخص (بالعربية)'], post?.summary_ar, `maxlength="300" ${arabic}`) +
    writing(lang) +
    area(lang, 'bodyFr', ['Texte (français)', 'النص (بالفرنسية)'], post?.body_fr, 'required maxlength="12000"') +
    area(lang, 'bodyAr', ['Texte (arabe)', 'النص (بالعربية)'], post?.body_ar, `maxlength="12000" ${arabic}`) +
    input(lang, 'category', ['Catégorie', 'التصنيف'], post?.category, 'maxlength="60"') +
    choose(lang, 'audience', ['Lecteurs', 'القراء'], [['public', t(lang, ['Tout le monde', 'الجميع'])],
      ['members', t(lang, ['Adhérents connectés', 'المنخرطون المتصلون'])]], post?.audience) +
    choose(lang, 'mediaId', ['Image', 'الصورة'], media, post?.media_id, ['Aucune', 'بدون']) +
    input(lang, 'publishAt', ['Publier à partir du (heure d’Alger)', 'النشر ابتداء من (بتوقيت الجزائر)'],
      localInput(post?.publish_at), 'type="datetime-local"') +
    `<fieldset><legend>${t(lang, ['Événement (facultatif)', 'حدث (اختياري)'])}</legend>` +
    input(lang, 'eventStart', ['Début (heure d’Alger)', 'البداية (بتوقيت الجزائر)'], localInput(post?.event_starts_at), 'type="datetime-local"') +
    input(lang, 'eventEnd', ['Fin', 'النهاية'], localInput(post?.event_ends_at), 'type="datetime-local"') +
    input(lang, 'placeFr', ['Lieu (français)', 'المكان (بالفرنسية)'], post?.place_fr, 'maxlength="160"') +
    input(lang, 'placeAr', ['Lieu (arabe)', 'المكان (بالعربية)'], post?.place_ar, `maxlength="160" ${arabic}`) + '</fieldset>' +
    check(lang, 'pinned', ['Mettre en avant', 'تثبيت في الأعلى'], post?.pinned) + textPreview(lang),
    ['Enregistrer l’article', 'حفظ المقال']);
}

function pageForm(lang: Language, row?: PageRow) {
  return command(lang, 'page.save', (row ? hidden('pageId', row.id) : '') +
    input(lang, 'slug', ['Adresse courte (minuscules et tirets)', 'العنوان المختصر (أحرف لاتينية صغيرة وشرطات)'], row?.slug,
      'required maxlength="60" pattern="[a-z0-9]+(-[a-z0-9]+)*" dir="ltr"') +
    input(lang, 'titleFr', ['Titre (français)', 'العنوان (بالفرنسية)'], row?.title_fr, 'required maxlength="160"') +
    input(lang, 'titleAr', ['Titre (arabe)', 'العنوان (بالعربية)'], row?.title_ar, `maxlength="160" ${arabic}`) +
    writing(lang) +
    area(lang, 'bodyFr', ['Texte (français)', 'النص (بالفرنسية)'], row?.body_fr, 'required maxlength="12000"') +
    area(lang, 'bodyAr', ['Texte (arabe)', 'النص (بالعربية)'], row?.body_ar, `maxlength="12000" ${arabic}`) +
    input(lang, 'position', ['Ordre dans le menu', 'الترتيب في القائمة'], row?.position ?? 0, 'type="number" min="0" max="999"') +
    check(lang, 'inMenu', ['Afficher dans le menu', 'إظهار في القائمة'], row ? row.in_menu : true) + textPreview(lang),
    ['Enregistrer la page', 'حفظ الصفحة']);
}

function templateForm(lang: Language, advanced: boolean) {
  if (!advanced) return '<p>' + t(lang, ['🔒 Pro — Créer des brouillons à partir de modèles bilingues.',
    '🔒 Pro — إنشاء مسودات انطلاقاً من نماذج ثنائية اللغة.']) + '</p>';
  return '<p>' + t(lang, ['Le modèle crée une page non publiée. Complétez et relisez les deux versions avant publication.',
    'ينشئ النموذج صفحة غير منشورة. أكمل النسختين وراجعهما قبل النشر.']) + '</p>' +
    command(lang, 'page.template', choose(lang, 'templateId', ['Modèle', 'النموذج'], pageTemplateIds.map((id) =>
      [id, t(lang, [pageTemplates[id].titleFr, pageTemplates[id].titleAr])]), pageTemplateIds[0]) +
      input(lang, 'slug', ['Adresse courte (minuscules et tirets)', 'العنوان المختصر (أحرف لاتينية صغيرة وشرطات)'], '',
        'required maxlength="60" pattern="[a-z0-9]+(-[a-z0-9]+)*" dir="ltr"'),
    ['Créer le brouillon', 'إنشاء المسودة']);
}

export function communicationPage(
  lang: Language, recette: boolean, register: Register, editing: { post?: string; page?: string }, error?: string, optionalSignature = false, advancedTemplates = false,
) {
  const post = register.posts.find((item) => item.id === editing.post);
  const current = register.pages.find((item) => item.id === editing.page);
  const { publish } = register.rights;
  const entry = (kind: 'post' | 'page', row: PostRow | PageRow) =>
    `<li><a href="/communication?lang=${lang}&amp;${kind}=${esc(row.id)}"><bdi>${esc(row.title_fr)}</bdi></a> · ${t(lang, states[row.state]!)}
${publish ? stateForms(lang, kind + '.state', kind + 'Id', row.id, row.state) : ''}</li>`;
  const sections = register.sections.map((section) => command(lang, 'section.present', hidden('sectionId', section.id) +
    `<h3><bdi>${esc(section.label)}</bdi></h3>` +
    area(lang, 'summaryFr', ['Présentation (français)', 'التعريف (بالفرنسية)'], section.summary_fr, 'required maxlength="600"') +
    area(lang, 'summaryAr', ['Présentation (arabe)', 'التعريف (بالعربية)'], section.summary_ar, `maxlength="600" ${arabic}`) +
    check(lang, 'visible', ['Montrer sur le site public', 'إظهار في الموقع العمومي'], section.visible),
    ['Enregistrer la section', 'حفظ الفرع'])).join('');
  const media = register.media.map((item) => `<li><a href="/site/media/${esc(item.id)}">${esc(item.alt_fr)}</a>
 · ${Math.ceil(item.size / 1024)} Ko · <bdi>${esc(item.consent_reference)}</bdi>${publish
    ? command(lang, 'media.remove', hidden('mediaId', item.id), ['Retirer le fichier', 'سحب الملف']) : ''}</li>`).join('');
  const upload = `<form class="panel" action="/communication/media?lang=${lang}" method="post" enctype="multipart/form-data">
<label>${t(lang, ['Image PNG ou JPEG, ou document PDF, 2 Mo au plus', 'صورة PNG أو JPEG أو وثيقة PDF، ميغابايتان كحد أقصى'])}<input type="file" name="image" accept="image/png,image/jpeg,application/pdf" required></label>
${input(lang, 'altFr', ['Description ou titre (français)', 'الوصف أو العنوان (بالفرنسية)'], '', 'required maxlength="200"')}
${input(lang, 'altAr', ['Description ou titre (arabe)', 'الوصف أو العنوان (بالعربية)'], '', `maxlength="200" ${arabic}`)}
${input(lang, 'consentReference', ['Référence de l’accord de publication (droit à l’image, parents pour un mineur)',
    'مرجع الموافقة على النشر (حق الصورة، والأولياء بالنسبة للقاصر)'], '', 'required maxlength="120"')}
${button(lang, ['Ajouter le fichier', 'إضافة الملف'])}</form>`;
  return page(lang, ['Site public et publications', 'الموقع العمومي والمنشورات'], notice(lang, error) +
    `<p><a href="/communication/blocks?lang=${lang}">${t(lang, ['Composer la page d’accueil avec des blocs', 'تركيب الصفحة الرئيسية بالأقسام'])}</a> · ` +
    `<a href="/communication/agenda?lang=${lang}">${t(lang, ['Agenda public', 'الرزنامة العمومية'])}</a> · ` +
    `<a href="/identity?lang=${lang}">${t(lang, ['Mon dossier', 'ملفي'])}</a>${register.site.settings.enabled
      ? ` · <a href="/?lang=${lang}">${t(lang, ['Voir le site', 'عرض الموقع'])}</a>` : ''}</p>` +
    block(lang, ['Articles', 'المقالات'], '<ul>' + register.posts.map((row) => entry('post', row)).join('') + '</ul>' +
      block(lang, post ? ['Modifier l’article', 'تعديل المقال'] : ['Rédiger un article', 'كتابة مقال'], postForm(lang, register, post), Boolean(post)), !current) +
    block(lang, ['Pages du site', 'صفحات الموقع'], '<ul>' + register.pages.map((row) => entry('page', row)).join('') + '</ul>' +
      pageForm(lang, current), Boolean(current)) +
    (register.rights.edit ? block(lang, ['Modèles de pages · Pro', 'نماذج الصفحات · Pro'], templateForm(lang, advancedTemplates)) : '') +
    block(lang, ['Images et documents', 'الصور والوثائق'], '<ul>' + media + '</ul>' + upload) +
    block(lang, ['Présentation et charte', 'الواجهة والهوية البصرية'], settingsForm(lang, register, optionalSignature), Boolean(register.draft)) +
    (publish ?
      block(lang, ['Sections présentées', 'الفروع المعروضة'], sections ||
        '<p>' + t(lang, ['Aucune section.', 'لا يوجد فرع.']) + '</p>') : ''),
    recette, '/communication');
}
