// The public face of the association: no NASSIJ branding competes with its own name and charter.
import type { PublicOffer } from '../activities/queries.ts';
import { dateLine } from '../identity/view.ts';
import { esc, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { PageRow, PostRow, SectionRow, Site, Viewer } from './queries.ts';
import { richText } from './text.ts';

export type Shell = { lang: Language; recette: boolean; site: Site; reader: Viewer; pages: PageRow[] };

// An Arabic reader sees the French text, marked as such, where no Arabic version was written.
export function localised(lang: Language, fr: string | null | undefined, ar: string | null | undefined) {
  if (lang === 'ar' && ar) return { text: ar, attrs: '' };
  return { text: fr ?? '', attrs: lang === 'ar' && fr ? ' lang="fr" dir="ltr"' : '' };
}
const tag = (lang: Language, name: string, fr: string | null | undefined, ar: string | null | undefined, more = '') => {
  const value = localised(lang, fr, ar);
  return value.text ? `<${name}${value.attrs}${more}>${esc(value.text)}</${name}>` : '';
};
const prose = (lang: Language, fr: string | null | undefined, ar: string | null | undefined) => {
  const value = localised(lang, fr, ar);
  return value.text ? `<div${value.attrs}>${richText(value.text)}</div>` : '';
};
const newsLabel = (lang: Language, site: Site) => {
  const value = localised(lang, site.settings.newsLabelFr, site.settings.newsLabelAr);
  return value.text || t(lang, ['Actualités', 'الأخبار']);
};
const image = (id: string | undefined | null, alt: string, more = '') =>
  id ? `<img src="/site/media/${esc(id)}" alt="${esc(alt)}"${more}>` : '';

export function layout(shell: Shell, route: string, title: string, content: string) {
  const { lang, site, reader } = shell;
  const link = (href: string, text: string) => `<a href="${href}?lang=${lang}">${text}</a>`;
  const nav = [
    link('/', t(lang, ['Accueil', 'الرئيسية'])),
    link('/site/news', esc(newsLabel(lang, site))),
    ...shell.pages.map((page) => link('/site/pages/' + esc(page.slug), esc(localised(lang, page.title_fr, page.title_ar).text))),
    link('/inscriptions', t(lang, ['Inscriptions', 'التسجيلات'])),
    reader.signedIn ? link('/private', t(lang, ['Mon espace', 'فضائي'])) : link('/login', t(lang, ['Se connecter', 'تسجيل الدخول'])),
  ].join('');
  const social = (['facebook', 'instagram', 'youtube', 'website'] as const).flatMap((network) => {
    const url = site.settings[network];
    const names: Record<typeof network, Text> = { facebook: ['Facebook', 'فيسبوك'], instagram: ['Instagram', 'إنستغرام'],
      youtube: ['YouTube', 'يوتيوب'], website: ['Autre site', 'موقع آخر'] };
    return url ? [`<li><a href="${esc(url)}" rel="noopener noreferrer">${t(lang, names[network])}</a></li>`] : [];
  }).join('');
  const { address, email, phone } = site.settings;
  const contact = [
    address ? `<li>${esc(address)}</li>` : '',
    email ? `<li><a href="mailto:${esc(email)}"><bdi>${esc(email)}</bdi></a></li>` : '',
    phone ? `<li><a href="tel:${esc(phone.replaceAll(' ', ''))}"><bdi dir="ltr">${esc(phone)}</bdi></a></li>` : '',
  ].join('');
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(site.name)}</title><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/site/site.css">
<link rel="stylesheet" href="/site/theme.css"></head><body class="site">
<header class="bar"><a class="brand" href="/?lang=${lang}">${image(site.settings.logoId, '', ' class="logo"')}<span>${esc(site.name)}</span></a>
<nav aria-label="${t(lang, ['Menu principal', 'القائمة الرئيسية'])}">${nav}</nav>
<nav aria-label="${t(lang, ['Langue', 'اللغة'])}"><a href="${route}?lang=fr" lang="fr">Français</a><a href="${route}?lang=ar" lang="ar">العربية</a></nav></header>
<main id="main">${shell.recette ? '<p class="notice">' + t(lang, ['Environnement de recette · Données fictives uniquement', 'بيئة اختبار · بيانات وهمية فقط']) + '</p>' : ''}${content}</main>
<footer><h2>${t(lang, ['Nous contacter', 'اتصلوا بنا'])}</h2><ul>${contact}<li>${link('/site/contact', t(lang, ['Nous écrire', 'راسلونا']))}</li></ul>${social ? `<ul>${social}</ul>` : ''}
${tag(lang, 'p', site.settings.footerFr, site.settings.footerAr)}<p>${esc(site.name)} · NASSIJ</p></footer></body></html>`;
}

function postCards(lang: Language, posts: PostRow[], level: 'h2' | 'h3') {
  if (!posts.length) return '<p>' + t(lang, ['Aucune publication pour le moment.', 'لا توجد منشورات حالياً.']) + '</p>';
  return '<ul class="cards">' + posts.map((post) => {
    const title = localised(lang, post.title_fr, post.title_ar);
    return `<li class="card"><${level}><a href="/site/news/${esc(post.id)}?lang=${lang}"${title.attrs}>${esc(title.text)}</a></${level}>
<p>${dateLine(post.publish_at ?? '')}${post.category ? ' · <bdi>' + esc(post.category) + '</bdi>' : ''}${post.audience === 'members' ? ' · ' + t(lang, ['Réservé aux adhérents', 'خاص بالمنخرطين']) : ''}</p>
${tag(lang, 'p', post.summary_fr, post.summary_ar)}</li>`;
  }).join('') + '</ul>';
}

export function landingPage(shell: Shell, data: { posts: PostRow[]; sections: SectionRow[]; offers: PublicOffer[] }) {
  const { lang, site } = shell;
  const sections = data.sections.map((section) => `<li class="card"><h3><bdi>${esc(section.label)}</bdi></h3>
${section.discipline ? '<p><bdi>' + esc(section.discipline) + '</bdi></p>' : ''}${prose(lang, section.summary_fr, section.summary_ar)}</li>`).join('');
  const offers = data.offers.slice(0, 6).map((offer) => `<li class="card"><h3><a href="/inscriptions/${esc(offer.id)}?lang=${lang}">
${esc(lang === 'ar' ? offer.title_ar : offer.title_fr)}</a></h3><p>${t(lang, ['Jusqu’au', 'إلى غاية'])} ${dateLine(offer.closes_on)}
${offer.full ? ' · ' + t(lang, ['Complet : liste d’attente', 'مكتمل: قائمة الانتظار']) : ''}</p></li>`).join('');
  const hero = site.settings.heroId ? image(site.settings.heroId, '') : '';
  return layout(shell, '/', t(lang, ['Accueil', 'الرئيسية']), `<section class="hero"><h1>${esc(site.name)}</h1>
${tag(lang, 'p', site.settings.taglineFr, site.settings.taglineAr, ' class="tagline"')}${hero}
${prose(lang, site.settings.aboutFr, site.settings.aboutAr)}</section>
<h2>${esc(newsLabel(lang, site))}</h2>${postCards(lang, data.posts, 'h3')}
${offers ? `<h2>${t(lang, ['Inscriptions ouvertes', 'التسجيلات المفتوحة'])}</h2><ul class="cards">${offers}</ul>` : ''}
${sections ? `<h2>${t(lang, ['Sections et activités', 'الفروع والنشاطات'])}</h2><ul class="cards">${sections}</ul>` : ''}`);
}

export function newsPage(shell: Shell, posts: PostRow[], page: number, more: boolean) {
  const { lang, site } = shell;
  const pager = (number: number, text: Text) => `<a href="/site/news?lang=${lang}&amp;page=${number}">${t(lang, text)}</a>`;
  return layout(shell, '/site/news', newsLabel(lang, site), `<h1>${esc(newsLabel(lang, site))}</h1>${postCards(lang, posts, 'h2')}
<p>${page > 1 ? pager(page - 1, ['Plus récentes', 'الأحدث']) : ''} ${more ? pager(page + 1, ['Plus anciennes', 'الأقدم']) : ''}</p>`);
}

export function postPage(shell: Shell, post: PostRow, alt: string) {
  const { lang } = shell;
  const title = localised(lang, post.title_fr, post.title_ar);
  return layout(shell, '/site/news/' + post.id, title.text, `<article><h1${title.attrs}>${esc(title.text)}</h1>
<p>${dateLine(post.publish_at ?? '')}${post.category ? ' · <bdi>' + esc(post.category) + '</bdi>' : ''}</p>${image(post.media_id, alt)}
${prose(lang, post.body_fr, post.body_ar)}</article>`);
}

export function contentPage(shell: Shell, page: PageRow) {
  const { lang } = shell;
  const title = localised(lang, page.title_fr, page.title_ar);
  return layout(shell, '/site/pages/' + page.slug, title.text,
    `<article><h1${title.attrs}>${esc(title.text)}</h1>${prose(lang, page.body_fr, page.body_ar)}</article>`);
}
