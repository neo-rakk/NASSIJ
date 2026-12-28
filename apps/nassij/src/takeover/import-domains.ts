// What can be taken over from the organisation's existing records, column by column. NASSIJ never invents a value:
// a column left empty stays unknown.
import type { DocumentKind } from '../archives/commands.ts';
import type { Text } from '../view.ts';
import type { Permission } from '../identity/access.ts';

type Kind = 'text' | 'date' | 'past-date' | 'amount';
export type Column = { key: string; label: Text; kind: Kind; required?: boolean; max?: number; example: Text };
// The same codes as the takeover centre.
export type DomainCode = 'memberships' | 'sections' | 'activities' | 'grades' | 'qualifications' |
  'receivables' | 'opening-balances' | 'budgets' | 'assets' |
  'documents' | 'obligations' | 'debts' |
  'families';
export type Domain = {
  code: DomainCode; label: Text; permission: Permission; columns: Column[];
  // Columns that together identify a record: the same values twice in one file is a duplicate.
  unique: string[];
};

const column = (key: string, fr: string, ar: string, kind: Kind, example: [string, string], options: Partial<Column> = {}): Column =>
  ({ key, label: [fr, ar], kind, example, ...options });
const name = (key: string, fr: string, ar: string, example: [string, string], required = true) =>
  column(key, fr, ar, 'text', example, { required, max: 120 });
const proof = column('reference', 'Référence du justificatif', 'مرجع الإثبات', 'text', ['Registre 2024, p. 3', 'سجل 2024، ص 3'],
  { required: true, max: 120 });
const sectionColumn = name('section', 'Section', 'الفرع', ['Judo', 'الجيدو']);

// The words a file may use for the nature of a qualification.
export const qualificationKinds = new Map<string, 'category' | 'level' | 'condition'>([
  ['category', 'category'], ['catégorie', 'category'], ['صنف', 'category'], ['level', 'level'], ['niveau', 'level'],
  ['مستوى', 'level'], ['condition', 'condition'], ['شرط', 'condition'],
]);

// The words a file may use for the state of an asset; left empty, it has not been observed.
export const assetStateWords = new Map<string, 'good' | 'worn' | 'damaged' | 'unknown'>([
  ['', 'unknown'], ['bon', 'good'], ['جيدة', 'good'], ['usé', 'worn'], ['مستعمل', 'worn'], ['dégradé', 'damaged'],
  ['متضرر', 'damaged'], ['non constaté', 'unknown'], ['غير معاين', 'unknown'],
]);

// The words a file may use for the nature of a document.
export const documentKindWords = new Map<string, DocumentKind>([
  ['statuts', 'statutes'], ['قانون أساسي', 'statutes'], ['agrément', 'approval'], ['اعتماد', 'approval'],
  ['procès-verbal', 'minutes'], ['محضر', 'minutes'], ['courrier', 'correspondence'], ['مراسلة', 'correspondence'],
  ['convention', 'agreement'], ['اتفاقية', 'agreement'], ['comptable', 'accounting'], ['محاسبية', 'accounting'],
  ['registre', 'register'], ['سجل', 'register'], ['autre', 'other'], ['أخرى', 'other'],
]);

export const domains: Domain[] = [
  { code: 'memberships', label: ['Adhérents et adhésions', 'المنخرطون والانخراطات'], permission: 'people.manage', unique: ['name', 'birthDate'], columns: [
    name('name', 'Nom et prénom', 'الاسم واللقب', ['Amine Exemple', 'أمين مثال']),
    column('birthDate', 'Date de naissance', 'تاريخ الميلاد', 'past-date', ['14/03/2012', '14/03/2012']),
    column('memberSince', 'Adhérent depuis le', 'منخرط منذ', 'past-date', ['01/09/2023', '01/09/2023']),
    name('representative', 'Représentant légal', 'الممثل الشرعي', ['Salima Exemple', 'سليمة مثال'], false),
    proof,
  ] },
  { code: 'sections', label: ['Sections et groupes', 'الفروع والأفواج'], permission: 'activities.manage',
    unique: ['section', 'season', 'group'], columns: [
      sectionColumn,
      name('discipline', 'Discipline', 'الاختصاص', ['Judo', 'الجيدو'], false),
      name('group', 'Groupe', 'الفوج', ['Benjamins', 'الأصاغر'], false),
      column('season', 'Saison', 'الموسم', 'text', ['2026-2027', '2026-2027'], { max: 40 }),
      proof,
    ] },
  { code: 'activities', label: ['Activités et séances', 'النشاطات والحصص'], permission: 'activities.manage',
    unique: ['section', 'group', 'season', 'date', 'startsAt'], columns: [
      sectionColumn,
      name('group', 'Groupe', 'الفوج', ['Benjamins', 'الأصاغر']),
      column('season', 'Saison', 'الموسم', 'text', ['2026-2027', '2026-2027'], { required: true, max: 40 }),
      column('date', 'Date de séance', 'تاريخ الحصة', 'date', ['15/09/2026', '15/09/2026'], { required: true }),
      column('startsAt', 'Heure de début (HH:MM)', 'وقت البداية (HH:MM)', 'text', ['18:00', '18:00'], { required: true, max: 5 }),
      column('endsAt', 'Heure de fin (HH:MM)', 'وقت النهاية (HH:MM)', 'text', ['19:30', '19:30'], { required: true, max: 5 }),
      column('place', 'Lieu', 'المكان', 'text', ['Salle 1', 'القاعة 1'], { required: true, max: 160 }),
      proof,
    ] },
  { code: 'grades', label: ['Grades', 'الدرجات'], permission: 'activities.manage',
    unique: ['name', 'birthDate', 'discipline', 'grade'], columns: [
      name('name', 'Nom et prénom', 'الاسم واللقب', ['Amine Exemple', 'أمين مثال']),
      column('birthDate', 'Date de naissance', 'تاريخ الميلاد', 'past-date', ['14/03/2012', '14/03/2012']),
      name('discipline', 'Discipline', 'الاختصاص', ['Judo', 'الجيدو']),
      name('grade', 'Grade', 'الدرجة', ['Ceinture jaune', 'الحزام الأصفر']),
      column('awardedOn', 'Obtenu le', 'تاريخ الحصول', 'past-date', ['20/06/2025', '20/06/2025'], { required: true }),
      column('authority', 'Délivré par', 'الجهة المانحة', 'text', ['Jury fictif', 'لجنة وهمية'], { required: true, max: 160 }),
      proof,
    ] },
  { code: 'qualifications', label: ['Qualifications', 'المؤهلات'], permission: 'activities.manage',
    unique: ['name', 'birthDate', 'kind', 'label'], columns: [
      name('name', 'Nom et prénom', 'الاسم واللقب', ['Amine Exemple', 'أمين مثال']),
      column('birthDate', 'Date de naissance', 'تاريخ الميلاد', 'past-date', ['14/03/2012', '14/03/2012']),
      column('kind', 'Nature (catégorie/niveau/condition)', 'الطبيعة (صنف/مستوى/شرط)', 'text', ['niveau', 'مستوى'],
        { required: true, max: 20 }),
      column('label', 'Qualification', 'المؤهل', 'text', ['Arbitre régional', 'حكم جهوي'], { required: true, max: 120 }),
      column('validUntil', 'Valable jusqu’au', 'صالح إلى غاية', 'date', ['31/12/2027', '31/12/2027']),
      proof,
    ] },
  { code: 'receivables', label: ['Créances non réglées', 'المستحقات غير المحصلة'], permission: 'finance.record',
    unique: ['name', 'label', 'dueOn'], columns: [
      name('name', 'Nom et prénom', 'الاسم واللقب', ['Amine Exemple', 'أمين مثال']),
      column('birthDate', 'Date de naissance', 'تاريخ الميلاد', 'past-date', ['14/03/2012', '14/03/2012']),
      column('label', 'Libellé', 'البيان', 'text', ['Cotisation 2025-2026', 'اشتراك 2025-2026'], { required: true, max: 160 }),
      column('amount', 'Reste dû (DZD)', 'المبلغ المتبقي (دج)', 'amount', ['1500,00', '1500,00'], { required: true }),
      column('dueOn', 'Échéance d’origine', 'تاريخ الاستحقاق الأصلي', 'date', ['30/09/2025', '30/09/2025'], { required: true }),
      proof,
    ] },
  { code: 'opening-balances', label: ['Soldes d’ouverture', 'أرصدة الافتتاح'], permission: 'finance.record', unique: ['account'], columns: [
    column('account', 'Numéro de compte', 'رقم الحساب', 'text', ['5120', '5120'], { required: true, max: 20 }),
    column('debit', 'Débit (DZD)', 'مدين (دج)', 'amount', ['25000,00', '25000,00']),
    column('credit', 'Crédit (DZD)', 'دائن (دج)', 'amount', ['', '']),
    proof,
  ] },
  { code: 'budgets', label: ['Budgets', 'الميزانيات'], permission: 'finance.record', unique: ['account', 'section'], columns: [
    column('account', 'Numéro de compte de charge', 'رقم حساب الأعباء', 'text', ['6000', '6000'], { required: true, max: 20 }),
    { ...sectionColumn, required: false },
    column('amount', 'Montant approuvé (DZD)', 'المبلغ المعتمد (دج)', 'amount', ['100000,00', '100000,00'], { required: true }),
    proof,
  ] },
  { code: 'assets', label: ['Patrimoine et inventaire', 'الممتلكات والجرد'], permission: 'finance.record',
    unique: ['label', 'category', 'location'], columns: [
      column('label', 'Désignation', 'التسمية', 'text', ['Tatami', 'بساط'], { required: true, max: 160 }),
      column('category', 'Catégorie', 'الصنف', 'text', ['Matériel sportif', 'عتاد رياضي'], { required: true, max: 80 }),
      column('quantity', 'Quantité', 'الكمية', 'text', ['1', '1'], { required: true, max: 7 }),
      column('state', 'État (bon/usé/dégradé/non constaté)', 'الحالة (جيدة/مستعمل/متضرر/غير معاين)', 'text',
        ['bon', 'جيدة'], { max: 20 }),
      column('location', 'Emplacement', 'المكان', 'text', ['Salle 1', 'القاعة 1'], { max: 120 }),
      column('holder', 'Détenteur ou responsable', 'الحائز أو المسؤول', 'text', ['', ''], { max: 120 }),
      column('acquiredOn', 'Acquis le', 'تاريخ الاقتناء', 'past-date', ['', '']),
      column('value', 'Valeur d’acquisition (DZD)', 'قيمة الاقتناء (دج)', 'amount', ['', '']),
      proof,
    ] },
  { code: 'documents', label: ['Documents et archives', 'الوثائق والأرشيف'], permission: 'governance.manage',
    unique: ['title', 'documentDate'], columns: [
      column('kind', 'Nature (statuts/agrément/procès-verbal/courrier/convention/comptable/registre/autre)',
        'الطبيعة (قانون أساسي/اعتماد/محضر/مراسلة/اتفاقية/محاسبية/سجل/أخرى)', 'text', ['procès-verbal', 'محضر'],
        { required: true, max: 30 }),
      column('title', 'Intitulé', 'العنوان', 'text', ['PV de l’assemblée', 'محضر الجمعية'], { required: true, max: 200 }),
      column('documentDate', 'Date du document', 'تاريخ الوثيقة', 'past-date', ['', '']),
      column('location', 'Lieu de conservation', 'مكان الحفظ', 'text', ['Armoire 1', 'الخزانة 1'], { required: true, max: 160 }),
      proof,
    ] },
  { code: 'obligations', label: ['Échéances et obligations', 'الآجال والالتزامات'], permission: 'governance.manage',
    unique: ['title', 'dueOn'], columns: [
      column('title', 'Intitulé de l’échéance', 'عنوان الالتزام', 'text', ['Dépôt PV AG ordinaire', 'إيداع محضر الجمعية العامة'],
        { required: true, max: 160 }),
      column('organ', 'Organe', 'الهيئة', 'text', ['bureau', 'المكتب'], { required: true, max: 40 }),
      column('function', 'Fonction responsable', 'الوظيفة المسؤولة', 'text', ['secretary', 'الأمين العام'], { required: true, max: 40 }),
      column('dueOn', 'Date d’échéance', 'تاريخ الاستحقاق', 'date', ['30/06/2027', '30/06/2027'], { required: true }),
      column('evidence', 'Justificatif attendu', 'الإثبات المنتظر', 'text', ['Récépissé de dépôt', 'وصل الإيداع'],
        { required: true, max: 300 }),
      proof,
    ] },
  { code: 'debts', label: ['Dettes envers des tiers', 'الديون تجاه الغير'], permission: 'finance.record',
    unique: ['creditor', 'label', 'dueOn'], columns: [
      column('creditor', 'Créancier', 'الدائن', 'text', ['Fournisseur fictif', 'مورد وهمي'], { required: true, max: 160 }),
      column('label', 'Objet', 'الموضوع', 'text', ['Facture 2025', 'فاتورة 2025'], { required: true, max: 160 }),
      column('amount', 'Reste dû (DZD)', 'المبلغ المتبقي (دج)', 'amount', ['1500,00', '1500,00'], { required: true }),
      column('incurredOn', 'Née le', 'تاريخ نشوء الدين', 'past-date', ['01/09/2025', '01/09/2025']),
      column('dueOn', 'Échéance d’origine', 'تاريخ الاستحقاق الأصلي', 'date', ['30/09/2025', '30/09/2025']),
      proof,
    ] },
  // Declarations only: a family attachment opens rights, so it goes through its own request and decision.
  { code: 'families', label: ['Rattachements familiaux déclarés', 'الانتماءات العائلية المصرح بها'], permission: 'family.manage',
    unique: ['name', 'birthDate', 'family'], columns: [
      name('name', 'Nom et prénom', 'الاسم واللقب', ['Amine Exemple', 'أمين مثال']),
      column('birthDate', 'Date de naissance', 'تاريخ الميلاد', 'past-date', ['14/03/2012', '14/03/2012']),
      column('family', 'Famille', 'الأسرة', 'text', ['Famille Exemple', 'أسرة مثال'], { required: true, max: 120 }),
      proof,
    ] },
];
