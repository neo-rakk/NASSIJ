// What an existing organisation brings with it, and who may declare and verify each part. The nominal rights of the
// officers are reused: taking over adds no power of its own.
import type { Permission } from '../identity/access.ts';

type Domain = { label: [string, string]; record: Permission; verify: Permission };
const domain = (fr: string, ar: string, record: Permission, verify: Permission = record): Domain =>
  ({ label: [fr, ar], record, verify });

export const takeoverDomains = {
  governance: domain('Gouvernance et mandats', 'الحوكمة والعهدات', 'governance.manage'),
  members: domain('Adhérents', 'المنخرطون', 'people.manage', 'membership.manage'),
  families: domain('Familles', 'الأسر', 'family.manage'),
  memberships: domain('Adhésions et cotisations', 'العضوية والاشتراكات', 'membership.manage'),
  sections: domain('Sections et groupes', 'الفروع والأفواج', 'activities.manage'),
  activities: domain('Activités', 'النشاطات', 'activities.manage'),
  grades: domain('Grades et qualifications', 'الدرجات والمؤهلات', 'activities.manage'),
  receivables: domain('Créances et dettes', 'الديون المستحقة والمترتبة', 'finance.record', 'finance.approve'),
  'opening-balances': domain('Soldes comptables d’ouverture', 'الأرصدة المحاسبية الافتتاحية', 'finance.record', 'finance.approve'),
  budgets: domain('Budgets', 'الميزانيات', 'finance.record', 'finance.approve'),
  assets: domain('Patrimoine et inventaire', 'الممتلكات والجرد', 'finance.record', 'finance.approve'),
  documents: domain('Documents et archives', 'الوثائق والأرشيف', 'governance.manage'),
  obligations: domain('Échéances et obligations', 'الآجال والالتزامات', 'governance.manage'),
} as const;

export type TakeoverDomain = keyof typeof takeoverDomains;
export const domainCodes = Object.keys(takeoverDomains) as [TakeoverDomain, ...TakeoverDomain[]];
