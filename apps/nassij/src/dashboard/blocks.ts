// The dashboard is a list of blocks. A block shows itself only when queries.ts gave it data, which happens only
// under the matching right: a person holding several responsibilities gets the union, each block once.
// To add one: compute its data in queries.ts under its right, then add an entry here.
import type { Stat } from '../../../../packages/ui/src/kit.ts';
import { local } from '../activities/view.ts';
import { agendaLine } from '../governance/agenda-view.ts';
import { dateLine } from '../identity/view.ts';
import { esc, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { dashboard } from './queries.ts';

export type Data = Awaited<ReturnType<typeof dashboard>>;
export type Widget = {
  title: Text; rows: string[]; total?: number; empty: Text; more?: { href: string; label: Text };
  // The figure shown at the top of the page, when this block calls for an action or a follow-up.
  stat?: Omit<Stat, 'label'> & { label: Text };
};
type Block = { id: string; widget: (lang: Language, data: Data) => Widget | undefined };

const none: Text = ['Rien à signaler.', 'لا يوجد ما يذكر.'];
const states: Record<string, Text> = {
  submitted: ['À examiner', 'للدراسة'], 'needs-info': ['Complément attendu', 'في انتظار الاستكمال'],
  accepted: ['Acceptés, à confirmer', 'مقبولة في انتظار التأكيد'], waitlisted: ['Liste d’attente', 'قائمة الانتظار'],
};
type Session = NonNullable<Data['activity']>['upcoming']['rows'][number];
const sessionLine = (lang: Language) => (row: Session) =>
  `<a href="/activities/groups/${esc(String(row.group_id))}?lang=${lang}"><bdi>${esc(String(row.label))}</bdi></a> · ` +
  `<bdi>${local(row.starts_at)}</bdi> · <bdi>${esc(String(row.place))}</bdi>`;
const figure = (value: number, label: Text, href: string, tone: 'neutral' | 'warn' = 'neutral') =>
  ({ value, label, href, tone: value ? tone : 'neutral' as const });

export const blocks: Block[] = [
  { id: 'applications', widget: (lang, data) => {
    if (!data.applications) return undefined;
    const rows = data.applications.states.map((row) => `${t(lang, states[String(row.state)]!)} : <strong>${row.total}</strong>`);
    if (data.applications.retention) rows.push(t(lang, ['Dossiers clos dont les pièces ont dépassé leur durée',
      'ملفات مغلقة تجاوزت وثائقها مدة الحفظ']) + ` : <strong>${data.applications.retention}</strong>`);
    const waiting = Number(data.applications.states.find((row) => row.state === 'submitted')?.total ?? 0);
    return { title: ['Dossiers d’inscription', 'ملفات التسجيل'], rows, empty: none,
      more: { href: '/activities/applications', label: ['Ouvrir les dossiers', 'فتح الملفات'] },
      stat: figure(waiting, ['Dossiers à examiner', 'ملفات للدراسة'], '/activities/applications', 'warn') };
  } },
  { id: 'attendance', widget: (lang, data) => data.activity && {
    title: ['Présences à saisir', 'حضور يجب تسجيله'], rows: data.activity.unrecorded.rows.map(sessionLine(lang)),
    total: data.activity.unrecorded.total, empty: none,
    stat: figure(data.activity.unrecorded.total, ['Présences à saisir', 'حضور يجب تسجيله'], '/activities', 'warn'),
  } },
  { id: 'sessions', widget: (lang, data) => data.activity && {
    title: ['Séances des 7 prochains jours', 'حصص الأيام السبعة القادمة'], rows: data.activity.upcoming.rows.map(sessionLine(lang)),
    total: data.activity.upcoming.total, empty: ['Aucune séance prévue.', 'لا توجد حصص مبرمجة.'],
    stat: figure(data.activity.upcoming.total, ['Séances à venir (7 jours)', 'حصص قادمة (7 أيام)'], '/activities'),
  } },
  { id: 'governance', widget: (lang, data) => ({
    title: ['Gouvernance', 'الحوكمة'], rows: data.governance.rows.map((item) => agendaLine(lang, item)),
    total: data.governance.total, empty: none,
    more: { href: '/governance/agenda', label: ['Toutes les échéances', 'كل الآجال'] },
    ...data.governance.total ? { stat: figure(data.governance.total, ['Échéances à traiter', 'آجال يجب معالجتها'],
      '/governance/agenda', 'warn') } : {},
  }) },
  { id: 'qualifications', widget: (lang, data) => data.management && {
    title: ['Qualifications à renouveler', 'مؤهلات يجب تجديدها'], rows: data.management.renewals.rows.map((row) =>
      `<bdi>${esc(String(row.name))}</bdi> · <bdi>${esc(String(row.label))}</bdi> · ` +
      t(lang, String(row.valid_until) < data.today ? ['expirée le', 'انتهت في'] : ['expire le', 'تنتهي في']) + ' ' +
      dateLine(String(row.valid_until))), total: data.management.renewals.total, empty: none,
  } },
  { id: 'closing', widget: (lang, data) => data.management && {
    title: ['Inscriptions qui ferment bientôt', 'تسجيلات تغلق قريبا'], rows: data.management.closing.rows.map((row) =>
      `<bdi>${esc(String(row[lang === 'ar' ? 'title_ar' : 'title_fr']))}</bdi> · ` +
      t(lang, ['jusqu’au', 'إلى غاية']) + ' ' + dateLine(String(row.closes_on))), total: data.management.closing.total,
    empty: none, more: { href: '/activities/offers', label: ['Campagnes d’inscription', 'حملات التسجيل'] },
  } },
];
