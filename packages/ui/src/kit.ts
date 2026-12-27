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
