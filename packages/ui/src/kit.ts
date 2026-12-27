// Common components. Arguments named `…Html` or `body` are trusted markup; every other string is escaped here.
import { esc, t } from './html.ts';
import type { Language } from './html.ts';

export type Tone = 'neutral' | 'ok' | 'warn' | 'danger';
const tone = (value: Tone) => value === 'neutral' ? '' : ' is-' + value;

export const card = (title: string, body: string, footer = '') =>
  `<section class="nj-card"><h2>${esc(title)}</h2>${body}${footer ? `<div class="nj-card-foot">${footer}</div>` : ''}</section>`;

export type Stat = { label: string; value: number | string; href?: string; tone?: Tone };
export function stats(items: Stat[]) {
  if (!items.length) return '';
  return '<ul class="nj-stats">' + items.map((item) => {
    const content = `<strong><bdi>${esc(String(item.value))}</bdi></strong><span>${esc(item.label)}</span>`;
    return `<li class="nj-stat${tone(item.tone ?? 'neutral')}">` +
      (item.href ? `<a href="${esc(item.href)}">${content}</a>` : content) + '</li>';
  }).join('') + '</ul>';
}

export const badge = (text: string, value: Tone = 'neutral') => `<span class="nj-badge${tone(value)}">${esc(text)}</span>`;

export const emptyState = (message: string, actionHtml = '') =>
  `<div class="nj-empty"><p>${esc(message)}</p>${actionHtml}</div>`;

export function table(caption: string, head: string[], rows: string[][]) {
  return `<div class="scroll" role="region" tabindex="0" aria-label="${esc(caption)}"><table><caption>${esc(caption)}</caption><thead><tr>` +
    head.map((cell) => `<th scope="col">${esc(cell)}</th>`).join('') + '</tr></thead><tbody>' +
    rows.map((row) => '<tr>' + row.map((cell) => `<td>${cell}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>';
}

// Progress through a long form or an installation; `current` counts from 0.
export function steps(lang: Language, labels: string[], current: number) {
  return `<ol class="nj-steps" aria-label="${t(lang, ['Étapes', 'المراحل'])}">` + labels.map((label, index) =>
    `<li${index === current ? ' aria-current="step"' : index < current ? ' class="is-done"' : ''}>${esc(label)}</li>`).join('') + '</ol>';
}

// Filters and search above a list: a plain GET form.
export const toolbar = (action: string, fieldsHtml: string, submit: string) =>
  `<form class="nj-toolbar" method="get" action="${esc(action)}" role="search">${fieldsHtml}<button class="nj-btn is-secondary">${esc(submit)}</button></form>`;

// `href` builds the address of one page; pages count from 1.
export function pagination(lang: Language, page: number, more: boolean, href: (page: number) => string) {
  if (page <= 1 && !more) return '';
  const link = (target: number, text: string, rel: string) => `<a class="nj-btn is-secondary" rel="${rel}" href="${esc(href(target))}">${text}</a>`;
  return `<nav class="nj-pagination" aria-label="${t(lang, ['Pages', 'الصفحات'])}">` +
    (page > 1 ? link(page - 1, t(lang, ['Précédent', 'السابق']), 'prev') : '') +
    (more ? link(page + 1, t(lang, ['Suivant', 'التالي']), 'next') : '') + '</nav>';
}

const voids = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
// A long screen written as headings and blocks becomes one card per heading, with links to reach each of them.
// `body` is trusted, balanced markup. Only headings at the top level open a card: one inside a notice stays there.
export function sections(lang: Language, body: string) {
  let depth = 0;
  const starts: number[] = [];
  for (const tag of body.matchAll(/<(\/?)([a-z][a-z0-9]*)\b(?:"[^"]*"|'[^']*'|[^>"'])*?(\/?)>/gi)) {
    const [, closing, name, selfClosed] = tag;
    if (closing) depth -= 1;
    else {
      if (depth === 0 && name!.toLowerCase() === 'h2') starts.push(tag.index);
      if (!selfClosed && !voids.has(name!.toLowerCase())) depth += 1;
    }
  }
  if (!starts.length) return body;
  const links: string[] = [];
  const cards = starts.map((start, index) => {
    const part = body.slice(start, starts[index + 1]);
    const title = /^<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(part)?.[1] ?? '';
    links.push(`<li><a href="#part-${index + 1}">${title}</a></li>`);
    return `<section class="nj-card nj-part" id="part-${index + 1}">${part}</section>`;
  }).join('');
  const jump = starts.length > 2
    ? `<nav aria-label="${t(lang, ['Dans cette page', 'في هذه الصفحة'])}"><ul class="nj-chips">${links.join('')}</ul></nav>` : '';
  return body.slice(0, starts[0]) + jump + cards;
}
