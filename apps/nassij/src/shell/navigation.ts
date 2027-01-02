// The menu, built from what the person may actually open. Hiding an entry protects nothing: every route keeps its
// own server-side check.
import type { NavGroup, NavItem } from '../../../../packages/ui/src/shell.ts';

export type Rights = {
  technical: boolean;
  // Organisation-wide permissions, and those held for one organ or one family only.
  broad: ReadonlySet<string>;
  any: ReadonlySet<string>;
  coach: boolean;
  club: boolean;
  settings: boolean;
  // The organisation existed before NASSIJ.
  takeover?: boolean;
};

type Entry = NavItem & { when: (rights: Rights) => boolean };
const broad = (...permissions: string[]) => (rights: Rights) => permissions.some((item) => rights.broad.has(item));
const person = (rights: Rights) => !rights.technical;
export const canManageEdition = (technical: boolean, permissions: ReadonlySet<string>) =>
  technical || permissions.has('governance.manage');

const governance = (rights: Rights) => [...rights.any].some((item) => /^(governance|meeting)\./.test(item));

const groups: { label: NavGroup['label']; items: Entry[] }[] = [
  { label: ['Accueil', 'الرئيسية'], items: [
    { href: '/dashboard', label: ['Tableau de bord', 'لوحة المتابعة'], icon: 'home', when: person },
    { href: '/notifications', label: ['Notifications', 'الإشعارات'], icon: 'bell', when: person },
  ] },
  { label: ['Mon espace', 'فضائي'], items: [
    { href: '/identity', label: ['Mon dossier', 'ملفي'], icon: 'person', when: person },
    { href: '/identity/privacy', label: ['Mes données', 'بياناتي'], icon: 'shield', when: person },
    { href: '/family', label: ['Espace famille', 'فضاء الأسرة'], icon: 'family', when: person },
    { href: '/activities/mine', label: ['Mes activités', 'نشاطاتي'], icon: 'calendar', when: person },
    { href: '/finance/mine', label: ['Mes cotisations', 'اشتراكاتي'], icon: 'money', when: person },
  ] },
  { label: ['Association', 'الجمعية'], items: [
    { href: '/cards', label: ['Cartes d’adhérent', 'بطاقات المنخرطين'], icon: 'person', when: person },
    { href: '/takeover', label: ['Reprise de l’existant', 'استلام الوضع القائم'], icon: 'folder', when: (rights) =>
      Boolean(rights.takeover) && (rights.technical || broad('governance.manage', 'people.manage', 'membership.manage',
        'family.manage', 'activities.manage', 'finance.record', 'finance.approve')(rights)) },
    { href: '/identity/management', label: ['Dossiers', 'الملفات'], icon: 'folder',
      when: broad('people.manage', 'membership.manage', 'family.manage', 'members.read') },
    { href: '/takeover/import', label: ['Importer l’existant', 'استيراد الموجود'], icon: 'file',
      when: broad('people.manage', 'family.manage', 'activities.manage', 'finance.record', 'governance.manage') },
    { href: '/archives', label: ['Documents et archives', 'الوثائق والأرشيف'], icon: 'file', when: broad('governance.manage') },
    { href: '/documents', label: ['Modèles et documents', 'النماذج والوثائق'], icon: 'file',
      when: broad('governance.read', 'governance.manage') },
    { href: '/identity/privacy/requests', label: ['Demandes sur les données', 'طلبات حول البيانات'], icon: 'shield',
      when: broad('people.manage') },
    { href: '/identity/review', label: ['Demandes familiales', 'طلبات الأسر'], icon: 'people',
      when: (rights) => rights.any.has('family.decide') },
    { href: '/governance', label: ['Gouvernance', 'الحوكمة'], icon: 'governance', when: governance },
    { href: '/governance/beneficiaries', label: ['Bénéficiaires effectifs', 'المستفيدون الحقيقيون'], icon: 'shield',
      when: broad('governance.manage') },
    { href: '/governance/agenda', label: ['Échéances', 'الآجال'], icon: 'calendar', when: governance },
  ] },
  { label: ['Activités', 'النشاطات'], items: [
    { href: '/activities', label: ['Sections et groupes', 'الفروع والأفواج'], icon: 'activity',
      when: (rights) => rights.coach || rights.any.has('activities.read') ||
        broad('activities.manage', 'registration.decide')(rights) },
    { href: '/activities/offers', label: ['Campagnes d’inscription', 'حملات التسجيل'], icon: 'file', when: broad('activities.manage') },
    { href: '/activities/applications', label: ['Dossiers d’inscription', 'ملفات التسجيل'], icon: 'folder', when: broad('registration.decide') },
    { href: '/activities/grades', label: ['Grades', 'الدرجات'], icon: 'grade',
      when: (rights) => rights.club && rights.broad.has('activities.manage') },
  ] },
  { label: ['Gestion', 'التسيير'], items: [
    { href: '/finance', label: ['Finances', 'المالية'], icon: 'money', when: broad('finance.read', 'finance.record', 'finance.approve') },
    { href: '/debts', label: ['Dettes', 'الديون'], icon: 'money', when: broad('finance.read', 'finance.record', 'finance.approve') },
    { href: '/assets', label: ['Patrimoine', 'الممتلكات'], icon: 'folder', when: broad('finance.read', 'finance.record', 'finance.approve') },
    { href: '/communication', label: ['Site public', 'الموقع العمومي'], icon: 'site', when: broad('site.edit', 'site.publish') },
    { href: '/communication/messages', label: ['Messages', 'الرسائل'], icon: 'message', when: broad('communication.send') },
    { href: '/edition', label: ['Mon édition NASSIJ', 'نسختي من نسيج'], icon: 'shield',
      when: (rights) => canManageEdition(rights.technical, rights.broad) },
    { href: '/configuration', label: ['Configuration', 'الإعدادات'], icon: 'settings', when: (rights) => rights.settings },
  ] },
  { label: ['Exploitation technique', 'التشغيل التقني'], items: [
    { href: '/private', label: ['Console technique', 'لوحة التحكم التقنية'], icon: 'shield', when: (rights) => rights.technical },
    { href: '/private/audit', label: ['Journal technique', 'السجل التقني'], icon: 'log', when: (rights) => rights.technical },
  ] },
];

export function navigationFor(rights: Rights): NavGroup[] {
  return groups.flatMap((group) => {
    const items = group.items.filter((item) => item.when(rights)).map(({ href, label, icon }) => ({ href, label, icon }));
    return items.length ? [{ label: group.label, items }] : [];
  });
}
