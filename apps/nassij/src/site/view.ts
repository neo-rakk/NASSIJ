// The public face of the association: no NASSIJ branding competes with its own name and charter.
import type { PublicOffer } from '../activities/queries.ts';
import { esc, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { Listing } from './agenda.ts';
import { blockNames } from './blocks-view.ts';
import { eventEntry, listingState } from './queries.ts';
import type { AgendaEntry } from './queries.ts';
import { blocksFrom, dataBlocks } from './blocks.ts';
import type { Block } from './blocks.ts';
import { homeBlocks } from './content.ts';
import type { PageRow, PostRow, SectionRow, Site, Viewer } from './queries.ts';
import { richText } from './text.ts';

export type Shell = {
  lang: Language; recette: boolean; site: Site; reader: Viewer; pages: PageRow[];
  // Set while an editor previews settings that are not saved.
  preview?: { theme: string };
  // Public address of the installation, for the alternate-language links.
  origin?: string;
  branding: { optional: boolean; url?: string };
};

// Stored instants are UTC; readers see the Algerian civil day, written out in their language.
export function day(lang: Language, value: string | null | undefined) {
  if (!value) return '';
  const instant = new Date(value.length === 10 ? value + 'T12:00:00Z' : value.replace(' ', 'T') + 'Z');
  const text = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-DZ' : 'fr-DZ',
    { dateStyle: 'long', timeZone: 'Africa/Algiers' }).format(instant);
  return `<time datetime="${esc(value.slice(0, 10))}">${esc(text)}</time>`;
}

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

export function layout(shell: Shell, route: string, title: string, content: string, hero = '') {
  const { lang, site, reader } = shell;
  const settings = site.settings;
  const { optional, url } = shell.branding;
  const signature = optional ? t(lang, ['Propulsé par Nassij', 'مدعوم من نسيج'])
    : t(lang, ['Propulsé gratuitement par Nassij', 'مدعوم مجانًا من نسيج']);
  const credit = optional && settings.hideNassijSignature ? '' : '<p>' +
    (url ? `<a href="${esc(url)}" rel="noreferrer">${signature}</a>` : signature) + '</p>';
  const current = (href: string) => href === route ? ' aria-current="page"' : '';
  const link = (href: string, text: string, more = '') => `<a href="${href}?lang=${lang}"${current(href)}${more}>${text}</a>`;
  const nav = [
    link('/', t(lang, ['Accueil', 'الرئيسية'])),
    settings.hideNewsMenu ? '' : link('/site/news', esc(newsLabel(lang, site))),
    settings.hideEventsMenu ? '' : link('/site/events', t(lang, ['Événements', 'الأحداث'])),
    ...shell.pages.map((page) => link('/site/pages/' + esc(page.slug), esc(localised(lang, page.title_fr, page.title_ar).text))),
    settings.hideOffersMenu ? '' : link('/inscriptions', t(lang, ['Inscriptions', 'التسجيلات'])),
    link('/site/contact', t(lang, ['Contact', 'اتصل بنا'])),
  ].join('');
  const account = reader.signedIn ? link('/private', t(lang, ['Mon espace', 'فضائي']), ' class="cta"')
    : link('/login', t(lang, ['Se connecter', 'تسجيل الدخول']), ' class="cta"');
  const social = (['facebook', 'instagram', 'youtube', 'website'] as const).flatMap((network) => {
    const url = settings[network];
    const names: Record<typeof network, Text> = { facebook: ['Facebook', 'فيسبوك'], instagram: ['Instagram', 'إنستغرام'],
      youtube: ['YouTube', 'يوتيوب'], website: ['Autre site', 'موقع آخر'] };
    return url ? [`<li><a href="${esc(url)}" rel="noopener noreferrer">${t(lang, names[network])}</a></li>`] : [];
  }).join('');
  const logo = lang === 'ar' && settings.logoArId ? settings.logoArId : settings.logoId;
  const switcher = (code: Language, name: string) =>
    `<a href="${route}?lang=${code}" lang="${code}"${code === lang ? ' aria-current="true"' : ''}>${name}</a>`;
  const first = settings.defaultLang;
  const languages = (first === 'fr' ? [['fr', 'Français'], ['ar', 'العربية']] : [['ar', 'العربية'], ['fr', 'Français']])
    .map(([code, name]) => switcher(code as Language, name!)).join('');
  const address = (code: string) => esc((shell.origin ?? '') + route + '?lang=' + code);
  const alternates = shell.origin ? `<link rel="canonical" href="${address(lang)}">` +
    ['ar', 'fr'].map((code) => `<link rel="alternate" hreflang="${code}" href="${address(code)}">`).join('') +
    `<link rel="alternate" hreflang="x-default" href="${address(first)}">` : '';
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(site.name)}</title><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/site/site.css">
<link rel="stylesheet" href="${shell.preview?.theme ?? '/site/theme.css'}">${alternates}</head><body class="site tpl-${settings.template}">
<a class="skip" href="#main">${t(lang, ['Aller au contenu', 'انتقل إلى المحتوى'])}</a>
<header class="masthead"><div class="wrap"><a class="brand" href="/?lang=${lang}">${image(logo, '', ' class="logo"')}<span>${esc(site.name)}</span></a>
<nav class="languages" aria-label="${t(lang, ['Langue', 'اللغة'])}">${languages}</nav>
${account}<nav class="menu" aria-label="${t(lang, ['Menu principal', 'القائمة الرئيسية'])}">${nav}</nav></div></header>
${shell.preview ? '<p class="preview" role="status">' + t(lang, ['Aperçu : rien n’est publié tant que vous n’avez pas enregistré.',
    'معاينة: لا شيء يُنشر قبل الحفظ.']) + '</p>' : ''}
<main id="main" tabindex="-1">${shell.recette ? '<p class="notice wrap">' + t(lang, ['Environnement de recette · Données fictives uniquement', 'بيئة اختبار · بيانات وهمية فقط']) + '</p>' : ''}${hero}<div class="wrap body">${content}</div></main>
<footer><div class="wrap"><section><h2>${t(lang, ['Nous contacter', 'اتصلوا بنا'])}</h2>${contactList(site)}<p>${link('/site/contact', t(lang, ['Nous écrire', 'راسلونا']))}</p></section>
${social ? `<section><h2>${t(lang, ['Nous suivre', 'تابعونا'])}</h2><ul>${social}</ul></section>` : ''}
<section>${tag(lang, 'p', settings.footerFr, settings.footerAr)}${credit}</section></div></footer></body></html>`;
}

function contactList(site: Site) {
  const { address, email, phone } = site.settings;
  const items = [
    address ? `<li>${esc(address)}</li>` : '',
    email ? `<li><a href="mailto:${esc(email)}"><bdi>${esc(email)}</bdi></a></li>` : '',
    phone ? `<li><a href="tel:${esc(phone.replaceAll(' ', ''))}"><bdi dir="ltr">${esc(phone)}</bdi></a></li>` : '',
  ].join('');
  return items ? `<ul>${items}</ul>` : '';
}

function postCards(lang: Language, posts: PostRow[], level: 'h2' | 'h3') {
  if (!posts.length) return '<p class="empty">' + t(lang, ['Aucune publication pour le moment.', 'لا توجد منشورات حالياً.']) + '</p>';
  return '<ul class="cards">' + posts.map((post) => {
    const title = localised(lang, post.title_fr, post.title_ar);
    return `<li class="card">${image(post.media_id, '', ' loading="lazy"')}<p class="meta">${day(lang, post.publish_at)}${post.category ? ' · <bdi>' + esc(post.category) + '</bdi>' : ''}${post.audience === 'members' ? ' · ' + t(lang, ['Réservé aux adhérents', 'خاص بالمنخرطين']) : ''}</p>
<${level}><a href="/site/news/${esc(post.id)}?lang=${lang}"${title.attrs}>${esc(title.text)}</a></${level}>
${tag(lang, 'p', post.summary_fr, post.summary_ar)}</li>`;
  }).join('') + '</ul>';
}

// The public calendar: announced events grouped by month, each with its day, time and place.
const eventStates: Record<NonNullable<AgendaEntry['state']>, Text> = {
  cancelled: ['Annulé', 'ملغى'], postponed: ['Reporté', 'مؤجل'], full: ['Complet', 'مكتمل'], ended: ['Terminé', 'منتهٍ'],
};
const stateLine = (lang: Language, state: AgendaEntry['state']) =>
  state ? `<p class="state state-${state}">${t(lang, eventStates[state])}</p>` : '';

// With a selection given, each entry can be added to it or taken out.
function eventList(lang: Language, events: AgendaEntry[], level: 'h2' | 'h3', heading: 'h3' | 'h4', kept?: readonly string[]) {
  const locale = lang === 'ar' ? 'ar-DZ' : 'fr-DZ';
  const zone = 'Africa/Algiers';
  const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: zone });
  const hour = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone });
  const months = new Map<string, string[]>();
  for (const event of events) {
    const starts = new Date(event.starts.replace(' ', 'T') + 'Z');
    const title = localised(lang, event.title_fr, event.title_ar);
    const place = localised(lang, event.place_fr, event.place_ar);
    const item = `<li class="card event${event.featured ? ' featured' : ''}"><p class="meta">${day(lang, event.starts)}${
      event.allDay ? '' : ` · <bdi>${esc(hour.format(starts))}</bdi>`}${event.featured ? ' · ' + t(lang, ['À la une', 'مميز']) : ''}</p>
<${heading}><a href="${esc(event.href)}?lang=${lang}"${title.attrs}>${esc(title.text)}</a></${heading}>${stateLine(lang, event.state)}
${place.text ? `<p class="meta"${place.attrs}>${esc(place.text)}</p>` : ''}${kept ? favouriteForm(lang, event, kept) : ''}</li>`;
    const key = month.format(starts);
    months.set(key, [...months.get(key) ?? [], item]);
  }
  return [...months].map(([name, items]) => `<${level} class="month">${esc(name)}</${level}><ul class="cards">${items.join('')}</ul>`).join('');
}

export function listingPage(shell: Shell, listing: Listing) {
  const { lang } = shell;
  const title = localised(lang, listing.title_fr, listing.title_ar);
  const place = localised(lang, listing.place_fr, listing.place_ar);
  const time = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-DZ' : 'fr-DZ',
    { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Algiers' });
  const at = (instant: string) => day(lang, instant) + (listing.kind === 'campaign' ? ''
    : ` · <bdi>${esc(time.format(new Date(instant.replace(' ', 'T') + 'Z')))}</bdi>`);
  const state = listingState(listing);
  return layout(shell, '/site/agenda/' + listing.source_id, title.text,
    `<article><h1${title.attrs}>${esc(title.text)}</h1>${stateLine(lang, state)}
<p class="meta">${at(listing.starts_at)} — ${at(listing.ends_at)}</p>
${place.text ? `<p class="meta"${place.attrs}>${esc(place.text)}</p>` : ''}${image(listing.media_id, '')}
${prose(lang, listing.summary_fr, listing.summary_ar)}
${listing.video_url ? `<p><a href="${esc(listing.video_url)}" rel="noopener noreferrer">${t(lang, ['Voir la vidéo (site externe)', 'مشاهدة الفيديو (موقع خارجي)'])}</a></p>` : ''}
${listing.open && !state ? `<p><a class="cta" href="/inscriptions/${esc(listing.source_id)}?lang=${lang}">${t(lang, ['S’inscrire', 'سجّل الآن'])}</a></p>` : ''}
<p><a href="/site/events?lang=${lang}">${t(lang, ['Tout le calendrier', 'كل الرزنامة'])}</a></p></article>`);
}

const entryId = (event: AgendaEntry) => event.href.slice(event.href.lastIndexOf('/') + 1);
function favouriteForm(lang: Language, event: AgendaEntry, kept: readonly string[]) {
  const id = entryId(event);
  const on = kept.includes(id);
  return `<form method="post" action="/site/favourite?lang=${lang}"><input type="hidden" name="id" value="${esc(id)}">
<button class="secondary favourite" aria-pressed="${on}">${on ? '★ ' + t(lang, ['Dans mes favoris', 'ضمن المفضلة'])
    : '☆ ' + t(lang, ['Ajouter à mes favoris', 'إضافة إلى المفضلة'])}</button></form>`;
}

export function eventsPage(shell: Shell, events: AgendaEntry[], kept: readonly string[]) {
  const { lang } = shell;
  const title = t(lang, ['Événements', 'الأحداث']);
  const mine = events.filter((event) => kept.includes(entryId(event)));
  const own = mine.length ? `<section class="block mine" aria-labelledby="h-mine"><h2 id="h-mine">${t(lang, ['Mes favoris', 'مفضلتي'])}</h2><ul>` +
    mine.map((event) => {
      const name = localised(lang, event.title_fr, event.title_ar);
      return `<li><a href="${esc(event.href)}?lang=${lang}"${name.attrs}>${esc(name.text)}</a> · ${day(lang, event.starts)}</li>`;
    }).join('') + '</ul></section>' : '';
  return layout(shell, '/site/events', title, `<h1>${title}</h1>${own}` + (eventList(lang, events, 'h2', 'h3', kept) ||
    '<p class="empty">' + t(lang, ['Aucun événement annoncé pour le moment.', 'لا توجد أحداث معلنة حالياً.']) + '</p>'));
}

type Landing = { captions: Map<string, { alt_fr: string; alt_ar: string | null; size: number }>; events: AgendaEntry[]; posts: PostRow[]; sections: SectionRow[]; offers: PublicOffer[] };
const block = (id: string, title: string, content: string) =>
  content ? `<section class="block block-${id}" aria-labelledby="h-${id}"><h2 id="h-${id}">${title}</h2>${content}</section>` : '';

const homeContent: Record<typeof homeBlocks[number], (shell: Shell, data: Landing) => string> = {
  about: ({ lang, site }) => block('about', t(lang, ['Qui sommes-nous', 'من نحن']),
    prose(lang, site.settings.aboutFr, site.settings.aboutAr)),
  news: ({ lang, site }, data) => block('news', esc(newsLabel(lang, site)), postCards(lang, data.posts, 'h3')),
  events: ({ lang }, data) => block('events', t(lang, ['Calendrier', 'الرزنامة']), data.events.length
    ? eventList(lang, data.events, 'h3', 'h4') + `<p><a href="/site/events?lang=${lang}">${t(lang, ['Tout le calendrier', 'كل الرزنامة'])}</a></p>` : ''),
  offers: ({ lang }, data) => {
    const offers = data.offers.slice(0, 6).map((offer) => `<li class="card"><h3><a href="/inscriptions/${esc(offer.id)}?lang=${lang}">
${esc(lang === 'ar' ? offer.title_ar : offer.title_fr)}</a></h3><p class="meta">${t(lang, ['Jusqu’au', 'إلى غاية'])} ${day(lang, offer.closes_on)}</p>
${offer.full ? '<p class="meta">' + t(lang, ['Complet : liste d’attente', 'مكتمل: قائمة الانتظار']) + '</p>' : ''}</li>`).join('');
    return block('offers', t(lang, ['Inscriptions ouvertes', 'التسجيلات المفتوحة']), offers ? `<ul class="cards">${offers}</ul>` : '');
  },
  sections: ({ lang }, data) => {
    const sections = data.sections.map((section) => `<li class="card"><h3><bdi>${esc(section.label)}</bdi></h3>
${section.discipline ? '<p class="meta"><bdi>' + esc(section.discipline) + '</bdi></p>' : ''}${prose(lang, section.summary_fr, section.summary_ar)}</li>`).join('');
    return block('sections', t(lang, ['Sections et activités', 'الفروع والنشاطات']), sections ? `<ul class="cards">${sections}</ul>` : '');
  },
  contact: ({ lang, site }) => {
    const list = contactList(site);
    return block('contact', t(lang, ['Contact', 'اتصل بنا']), list &&
      `${list}<p><a class="cta" href="/site/contact?lang=${lang}">${t(lang, ['Nous écrire', 'راسلونا'])}</a></p>`);
  },
};

// A block the association wrote, or a business block under the title it chose.
function drawBlock(shell: Shell, data: Landing, item: Block) {
  const drawn = blockBody(shell, data, item);
  return item.variant && item.variant !== 'plain'
    ? drawn.replace('<section class="block ', `<section class="block is-${item.variant} `) : drawn;
}
function blockBody(shell: Shell, data: Landing, item: Block) {
  const { lang } = shell;
  const title = localised(lang, item.titleFr, item.titleAr);
  if ((dataBlocks as readonly string[]).includes(item.type)) {
    const content = homeContent[item.type as typeof homeBlocks[number]](shell, data);
    return title.text ? content.replace(/(<h2 id="[^"]*">)[^<]*(<\/h2>)/, (_all, open: string, close: string) =>
      open + esc(title.text) + close) : content;
  }
  const list = item.items ?? [];
  const intro = prose(lang, item.textFr, item.textAr);
  const cards = (kind: string) => list.length ? `<ul class="cards ${kind}">` + list.map((entry) => {
    const name = localised(lang, entry.titleFr, entry.titleAr);
    const picture = entry.mediaId && data.captions.has(entry.mediaId) ? image(entry.mediaId, '', ' loading="lazy"') : '';
    const heading = entry.url ? `<a href="${esc(entry.url)}" rel="noopener noreferrer" target="_blank">${esc(name.text)}</a>` : esc(name.text);
    return `<li class="card">${picture}<h3${name.attrs}>${heading}</h3>${prose(lang, entry.textFr, entry.textAr)}</li>`;
  }).join('') + '</ul>' : '';
  const questions = list.map((entry) => {
    const question = localised(lang, entry.titleFr, entry.titleAr);
    return `<details class="faq"><summary${question.attrs}>${esc(question.text)}</summary>${prose(lang, entry.textFr, entry.textAr)}</details>`;
  }).join('');
  const label = localised(lang, item.buttonFr, item.buttonAr);
  const link = item.target ? `<p><a class="cta" href="${linkRoutes[item.target]}?lang=${lang}"${label.attrs}>${
    label.text ? esc(label.text) : t(lang, ['En savoir plus', 'المزيد'])}</a></p>` : '';
  const body = item.type === 'text' ? intro + (item.mediaId ? image(item.mediaId, '', ' loading="lazy"') : '')
    : item.type === 'steps' || item.type === 'proof' || item.type === 'team' || item.type === 'partners' ||
      item.type === 'practical' ? intro + cards(item.type)
    : item.type === 'faq' ? intro + questions
    : item.type === 'gallery' ? gallery(lang, data.captions, item.images ?? [], intro)
    : item.type === 'documents' ? downloads(lang, data.captions, item.files ?? [], intro) : intro + link;
  // An empty block shows nothing at all.
  if (!body) return '';
  const heading = title.text ? `<h2 id="h-${item.id}"${title.attrs}>${esc(title.text)}</h2>`
    : `<h2 id="h-${item.id}">${t(lang, blockNames[item.type])}</h2>`;
  return `<section class="block block-${item.type}" aria-labelledby="h-${item.id}">${heading}${body}</section>`;
}
function downloads(lang: Language, captions: Landing['captions'], ids: string[], intro: string) {
  const links = ids.flatMap((id) => {
    const found = captions.get(id);
    if (!found) return [];
    const name = localised(lang, found.alt_fr, found.alt_ar);
    return [`<li><a href="/site/media/${esc(id)}" download><span${name.attrs}>${esc(name.text)}</span></a> · PDF · ${
      Math.ceil(found.size / 1024)} ${t(lang, ['Ko', 'كيلوبايت'])}</li>`];
  }).join('');
  return links ? intro + `<ul class="downloads">${links}</ul>` : '';
}
// Small copies in the page, the full picture on demand. A picture removed from the library is left out.
function gallery(lang: Language, captions: Landing['captions'], ids: string[], intro: string) {
  const figures = ids.flatMap((id) => {
    const found = captions.get(id);
    if (!found) return [];
    const caption = localised(lang, found.alt_fr, found.alt_ar);
    return [`<li><figure><a href="/site/media/${esc(id)}"><img src="/site/media/${esc(id)}?taille=mini" alt="${esc(caption.text)}" loading="lazy"></a>
<figcaption${caption.attrs}>${esc(caption.text)}</figcaption></figure></li>`];
  }).join('');
  return figures ? intro + `<ul class="gallery">${figures}</ul>` : '';
}
const secondNames: Record<keyof typeof linkRoutes, Text> = {
  offers: ['Les inscriptions', 'التسجيلات'], contact: ['Nous écrire', 'راسلونا'], events: ['Le calendrier', 'الرزنامة'],
  news: ['Les actualités', 'الأخبار'],
};
const linkRoutes = { offers: '/inscriptions', contact: '/site/contact', events: '/site/events', news: '/site/news' };

export function landingPage(shell: Shell, data: Landing) {
  const { lang, site } = shell;
  const blocks = (site.settings.blocks ?? blocksFrom(site.settings.home ?? homeBlocks)).filter((item) => !item.hidden);
  const picture = site.settings.heroId ? image(site.settings.heroId, '') : '';
  const { ctaTarget, ctaLabelFr, ctaLabelAr } = site.settings;
  const targets: Record<typeof ctaTarget, [string, Text]> = {
    offers: ['/inscriptions', ['S’inscrire', 'سجّل الآن']], contact: ['/site/contact', ['Nous écrire', 'راسلونا']],
    events: ['/site/events', ['Voir le calendrier', 'اطلعوا على الرزنامة']], news: ['/site/news', ['Voir les actualités', 'اطلعوا على الأخبار']],
  };
  const label = localised(lang, ctaLabelFr, ctaLabelAr);
  const heading = localised(lang, site.settings.heroTitleFr, site.settings.heroTitleAr);
  // Registration is only offered while something is open.
  const join = ctaTarget !== 'offers' || data.offers.length
    ? `<p><a class="cta" href="${targets[ctaTarget][0]}?lang=${lang}"${label.attrs}>${label.text ? esc(label.text) : t(lang, targets[ctaTarget][1])}</a></p>` : '';
  const second = site.settings.secondTarget;
  const also = second ? `<p><a class="cta ghost" href="${linkRoutes[second]}?lang=${lang}">${t(lang, secondNames[second])}</a></p>` : '';
  const hero = `<div class="hero"><div class="wrap"><div><h1${heading.attrs}>${esc(heading.text || site.name)}</h1>
${tag(lang, 'p', site.settings.taglineFr, site.settings.taglineAr, ' class="tagline"')}${join}${also}</div>${picture}</div></div>`;
  // Upcoming events stand beside the page: on the right in French, on the left in Arabic, below on a phone.
  const draw = (item: Block) => drawBlock(shell, data, item);
  const side = blocks.filter((item) => item.type === 'events').map(draw).join('');
  const main = blocks.filter((item) => item.type !== 'events').map(draw).join('');
  return layout(shell, '/', t(lang, ['Accueil', 'الرئيسية']),
    `<div class="home${side ? ' has-side' : ''}"><div class="home-main">${main}</div>${side ? `<aside class="side">${side}</aside>` : ''}</div>`, hero);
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
<p class="meta">${day(lang, post.publish_at)}${post.category ? ' · <bdi>' + esc(post.category) + '</bdi>' : ''}</p>
${post.event_starts_at ? eventList(lang, [eventEntry(post)], 'h2', 'h3') : ''}${image(post.media_id, alt)}
${prose(lang, post.body_fr, post.body_ar)}</article>`);
}

export function contentPage(shell: Shell, page: PageRow) {
  const { lang } = shell;
  const title = localised(lang, page.title_fr, page.title_ar);
  return layout(shell, '/site/pages/' + page.slug, title.text,
    `<article><h1${title.attrs}>${esc(title.text)}</h1>${prose(lang, page.body_fr, page.body_ar)}</article>`);
}
