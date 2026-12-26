import { local } from '../activities/view.ts';
import { agendaLine } from '../governance/agenda-view.ts';
import { dateLine } from '../identity/view.ts';
import { esc, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { dashboard } from './queries.ts';

type Data = Awaited<ReturnType<typeof dashboard>>;
const states: Record<string, Text> = {
  submitted: ['À examiner', 'للدراسة'], 'needs-info': ['Complément attendu', 'في انتظار الاستكمال'],
  accepted: ['Acceptés, à confirmer', 'مقبولة في انتظار التأكيد'], waitlisted: ['Liste d’attente', 'قائمة الانتظار'],
};

const link = (lang: Language, href: string, text: Text) => `<a href="${href}?lang=${lang}">${t(lang, text)}</a>`;

function section(lang: Language, title: Text, rows: string[], total: number | undefined, empty: Text, more = '') {
  const content = rows.length ? '<ul>' + rows.map((row) => row.startsWith('<li>') ? row : '<li>' + row + '</li>').join('') + '</ul>'
    : '<p>' + t(lang, empty) + '</p>';
  const cut = total !== undefined && total > rows.length ? '<p>' + t(lang, [`${rows.length} affichés sur ${total}.`, `يظهر ${rows.length} من ${total}.`]) + '</p>' : '';
  return `<section class="panel"><h2>${t(lang, title)}${total ? ' (' + total + ')' : ''}</h2>${content}${cut}${more}</section>`;
}

export function dashboardPage(lang: Language, recette: boolean, data: Data) {
  const none: Text = ['Rien à signaler.', 'لا يوجد ما يذكر.'];
  const parts = [section(lang, ['Gouvernance', 'الحوكمة'],
    data.governance.rows.map((item) => agendaLine(lang, item)), data.governance.total, none,
    '<p>' + link(lang, '/governance/agenda', ['Toutes les échéances', 'كل الآجال']) + '</p>')];

  if (data.applications) {
    const counts = data.applications.states.map((row) =>
      `${t(lang, states[String(row.state)]!)} : <strong>${row.total}</strong>`);
    if (data.applications.retention) counts.push(t(lang, ['Dossiers clos dont les pièces ont dépassé leur durée', 'ملفات مغلقة تجاوزت وثائقها مدة الحفظ']) +
      ` : <strong>${data.applications.retention}</strong>`);
    parts.push(section(lang, ['Dossiers d’inscription', 'ملفات التسجيل'], counts, undefined, none,
      '<p>' + link(lang, '/activities/applications', ['Ouvrir les dossiers', 'فتح الملفات']) + '</p>'));
  }

  if (data.activity) {
    const session = (row: NonNullable<Data['activity']>['upcoming']['rows'][number]) =>
      `<a href="/activities/groups/${esc(String(row.group_id))}?lang=${lang}"><bdi>${esc(String(row.label))}</bdi></a> · ` +
      `${local(row.starts_at)} · <bdi>${esc(String(row.place))}</bdi>`;
    parts.push(section(lang, ['Présences à saisir', 'حضور يجب تسجيله'], data.activity.unrecorded.rows.map(session),
      data.activity.unrecorded.total, none),
    section(lang, ['Séances des 7 prochains jours', 'حصص الأيام السبعة القادمة'], data.activity.upcoming.rows.map(session),
      data.activity.upcoming.total, ['Aucune séance prévue.', 'لا توجد حصص مبرمجة.']));
  }

  if (data.management) {
    const { renewals, closing } = data.management;
    parts.push(section(lang, ['Qualifications à renouveler', 'مؤهلات يجب تجديدها'], renewals.rows.map((row) =>
      `<bdi>${esc(String(row.name))}</bdi> · <bdi>${esc(String(row.label))}</bdi> · ` +
      t(lang, String(row.valid_until) < data.today ? ['expirée le', 'انتهت في'] : ['expire le', 'تنتهي في']) + ' ' +
      dateLine(String(row.valid_until))), renewals.total, none),
    section(lang, ['Inscriptions qui ferment bientôt', 'تسجيلات تغلق قريبا'], closing.rows.map((row) =>
      `<bdi>${esc(String(row[lang === 'ar' ? 'title_ar' : 'title_fr']))}</bdi> · ` +
      t(lang, ['jusqu’au', 'إلى غاية']) + ' ' + dateLine(String(row.closes_on))), closing.total, none,
      '<p>' + link(lang, '/activities/offers', ['Campagnes d’inscription', 'حملات التسجيل']) + '</p>'));
  }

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
      'لا يظهر هنا إلا ما تسمح مسؤولياتك بالاطلاع عليه. لا ينفذ أي إجراء تلقائيا.']) + '</p>' +
    `<nav aria-label="${t(lang, ['Accès rapides', 'وصول سريع'])}"><ul>${shortcuts}</ul></nav>` + parts.join(''),
    recette, '/dashboard');
}
