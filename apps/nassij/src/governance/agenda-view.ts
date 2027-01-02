import { dateLine } from '../identity/view.ts';
import { esc, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { AgendaItem, AgendaKind, AgendaState, governanceAgenda } from './agenda.ts';
import type { frameworkHistory } from './history.ts';
import { parameterNames } from './rules-view.ts';
import type { Parameter } from './parameters.ts';

const kinds: Record<AgendaKind, Text> = {
  'rule-due': ['Règle programmée à valider', 'قاعدة مبرمجة يجب تأكيدها'],
  'rule-scheduled': ['Règle programmée', 'قاعدة مبرمجة'],
  'proposal-undecided': ['Proposition sans décision', 'اقتراح لم يبت فيه'],
  'proposal-not-applied': ['Approuvée, en attente de l’opérateur', 'مصادق عليها، في انتظار المشغل'],
  'proposal-lapsed': ['Date dépassée : à annuler ou reproposer', 'انقضى التاريخ: يجب الإلغاء أو إعادة الاقتراح'],
  beneficial: ['Bénéficiaires effectifs', 'المستفيدون الحقيقيون'],
  obligation: ['Obligation à exécuter', 'التزام يجب تنفيذه'],
  'office-ending': ['Fin de mandat', 'نهاية العهدة'],
  'office-effect': ['Prise d’effet à vérifier', 'سريان عهدة يجب التحقق منه'],
  minutes: ['Procès-verbal en attente', 'محضر في الانتظار'],
  dependency: ['Acte d’un mandat non vérifié à examiner', 'عمل مرتبط بعهدة غير متحقق منها يجب فحصه'],
  eligibility: ['Conditions de fonction à examiner', 'شروط وظيفة يجب فحصها'],
  suspended: ['Décision suspendue : doublon à réexaminer', 'قرار معلق: تكرار يجب فحصه'],
};
const states: Record<AgendaState, Text> = {
  overdue: ['En retard', 'متأخرة'], action: ['À traiter', 'للمعالجة'],
  soon: ['Bientôt', 'قريبا'], planned: ['Prévu', 'مبرمج'],
};
const back = (lang: Language) => `<p><a href="/governance?lang=${lang}">${t(lang, ['Retour à la gouvernance', 'العودة إلى الحوكمة'])}</a></p>`;

export function agendaLine(lang: Language, item: AgendaItem) {
  const detail = item.detail === null ? ''
    : ' · ' + esc(item.detail in parameterNames ? t(lang, parameterNames[item.detail as Parameter]) : item.detail);
  return `<li><strong>${t(lang, states[item.state])}</strong> · <a href="${item.href}?lang=${lang}">${t(lang, kinds[item.kind])}</a><br>
    <bdi>${esc(item.subject)}</bdi>${detail}${item.day ? ' · ' + dateLine(item.day) : ''}</li>`;
}

type Agenda = Awaited<ReturnType<typeof governanceAgenda>>;
export function agendaPage(lang: Language, recette: boolean, data: Agenda, error?: string) {
  const list = data.items.length ? '<ul>' + data.items.map((item) => agendaLine(lang, item)).join('') + '</ul>'
    : '<p>' + t(lang, ['Rien à signaler.', 'لا يوجد ما يذكر.']) + '</p>';
  return page(lang, ['Échéances et alertes', 'الآجال والتنبيهات'], notice(lang, error) + back(lang) +
    '<p>' + t(lang, [`Rappel ${data.lead} jours avant une échéance ; alerte après ${data.patience} jours sans traitement. Aucun message n’est envoyé et rien ne s’applique tout seul.`,
      `تذكير قبل ${data.lead} يوما من الأجل؛ وتنبيه بعد ${data.patience} يوما دون معالجة. لا ترسل أي رسالة ولا يطبق شيء تلقائيا.`]) + '</p>' +
    `<p><a href="/configuration?lang=${lang}">${t(lang, ['Régler ces délais', 'ضبط هذه الآجال'])}</a></p>` + list,
  recette, '/governance/agenda');
}

type History = Awaited<ReturnType<typeof frameworkHistory>>;
export function historyPage(lang: Language, recette: boolean, data: History) {
  const versions = data.versions.map((item) => {
    const changes = item.changes.map((change) => `<li><bdi>${esc(change.organ[lang])}${change.office ? ' · ' + esc(change.office[lang]) : ''}</bdi> ·
      ${t(lang, parameterNames[change.parameter])} : <bdi dir="ltr">${esc(change.before)} → ${esc(change.after)}</bdi></li>`).join('');
    const origin = item.decision
      ? `<p>${t(lang, ['Décision citée', 'القرار المستند إليه'])} : <bdi>${esc(item.decision.decision)}</bdi><br>
        ${t(lang, ['Motif', 'المبرر'])} : <bdi>${esc(item.decision.justification)}</bdi></p>`
      : `<p>${t(lang, ['Enregistrement direct par l’opérateur.', 'تسجيل مباشر من طرف المشغل.'])}</p>`;
    return `<section class="panel"><h2>${t(lang, ['Version', 'النسخة'])} ${item.version}</h2>
      ${item.cancelled ? '<p>' + t(lang, ['Suspendue : enregistrée en avance, jamais appliquée par ce logiciel désormais.',
        'معلقة: سجلت مسبقا ولن تطبقها التطبيقة بعد الآن.']) + '</p>' : ''}
      <p>${t(lang, ['Effet', 'السريان'])} ${dateLine(item.effectiveFrom)}<br>${t(lang, ['Enregistrée', 'سجلت'])} ${dateLine(item.recordedAt.slice(0, 10))}<br>
      ${t(lang, ['Référence', 'المرجع'])} : <bdi>${esc(item.reference)}</bdi><br>
      ${t(lang, ['Profil réglementaire', 'الملف التنظيمي'])} : <bdi dir="ltr">${esc(item.profile)}</bdi> ·
      ${item.publication === null ? t(lang, ['sans publication signée', 'دون نشر موقع'])
        : t(lang, ['publication', 'النشر']) + ' ' + item.publication} ·
      ${t(lang, ['limites imposées', 'الحدود الملزمة'])} : ${item.limits}</p>
      ${origin}${changes ? '<ul>' + changes + '</ul>' : ''}${item.rewritten
        ? '<p>' + t(lang, ['D’autres dispositions du référentiel ont changé.', 'تغيرت أحكام أخرى في المرجع.']) + '</p>' : ''}</section>`;
  }).join('');
  return page(lang, ['Historique des versions', 'سجل النسخ'], back(lang) + (versions ||
    '<p>' + t(lang, ['Aucun référentiel statutaire enregistré.', 'لم يسجل أي مرجع قانوني أساسي.']) + '</p>'), recette, '/governance/history');
}
