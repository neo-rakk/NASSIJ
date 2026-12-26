import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { ninPurposeLabels } from '../identity/processing.ts';
import { action, button, dateLine, hidden, ref } from '../identity/view.ts';
import { levels } from './settings.ts';
import type { configurationRegister, Level, SettingCode } from './settings.ts';

type Data = Awaited<ReturnType<typeof configurationRegister>>;
const titles: Record<Level, Text> = {
  legal: ['1. Loi impérative', '1. القانون الآمر'],
  regulatory: ['2. Réglementation publiée', '2. التنظيم المنشور'],
  statutory: ['3. Libertés statutaires', '3. الحريات التي يتيحها القانون الأساسي'],
  assembly: ['4. Décisions de l’assemblée générale', '4. قرارات الجمعية العامة'],
  administrative: ['5. Administration ordinaire', '5. التسيير العادي'],
  technical: ['6. Technique', '6. الجانب التقني'],
};
const authority: Record<Level, Text> = {
  legal: ['Non modifiable localement.', 'غير قابلة للتعديل محليا.'],
  regulatory: ['Publication signée de l’éditeur uniquement ; non modifiable localement.',
    'بنشر موقع من الناشر فقط؛ غير قابلة للتعديل محليا.'],
  statutory: ['Proposition sur résolution adoptée, approbation par une autre personne, puis application ou validation à la date d’effet.',
    'اقتراح مبني على لائحة مصادق عليها، ثم موافقة شخص آخر، ثم التطبيق أو التأكيد عند تاريخ السريان.'],
  assembly: ['Vote de l’assemblée générale, avec procès-verbal approuvé. Cette version ne lit aucune autre valeur votée.',
    'تصويت الجمعية العامة بمحضر معتمد. لا تقرأ هذه النسخة أي قيمة أخرى مصوت عليها.'],
  administrative: ['Responsable habilité du domaine (inscriptions ou gouvernance), avec référence ; historique conservé.',
    'المسؤول المخول بالمجال (التسجيلات أو الحوكمة)، مع ذكر المرجع؛ ويحتفظ بالسجل.'],
  technical: ['Fixé par l’application ou par l’opérateur de l’hébergement.', 'تحدده التطبيقة أو مشغل الاستضافة.'],
};
const names: Record<string, Text> = {
  'civil-majority': ['Majorité civile (ans) · code civil, art. 40, à confirmer par une relecture juridique',
    'سن الرشد المدني (سنوات) · القانون المدني، المادة 40، يجب تأكيدها بمراجعة قانونية'],
  'household-document-quota': ['Pièces jointes par foyer (Mo)', 'الوثائق المرفقة لكل أسرة (ميغابايت)'],
  'installation-document-quota': ['Pièces jointes pour toute l’installation (Mo)', 'الوثائق المرفقة للتنصيب كله (ميغابايت)'],
  'reminder-lead-days': ['Rappel avant une échéance (jours)', 'التذكير قبل الأجل (أيام)'],
  'untreated-decision-days': ['Alerte sur dossier non traité (jours)', 'التنبيه على ملف لم يعالج (أيام)'],
  'membership-fee-required': ['Cotisation d’adhésion toujours exigée (1 : oui ; 0 : selon les campagnes)',
    'اشتراك الانخراط مطلوب دائما (1: نعم؛ 0: حسب الحملات)'],
  'maximum-file-size': ['Taille d’un fichier (Mo)', 'حجم الملف (ميغابايت)'],
  'maximum-files': ['Fichiers par envoi', 'عدد الملفات في الإرسال'],
  'applications-per-household': ['Dossiers par foyer', 'الملفات لكل أسرة'],
  'applications-per-offer': ['Dossiers par campagne', 'الملفات لكل حملة'],
};
const value = (number: number) => `<bdi dir="ltr">${number}</bdi>`;
const item = (lang: Language, code: string, number: number) => `<li>${t(lang, names[code]!)} : ${value(number)}</li>`;

function editor(lang: Language, data: Data, code: SettingCode) {
  const setting = data.settings.find((entry) => entry.code === code)!;
  const form = data.manage.includes(code) ? action(lang, '/configuration/command',
    hidden('action', 'setting.change') + hidden('parameter', code) + hidden('expectedVersion', String(setting.version)) +
    field(lang, 'value', ['Nouvelle valeur', 'القيمة الجديدة'],
      `type="number" required min="${setting.min}" max="${setting.max}" dir="ltr" id="value-${code}"`)
      .replace('for="value"', `for="value-${code}"`) +
    ref(lang).replace('name="reference"', `name="reference" id="reference-${code}"`) +
    button(lang, ['Enregistrer', 'حفظ'])) : '';
  return `<li>${t(lang, names[code]!)} : ${value(setting.value)} (${value(setting.min)} – ${value(setting.max)})${form}</li>`;
}

// The purposes are kept and enforced by the identity module; here they are only shown, with their history.
function identifier(lang: Language, data: Data) {
  const basis = (value: 'consent' | 'legal') => value === 'consent' ? t(lang, ['consentement', 'الموافقة'])
    : t(lang, ['obligation légale déclarée', 'التزام قانوني مصرح به']);
  const { current, history } = data.identifier;
  const active = current
    ? `<p>${t(lang, ['Version', 'النسخة'])} ${current.version} · ${basis(current.basis)} ·
      <strong>${t(lang, ['à qualifier', 'يجب التأهيل'])}</strong></p>
      <ul>${current.purposes.map((code) => `<li>${t(lang, ninPurposeLabels[code])}</li>`).join('')}</ul>`
    : '<p>' + t(lang, ['Aucune finalité active : aucun numéro national n’est collecté.',
      'لا توجد غاية مفعلة: لا يجمع أي رقم تعريف وطني.']) + '</p>';
  const past = history.map((entry) => `<li>${t(lang, ['Version', 'النسخة'])} ${entry.version} · ${basis(entry.basis)} ·
    ${entry.purposes.map((code) => t(lang, ninPurposeLabels[code])).join(', ')}<br>${dateLine(entry.recordedAt.slice(0, 10))}${entry.retiredAt
      ? ' → ' + dateLine(entry.retiredAt.slice(0, 10)) : ''}</li>`).join('');
  return `<h3>${t(lang, ['Numéro national d’identification', 'رقم التعريف الوطني'])}</h3>
    <p>${t(lang, ['Traitement de données personnelles : ni la finalité ni la base ne sont validées par ce logiciel.',
      'معالجة معطيات شخصية: لا تصادق التطبيقة على الغاية ولا على الأساس.'])}</p>${active}` +
    (past ? '<ul>' + past + '</ul>' : '') + (data.identifierRight
    ? `<p><a href="/identity/identifiers?lang=${lang}">${t(lang, ['Modifier les finalités', 'تعديل الغايات'])}</a></p>` : '');
}

export function configurationPage(lang: Language, recette: boolean, data: Data, error?: string) {
  const rules = `<p><a href="/governance/rules?lang=${lang}">${t(lang, ['Voir et proposer les règles statutaires', 'عرض القواعد النظامية واقتراح تعديلها'])}</a></p>`;
  const limits = data.constraints.length ? '<ul>' + data.constraints.map((bound) =>
    `<li><bdi dir="ltr">${esc(bound.organ)} · ${esc(bound.parameter)} · ${esc(bound.source)} ${esc(bound.article)}</bdi></li>`)
    .join('') + '</ul>' : '<p>' + t(lang, ['Aucune limite publiée connue. Cela ne vaut pas autorisation.',
      'لا يوجد حد منشور معروف. وهذا لا يعني الإذن.']) + '</p>';
  const content: Record<Level, string> = {
    legal: '<ul>' + Object.entries(data.fixed.legal).map(([code, number]) => item(lang, code, number)).join('') + '</ul>' +
      identifier(lang, data),
    regulatory: limits,
    statutory: rules,
    assembly: '',
    administrative: '<ul>' + data.settings.map((setting) => editor(lang, data, setting.code)).join('') + '</ul>',
    technical: '<ul>' + Object.entries(data.fixed.technical).map(([code, number]) => item(lang, code, number)).join('') + '</ul>',
  };
  const sections = levels.map((level) =>
    `<section class="panel"><h2>${t(lang, titles[level])}</h2><p>${t(lang, authority[level])}</p>${content[level]}</section>`).join('');
  const history = data.history.map((entry) => `<li>${t(lang, names[entry.parameter]!)} : ${value(entry.previous_value)} → ${value(entry.value)}
    · ${dateLine(entry.recorded_at)} · <bdi>${esc(entry.reference)}</bdi></li>`).join('');
  return page(lang, ['Configuration', 'الإعدادات'], notice(lang, error) +
    '<p>' + t(lang, ['Les niveaux sont classés du plus fort au plus faible : un niveau inférieur ne lève jamais une contrainte supérieure.',
      'رتبت المستويات من الأقوى إلى الأضعف: لا يرفع مستوى أدنى قيدا مفروضا بمستوى أعلى.']) + '</p>' + sections +
    '<h2>' + t(lang, ['Historique', 'السجل']) + '</h2><ul>' + history + '</ul>', recette, '/configuration');
}
