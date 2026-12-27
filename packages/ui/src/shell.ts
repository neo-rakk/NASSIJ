// The frame around every signed-in screen. All addresses are prefixed by `base`, empty at the root of a host.
import { brandFile, uiAddresses } from './assets.ts';
import { esc, t } from './html.ts';
import type { Language, Text } from './html.ts';
import { icon } from './icons.ts';
import type { Icon } from './icons.ts';

export type NavItem = { href: string; label: Text; icon: Icon };
export type NavGroup = { label: Text; items: NavItem[] };
export type Frame = {
  base?: string; home: string; organisation: string; user: string; navigation: NavGroup[]; unread?: number;
  notifications?: string; logout: string;
};

// The official logo, never redrawn nor recoloured. With `compact`, the emblem alone is offered for a collapsed column.
export function wordmark(lang: Language, base = '', compact = false) {
  const name = t(lang, ['NASSIJ', 'نسيج']);
  const logo = brandFile('logo-' + lang);
  if (!logo) return `<span>${name}</span>`;
  const emblem = compact ? brandFile('emblem') : undefined;
  return `<img class="nj-logo" src="${base}/${logo}" alt="${name}" width="120" height="40">` +
    (emblem ? `<img class="nj-emblem" src="${base}/${emblem}" alt="" width="40" height="40">` : '');
}

const languages = (lang: Language, route: string) =>
  `<nav class="nj-lang" aria-label="${t(lang, ['Langue', 'اللغة'])}">` + (['fr', 'ar'] as const).map((target) =>
    `<a href="${esc(route)}?lang=${target}" lang="${target}"${target === lang ? ' aria-current="true"' : ''}>${target === 'fr' ? 'Français' : 'العربية'}</a>`)
    .join('') + '</nav>';

export function frame(lang: Language, data: Frame, route: string, content: string) {
  const base = data.base ?? '';
  const href = (path: string) => esc(base + path + '?lang=' + lang);
  const items = data.navigation.flatMap((group) => group.items);
  // The entry of the longest matching address is the current one, so a detail page keeps its section lit.
  const current = items.filter((item) => route === item.href || route.startsWith(item.href + '/'))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const groups = data.navigation.map((group) => `<div class="nj-group"><p>${t(lang, group.label)}</p><ul>` +
    group.items.map((item) => {
      const label = esc(t(lang, item.label));
      return `<li><a href="${href(item.href)}" data-label="${label}"${item === current ? ' aria-current="page"' : ''}>${icon(item.icon)}<span class="nj-label">${label}</span></a></li>`;
    }).join('') + '</ul></div>').join('');
  const unread = data.unread ?? 0;
  const bell = data.notifications ? `<a class="nj-icon-button" href="${href(data.notifications)}">${icon('bell')}<span class="sr-only">${t(lang, ['Notifications', 'الإشعارات'])}</span>${unread ? `<span class="nj-badge is-warn">${unread}<span class="sr-only"> ${t(lang, ['non lues', 'غير مقروءة'])}</span></span>` : ''}</a>` : '';
  const crumbs = current && route !== current.href
    ? `<nav class="nj-crumbs" aria-label="${t(lang, ['Fil d’Ariane', 'مسار التصفح'])}"><a href="${href(current.href)}">${t(lang, current.label)}</a></nav>` : '';
  return `<a class="nj-skip" href="#main">${t(lang, ['Aller au contenu', 'انتقل إلى المحتوى'])}</a><div class="nj-frame">
<aside class="nj-side" id="nj-side" popover><button type="button" class="nj-icon-button nj-close" popovertarget="nj-side" popovertargetaction="hide">${icon('close')}<span class="sr-only">${t(lang, ['Fermer le menu', 'إغلاق القائمة'])}</span></button>
<a class="nj-brand" href="${href(data.home)}">${wordmark(lang, base, true)}</a><div class="nj-weave" aria-hidden="true"></div>
<nav aria-label="${t(lang, ['Menu principal', 'القائمة الرئيسية'])}">${groups}</nav></aside>
<div class="nj-body"><header class="nj-top"><button type="button" class="nj-icon-button nj-menu-button" popovertarget="nj-side">${icon('menu')}<span class="sr-only">${t(lang, ['Ouvrir le menu', 'فتح القائمة'])}</span></button>
<button type="button" class="nj-icon-button nj-collapse" aria-controls="nj-side" aria-expanded="true">${icon('collapse')}<span class="sr-only">${t(lang, ['Replier le menu', 'طي القائمة'])}</span></button>
<span class="nj-org"><bdi>${esc(data.organisation)}</bdi></span>${languages(lang, base + route)}${bell}
<details class="nj-menu"><summary>${icon('person')}<span class="nj-user-name"><bdi>${esc(data.user)}</bdi></span><span class="sr-only">${t(lang, ['Mon compte', 'حسابي'])}</span></summary>
<div><p><bdi>${esc(data.user)}</bdi></p><form action="${href(data.logout)}" method="post"><button>${t(lang, ['Se déconnecter', 'تسجيل الخروج'])}</button></form></div></details></header>
<main id="main" tabindex="-1">${crumbs}${content}</main></div></div>`;
}

export function htmlDocument(lang: Language, options: {
  title: string; body: string; base?: string; stylesheets?: string[]; bodyClass?: string;
}) {
  const base = options.base ?? '';
  const sheets = [base + '/' + uiAddresses.css, ...options.stylesheets ?? []]
    .map((sheet) => `<link rel="stylesheet" href="${esc(sheet)}">`).join('');
  const emblem = brandFile('emblem');
  const touch = brandFile('icon-touch');
  const favicon = (emblem ? `<link rel="icon" href="${esc(base + '/' + emblem)}">` : '') +
    (touch ? `<link rel="apple-touch-icon" href="${esc(base + '/' + touch)}">` : '');
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#073633">
<title>${esc(options.title)}</title>${favicon}${sheets}<script defer src="${esc(base + '/' + uiAddresses.script)}"></script></head>
<body${options.bodyClass ? ` class="${options.bodyClass}"` : ''}>${options.body}</body></html>`;
}
