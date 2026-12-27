import { card, emptyState, stats } from '../../../../packages/ui/src/kit.ts';
import { page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { blocks } from './blocks.ts';
import type { Data, Widget } from './blocks.ts';

const link = (lang: Language, href: string, text: Text) => `<a href="${href}?lang=${lang}">${t(lang, text)}</a>`;

function draw(lang: Language, widget: Widget) {
  const content = widget.rows.length ? '<ul>' + widget.rows.map((row) => row.startsWith('<li>') ? row : '<li>' + row + '</li>').join('') + '</ul>'
    : emptyState(t(lang, widget.empty));
  const total = widget.total ?? 0;
  const cut = total > widget.rows.length
    ? '<p>' + t(lang, [`${widget.rows.length} affichés sur ${total}.`, `يظهر ${widget.rows.length} من ${total}.`]) + '</p>' : '';
  return card(t(lang, widget.title) + (total ? ' (' + total + ')' : ''), content,
    cut + (widget.more ? '<p>' + link(lang, widget.more.href, widget.more.label) + '</p>' : ''));
}

export function dashboardPage(lang: Language, recette: boolean, data: Data) {
  const widgets = blocks.flatMap((block) => block.widget(lang, data) ?? []);
  const figures = widgets.flatMap((widget) => (widget.stats ?? []).map((stat) =>
    ({ ...stat, label: t(lang, stat.label), href: stat.href && stat.href + '?lang=' + lang })));
  const shortcuts = [
    data.activities ? link(lang, '/activities', ['Sections et groupes', 'الفروع والأفواج']) : '',
    data.people ? link(lang, '/identity/management', ['Gestion des dossiers', 'إدارة الملفات']) : '',
    data.finance ? link(lang, '/finance', ['Finances', 'المالية']) : '',
    link(lang, '/governance', ['Gouvernance', 'الحوكمة']),
    link(lang, '/identity', ['Mon dossier', 'ملفي']),
    link(lang, '/family', ['Espace famille', 'فضاء الأسرة']),
  ].filter(Boolean).map((item) => '<li>' + item + '</li>').join('');
  return page(lang, ['Tableau de bord', 'لوحة المتابعة'],
    '<p>' + t(lang, ['Seul ce que vos responsabilités permettent de voir apparaît ici. Aucune action n’est faite automatiquement.',
      'لا يظهر هنا إلا ما تسمح مسؤولياتك بالاطلاع عليه. لا ينفذ أي إجراء تلقائيا.']) + '</p>' + stats(figures) +
    `<nav aria-label="${t(lang, ['Accès rapides', 'وصول سريع'])}"><ul class="nj-chips">${shortcuts}</ul></nav>` +
    `<div class="nj-grid">${widgets.map((widget) => draw(lang, widget)).join('')}</div>`,
    recette, '/dashboard');
}
