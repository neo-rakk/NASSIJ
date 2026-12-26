// Consultation of the rules in force and proposals to change the statutory ones.
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { action, button, dateLine, hidden, ref, select } from '../identity/view.ts';
import { boundsOf, officeParameters, parameters, readParameter } from './parameters.ts';
import type { Parameter } from './parameters.ts';
import type { ruleRegister } from './workspace.ts';

type Data = Awaited<ReturnType<typeof ruleRegister>>;
export const parameterNames: Record<Parameter, Text> = {
  'notice-ordinary-days': ['Préavis de réunion ordinaire (jours)', 'أجل استدعاء الاجتماع العادي (بالأيام)'],
  'notice-extraordinary-days': ['Préavis de réunion extraordinaire (jours)', 'أجل استدعاء الاجتماع الاستثنائي (بالأيام)'],
  quorum: ['Quorum (fraction)', 'النصاب (كسر)'],
  proxies: ['Procurations par mandataire', 'عدد الوكالات لكل وكيل'],
  'second-call-days': ['Délai maximal de seconde convocation (jours)', 'أقصى أجل للاستدعاء الثاني (بالأيام)'],
  'term-months': ['Durée du mandat (mois)', 'مدة العهدة (بالأشهر)'],
  seats: ['Nombre de sièges', 'عدد المقاعد'],
};
const states: Record<string, Text> = {
  submitted: ['À approuver par une autre personne', 'في انتظار مصادقة شخص آخر'],
  approved: ['Approuvée : application par l’opérateur', 'تمت المصادقة: التطبيق من طرف المشغل'],
  rejected: ['Refusée', 'مرفوضة'], applied: ['Appliquée', 'مطبقة'],
  scheduled: ['Programmée : en attente, rien ne s’applique tout seul', 'مبرمجة: في الانتظار، لا يطبق شيء تلقائيا'],
  superseded: ['Remplacée par une décision plus récente', 'حل محلها قرار أحدث'],
  cancelled: ['Annulée', 'ملغاة'],
};

function limits(lang: Language, data: Data, kind: string, functionCode: string | null, parameter: Parameter) {
  const bounds = boundsOf(data.constraints, kind, functionCode, parameter);
  if (!bounds.length) return t(lang, ['Aucune limite publiée connue : valeur statutaire.', 'لا يوجد حد منشور معروف: قيمة نظامية.']);
  return bounds.map((bound) => {
    const show = (value: unknown) => typeof value === 'object' && value !== null && 'num' in value && 'den' in value
      ? `${String(value.num)}/${String(value.den)}` : String(value);
    const range = ['min' in bound ? '≥ ' + show(bound.min) : '', 'max' in bound ? '≤ ' + show(bound.max) : ''].filter(Boolean).join(' ');
    return t(lang, ['Limite imposée', 'حد ملزم']) + ` <bdi dir="ltr">${esc(range)} · ${esc(bound.source)} ${esc(bound.article)}</bdi>`;
  }).join('<br>');
}

export function rulesPage(lang: Language, recette: boolean, data: Data, error?: string) {
  const route = '/governance/rules';
  const title: Text = ['Règles et paramètres', 'القواعد والمعلمات'];
  const back = `<p><a href="/governance?lang=${lang}">${t(lang, ['Retour à la gouvernance', 'العودة إلى الحوكمة'])}</a> ·
    <a href="/configuration?lang=${lang}">${t(lang, ['Configuration', 'الإعدادات'])}</a></p>`;
  const framework = data.framework;
  if (!framework) {
    return page(lang, title, notice(lang, 'GOVERNANCE_FRAMEWORK_REQUIRED') + back, recette, route);
  }
  const sources = new Map(framework.rules.sources.map((item) => [item.code, item]));
  const choices: { id: string; label: string }[] = [];
  const sections = framework.rules.organs.map((organ) => {
    const lines: string[] = [];
    const add = (functionCode: string | null, sourceCode: string, article: string, owner: string) => {
      for (const parameter of parameters) {
        if (officeParameters.includes(parameter) !== (functionCode !== null)) continue;
        const value = readParameter(framework.rules, organ.code, functionCode, parameter);
        if (value === undefined) continue;
        const source = sources.get(sourceCode)!;
        const status = source.verification === 'verified' ? t(lang, ['source vérifiée', 'مرجع مؤهل'])
          : t(lang, ['à qualifier', 'يجب التأهيل']);
        const label = (owner ? owner + ' · ' : '') + t(lang, parameterNames[parameter]);
        choices.push({ id: [organ.code, functionCode ?? '', parameter].join('.'), label: organ.label[lang] + ' · ' + label });
        lines.push(`<li><strong>${esc(label)}</strong> : <bdi dir="ltr">${esc(value)}</bdi><br>
          <bdi>${esc(source.citation)} · ${esc(article)}</bdi> · ${status}<br>${limits(lang, data, organ.kind, functionCode, parameter)}</li>`);
      }
    };
    add(null, organ.meetings.source.code, organ.meetings.source.article, '');
    for (const office of organ.functions) add(office.code, office.source.code, office.source.article, office.label[lang]);
    return `<section class="panel"><h2>${esc(organ.label[lang])}</h2><ul>${lines.join('')}</ul></section>`;
  }).join('');
  const proposals = data.proposals.map((item) => {
    const own = item.proposed_account === data.account;
    const form = (name: string, label: Text, extra: Record<string, string> = {}, key = name) => action(lang, '/governance/command',
      hidden('action', name) + hidden('returnTo', route) + hidden('proposalId', item.id) +
      Object.entries(extra).map(([field, value]) => hidden(field, value)).join('') +
      ref(lang).replace('name="reference"', `name="reference" id="${key}-${item.id}"`) + button(lang, label));
    const due = item.state === 'scheduled' && item.effective_from <= data.today;
    const decide = !data.manage ? '' : (item.state === 'submitted' && !own
      ? form('rule.decide', ['Approuver', 'مصادقة'], { outcome: 'approved' }, 'approved') +
        form('rule.decide', ['Refuser', 'رفض'], { outcome: 'rejected' }, 'rejected') : '') +
      (due && !own ? '<p>' + t(lang, ['La date est atteinte. La décision, les limites et les habilitations seront revérifiées.',
        'حل التاريخ. سيعاد فحص القرار والحدود والصلاحيات.']) + '</p>' +
        form('rule.take-effect', ['Valider l’entrée en vigueur', 'تأكيد دخول القاعدة حيز التنفيذ']) : '') +
      (['submitted', 'approved', 'scheduled'].includes(item.state) ? form('rule.cancel', ['Annuler', 'إلغاء']) : '');
    const organ = framework.rules.organs.find((entry) => entry.code === item.organ_code);
    return `<li><strong>${esc(organ?.label[lang] ?? item.organ_code)}${item.function_code ? ' · ' + esc(item.function_code) : ''} ·
      ${t(lang, parameterNames[item.parameter])}</strong> : <bdi dir="ltr">${esc(item.previous_value)} → ${esc(item.value)}</bdi><br>
      ${t(lang, states[item.state]!)} · ${t(lang, ['effet', 'تاريخ السريان'])} ${dateLine(item.effective_from)}<br>
      ${t(lang, ['Motif', 'المبرر'])} : ${esc(item.justification)}<br>${t(lang, ['Décision citée', 'القرار المستند إليه'])} : ${esc(item.decision)}<br>
      <code dir="ltr">${esc(item.id)}</code>${decide}</li>`;
  }).join('');
  const propose = data.manage && data.decisions.length ? action(lang, '/governance/command',
    hidden('action', 'rule.propose') + hidden('returnTo', route) +
    select(lang, 'target', ['Paramètre', 'المعلمة'], choices) +
    field(lang, 'value', ['Nouvelle valeur (nombre, ou fraction pour le quorum)', 'القيمة الجديدة (عدد، أو كسر للنصاب)'],
      'required maxlength="7" dir="ltr"') +
    select(lang, 'resolutionId', ['Résolution adoptée par l’assemblée', 'لائحة صادقت عليها الجمعية العامة'],
      data.decisions.map((item) => ({ id: item.id, label: item.text.slice(0, 120) }))) +
    field(lang, 'effectiveFrom', ['Date d’effet', 'تاريخ السريان'], 'type="date" required') +
    `<label>${t(lang, ['Motif', 'المبرر'])}<textarea name="justification" rows="3" maxlength="1000" required></textarea></label>` +
    ref(lang) + button(lang, ['Proposer la modification', 'اقتراح التعديل']))
    : data.manage ? '<p>' + t(lang, ['Une modification exige une résolution adoptée par l’assemblée, avec procès-verbal approuvé.',
      'يتطلب التعديل لائحة صادقت عليها الجمعية العامة بمحضر معتمد.']) + '</p>' : '';
  const history = data.versions.map((item) => `<li>${t(lang, ['Version', 'النسخة'])} ${item.version} · ${dateLine(item.effective_from)}
    · <bdi>${esc(item.reference)}</bdi>${item.effect_state === 'cancelled'
      ? ' · ' + t(lang, ['suspendue : enregistrée en avance, à reprendre à sa date', 'معلقة: سجلت مسبقا، يجب إعادتها في تاريخها']) : ''}</li>`).join('');
  return page(lang, title, notice(lang, error) + back +
    '<p>' + t(lang, ['Les limites publiées priment sur les statuts. « À qualifier » signifie qu’aucune conformité n’est affirmée.',
      'تسمو الحدود المنشورة على القانون الأساسي. «يجب التأهيل» تعني أنه لا يتم إثبات أي مطابقة.']) + '</p>' + sections +
    '<h2>' + t(lang, ['Modifications proposées', 'التعديلات المقترحة']) + '</h2><ul>' + proposals + '</ul>' + propose +
    '<h2>' + t(lang, ['Historique des versions', 'سجل النسخ']) + '</h2><ul>' + history + '</ul>' +
    `<p><a href="/governance/history?lang=${lang}">${t(lang, ['Comparer les versions', 'مقارنة النسخ'])}</a></p>`, recette, route);
}
