// The dashboard is a list of blocks. A block shows itself only when queries.ts gave it data, which happens only
// under the matching right: a person holding several responsibilities gets the union, each block once.
// To add one: compute its data in queries.ts under its right, then add an entry here.
import type { Stat } from '../../../../packages/ui/src/kit.ts';
import { local } from '../activities/view.ts';
import { dinars } from '../finance/money.ts';
import { agendaLine } from '../governance/agenda-view.ts';
import { dateLine } from '../identity/view.ts';
import { esc, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { dashboard } from './queries.ts';

export type Data = Awaited<ReturnType<typeof dashboard>>;
export type Widget = {
  title: Text; rows: string[]; total?: number; empty: Text; more?: { href: string; label: Text };
  // The figures shown at the top of the page, when this block calls for an action or a follow-up.
  stats?: (Omit<Stat, 'label'> & { label: Text })[];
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
// Money keeps its exact amount; the colour is raised only when there is something to do.
const money = (amount: number | null, label: Text, href?: string, tone: 'neutral' | 'warn' | 'danger' = 'neutral') =>
  ({ value: amounts(amount), label, href, tone: amount ? tone : 'neutral' as const });
// A withheld value (D-085) is shown as such, never as zero.
const withheld = '—';
const amounts = (amount: number | null) => amount === null ? withheld : dinars(amount);
const counts = (count: number | null) => count ?? withheld;
const masking: Text = ['« — » : valeur masquée, elle porterait sur moins de 5 personnes.',
  '« — » : قيمة محجوبة لأنها تخص أقل من 5 أشخاص.'];
const line = (lang: Language, label: Text, value: string | number) =>
  `${t(lang, label)} : <strong><bdi>${value}</bdi></strong>`;
const figure = (value: number | null, label: Text, href?: string, tone: 'neutral' | 'warn' = 'neutral') =>
  ({ value: counts(value), label, href, tone: value ? tone : 'neutral' as const });

export const blocks: Block[] = [
  { id: 'treasury', widget: (lang, data) => {
    const books = data.books;
    if (!books) return undefined;
    // Figures link to the screens of the books only for who may open them.
    const href = data.detail.books ? '/finance' : undefined;
    const rows = [
      ...books.exercise ? [line(lang, ['Recettes de l’exercice', 'إيرادات السنة المالية'], amounts(books.exercise.revenue)),
        line(lang, ['Dépenses de l’exercice', 'مصاريف السنة المالية'], amounts(books.exercise.expense))]
        : [t(lang, ['Aucun exercice ne couvre la date du jour.', 'لا توجد سنة مالية تغطي تاريخ اليوم.'])],
      line(lang, ['Créances réglées', 'الديون المسددة'], amounts(books.receivables.paid) + ' / ' + amounts(books.receivables.due)),
      line(lang, ['Demandes de dépense à décider', 'طلبات صرف للبت فيها'], counts(books.toApprove.count)),
      line(lang, ['Dépenses approuvées à payer', 'مصاريف معتمدة للدفع'], counts(books.toPay.count)),
      ...books.funds.map((fund) => `<bdi>${esc(fund.label)}</bdi> : <strong><bdi>${amounts(fund.balance)}</bdi></strong>` +
        (fund.balance !== null && fund.balance < 0 ? ' · ' + t(lang, ['fonds en déficit', 'صندوق في حالة عجز']) : '')),
      ...data.detail.books ? [] : [t(lang, masking)],
    ];
    return { title: ['Trésorerie', 'الخزينة'], rows, empty: none,
      ...href ? { more: { href, label: ['Ouvrir les finances', 'فتح المالية'] as Text } } : {},
      stats: [money(books.cash, ['Solde des comptes bancaires', 'رصيد الحسابات البنكية'], href),
        money(books.receivables.outstanding, ['Reste à recouvrer', 'المبلغ المتبقي للتحصيل'], href),
        money(books.receivables.overdue, ['Dont échu', 'منه مستحق متأخر'], href, 'danger'),
        figure(books.toReconcile.count, ['Règlements à rapprocher', 'تسديدات للمطابقة'], href, 'warn')] };
  } },
  { id: 'registry', widget: (lang, data) => {
    const { members, familyRequests, contested } = data.registry;
    if (!members && familyRequests === undefined && contested === undefined) return undefined;
    const rows = members ? [line(lang, ['Adhésions des 30 derniers jours', 'انخراطات آخر 30 يوما'], counts(members.joined)),
      line(lang, ['Adhésions terminées sur 30 jours', 'انخراطات منتهية خلال 30 يوما'], counts(members.ended)),
      ...data.detail.members ? [] : [t(lang, masking)]] : [];
    return { title: ['Adhésions et identités', 'الانخراط والهويات'], rows, empty: none,
      stats: [
        ...members ? [figure(members.active, ['Adhérents actifs', 'المنخرطون النشطون'],
          data.detail.members ? '/identity/management' : undefined)] : [],
        ...familyRequests === undefined ? [] : [figure(familyRequests, ['Demandes familiales en cours', 'طلبات أسرية جارية'],
          '/identity/review', 'warn')],
        ...contested === undefined ? [] : [figure(contested, ['Identités en litige', 'هويات متنازع عليها'],
          '/identity/identifiers', 'warn')],
      ] };
  } },
  { id: 'sections', widget: (lang, data) => data.sections && {
    title: ['Sections', 'الفروع'], empty: ['Aucune section.', 'لا توجد فروع.'],
    rows: [...data.sections.map((section) => `<bdi>${esc(section.label)}</bdi> · ` + [
      line(lang, ['pratiquants', 'ممارسون'], counts(section.members)),
      line(lang, ['groupes', 'أفواج'], section.groups),
      ...section.capacity === undefined ? [] : [line(lang, ['places', 'مقاعد'], section.capacity)],
      ...section.attendance === undefined ? [] : [line(lang, ['présence sur 30 jours', 'الحضور خلال 30 يوما'],
        section.attendance === null ? withheld : section.attendance + ' %')],
    ].join(' · ')), ...data.detail.sections || !data.sections.length ? [] : [t(lang, masking)]],
    ...data.detail.sections ? { more: { href: '/activities', label: ['Sections et groupes', 'الفروع والأفواج'] as Text } } : {},
  } },
  { id: 'applications', widget: (lang, data) => {
    if (!data.applications) return undefined;
    const rows = data.applications.states.map((row) => `${t(lang, states[String(row.state)]!)} : <strong>${row.total}</strong>`);
    if (data.applications.retention) rows.push(t(lang, ['Dossiers clos dont les pièces ont dépassé leur durée',
      'ملفات مغلقة تجاوزت وثائقها مدة الحفظ']) + ` : <strong>${data.applications.retention}</strong>`);
    const waiting = Number(data.applications.states.find((row) => row.state === 'submitted')?.total ?? 0);
    return { title: ['Dossiers d’inscription', 'ملفات التسجيل'], rows, empty: none,
      more: { href: '/activities/applications', label: ['Ouvrir les dossiers', 'فتح الملفات'] },
      stats: [figure(waiting, ['Dossiers à examiner', 'ملفات للدراسة'], '/activities/applications', 'warn')] };
  } },
  { id: 'attendance', widget: (lang, data) => data.activity && {
    title: ['Présences à saisir', 'حضور يجب تسجيله'], rows: data.activity.unrecorded.rows.map(sessionLine(lang)),
    total: data.activity.unrecorded.total, empty: none,
    stats: [figure(data.activity.unrecorded.total, ['Présences à saisir', 'حضور يجب تسجيله'], '/activities', 'warn')],
  } },
  { id: 'sessions', widget: (lang, data) => data.activity && {
    title: ['Séances des 7 prochains jours', 'حصص الأيام السبعة القادمة'], rows: data.activity.upcoming.rows.map(sessionLine(lang)),
    total: data.activity.upcoming.total, empty: ['Aucune séance prévue.', 'لا توجد حصص مبرمجة.'],
    stats: [figure(data.activity.upcoming.total, ['Séances à venir (7 jours)', 'حصص قادمة (7 أيام)'], '/activities')],
  } },
  { id: 'governance', widget: (lang, data) => ({
    title: ['Gouvernance', 'الحوكمة'], rows: data.governance.rows.map((item) => agendaLine(lang, item)),
    total: data.governance.total, empty: none,
    more: { href: '/governance/agenda', label: ['Toutes les échéances', 'كل الآجال'] },
    ...data.governance.total ? { stats: [figure(data.governance.total, ['Échéances à traiter', 'آجال يجب معالجتها'],
      '/governance/agenda', 'warn')] } : {},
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
