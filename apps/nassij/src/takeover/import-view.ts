import { card, emptyState, stats, table } from '../../../../packages/ui/src/kit.ts';
import { dinars } from '../finance/money.ts';
import { esc, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { Issue, IssueCode } from './import-check.ts';
import type { Domain } from './import-domains.ts';
import type { Preview } from './import-preview.ts';
import { maxRows } from './import-sheet.ts';

export const messages: Record<IssueCode, Text> = {
  MISSING: ['Valeur obligatoire absente.', 'قيمة إلزامية ناقصة.'],
  TOO_LONG: ['Texte trop long.', 'النص طويل جدا.'],
  BAD_DATE: ['Date illisible : écrivez jour/mois/année.', 'تاريخ غير مقروء: اكتبوا يوم/شهر/سنة.'],
  FUTURE_DATE: ['Cette date ne peut pas être à venir.', 'لا يمكن أن يكون هذا التاريخ في المستقبل.'],
  BAD_AMOUNT: ['Montant illisible ou nul : écrivez par exemple 1500,00.', 'مبلغ غير مقروء أو منعدم: اكتبوا مثلا 1500,00.'],
  DUPLICATE_IN_FILE: ['Ligne en double dans le fichier.', 'سطر مكرر في الملف.'],
  ALREADY_PRESENT: ['Déjà enregistré dans NASSIJ.', 'مسجل من قبل في نسيج.'],
  SIMILAR_PERSON: ['Une fiche ressemble à cette personne : à départager avant la reprise.',
    'توجد بطاقة تشبه هذا الشخص: يجب الفصل بينهما قبل الاسترجاع.'],
  UNKNOWN_PERSON: ['Aucune fiche à ce nom : reprenez d’abord les adhérents.', 'لا توجد بطاقة بهذا الاسم: استرجعوا المنخرطين أولا.'],
  AMBIGUOUS_PERSON: ['Plusieurs fiches à ce nom : ajoutez la date de naissance ou départagez-les.',
    'توجد عدة بطاقات بهذا الاسم: أضيفوا تاريخ الميلاد أو افصلوا بينها.'],
  UNKNOWN_ACCOUNT: ['Compte absent du plan de comptes.', 'الحساب غير موجود في مخطط الحسابات.'],
  ACCOUNT_KIND: ['La nature de ce compte ne convient pas à cette reprise.', 'طبيعة هذا الحساب لا تناسب هذا الاسترجاع.'],
  ONE_SIDE: ['Indiquez un débit ou un crédit, et un seul.', 'أدخلوا مدينا أو دائنا، واحدا فقط.'],
  REPRESENTATIVE_REQUIRED: ['Personne mineure sans représentant légal indiqué.', 'قاصر دون ذكر الممثل الشرعي.'],
  GROUP_SEASON: ['Un groupe et sa saison vont ensemble.', 'يذكر الفوج مع موسمه.'],
  UNKNOWN_SECTION: ['Section inconnue : reprenez d’abord les sections.', 'فرع غير معروف: استرجعوا الفروع أولا.'],
};
const severity = (lang: Language, issue: Issue) =>
  t(lang, issue.severity === 'error' ? ['À corriger', 'للتصحيح'] : ['À vérifier', 'للتحقق']);

function uploadForm(lang: Language, domain: Domain) {
  return `<form method="post" enctype="multipart/form-data" action="/takeover/import/${domain.code}?lang=${lang}">
<label>${t(lang, ['Fichier CSV ou Excel (.xlsx)', 'ملف CSV أو Excel (.xlsx)'])}<input type="file" name="file" required accept=".csv,.xlsx"></label>
<button>${t(lang, ['Vérifier le fichier', 'فحص الملف'])}</button>
<button class="nj-btn is-secondary" name="output" value="csv">${t(lang, ['Télécharger le rapport', 'تنزيل التقرير'])}</button></form>`;
}

const notes = (lang: Language) => `<p class="notice">${t(lang, ['La vérification n’enregistre rien. Elle compare le fichier avec ce que NASSIJ connaît déjà. Une valeur absente reste inconnue : n’en inventez pas.',
  'الفحص لا يسجل أي شيء. يقارن الملف بما هو مسجل في نسيج. القيمة الغائبة تبقى مجهولة: لا تختلقوها.'])}</p>`;

export function importPage(lang: Language, recette: boolean, domains: Domain[], code?: string) {
  const list = domains.map((domain) => card(domain.label[lang === 'ar' ? 1 : 0],
    `<p><a href="/takeover/import/${domain.code}/template.csv?lang=${lang}">${t(lang, ['Télécharger le modèle', 'تنزيل النموذج'])}</a></p>` +
    uploadForm(lang, domain))).join('');
  return page(lang, ['Importer l’existant', 'استيراد الموجود'], notice(lang, code) + notes(lang) +
    `<p>${t(lang, [`Au plus ${maxRows} lignes et 2 Mo par fichier. Dans un classeur, seule la première feuille est lue.`,
      `${maxRows} سطر و2 ميغابايت على الأكثر لكل ملف. في المصنف تقرأ الورقة الأولى فقط.`])}</p>` +
    (list || emptyState(t(lang, ['Aucune reprise ne relève de vos fonctions.', 'لا يدخل أي استرجاع ضمن مهامكم.']))),
  recette, '/takeover/import');
}

export function reportPage(lang: Language, recette: boolean, report: Preview) {
  const of = (text: Text) => text[lang === 'ar' ? 1 : 0];
  const summary = stats([
    { label: of(['Lignes lues', 'الأسطر المقروءة']), value: report.rows.length },
    { label: of(['Lignes sans erreur', 'الأسطر دون خطأ']), value: report.ready, tone: 'ok' },
    { label: of(['Lignes à corriger', 'الأسطر للتصحيح']), value: report.refused, tone: report.refused ? 'danger' : 'neutral' },
  ]);
  const missing = report.missing.length ? `<p class="error" role="alert">${t(lang, ['Colonnes obligatoires absentes : ', 'أعمدة إلزامية ناقصة: '])}${report.missing.map((column) => esc(of(column.label))).join('، ')}</p>` : '';
  const ignored = report.ignored.length ? `<p class="notice">${t(lang, ['Colonnes non reconnues, ignorées : ', 'أعمدة غير معروفة، تم تجاهلها: '])}<bdi>${esc(report.ignored.join(', '))}</bdi></p>` : '';
  const amount = (value: number) => `<bdi dir="ltr">${esc(dinars(value))}</bdi>`;
  const balance = report.totals ? `<p class="${report.totals.debit === report.totals.credit ? 'notice' : 'error'}">${t(lang, ['Total des débits', 'مجموع المدين'])} : ${amount(report.totals.debit)} · ${t(lang, ['Total des crédits', 'مجموع الدائن'])} : ${amount(report.totals.credit)}</p>` : '';
  const shown = report.issues.slice(0, 500);
  const issues = shown.length ? table(of(['Points relevés', 'الملاحظات']),
    [of(['Ligne', 'السطر']), of(['Colonne', 'العمود']), of(['Gravité', 'الدرجة']), of(['Motif', 'السبب'])],
    shown.map((issue) => [String(issue.line), issue.column ? esc(of(issue.column.label)) : '—', severity(lang, issue),
      t(lang, messages[issue.code])])) : '';
  const rest = report.issues.length > shown.length ? `<p>${t(lang, ['La liste complète est dans le rapport téléchargeable.', 'القائمة الكاملة في التقرير القابل للتنزيل.'])}</p>` : '';
  return page(lang, ['Vérification du fichier', 'فحص الملف'], `<p><bdi>${esc(of(report.domain.label))}</bdi></p>` +
    notes(lang) + missing + ignored + summary + balance + issues + rest +
    card(of(['Vérifier à nouveau', 'إعادة الفحص']), uploadForm(lang, report.domain)) +
    `<p><a href="/takeover/import?lang=${lang}">${t(lang, ['Retour aux imports', 'العودة إلى الاستيراد'])}</a></p>`,
  recette, '/takeover/import');
}
