// The statutory framework typed from the statutes, without any technical file. Every rule comes from what the person
// enters: nothing is proposed by default, and every text stays unqualified until a legal review (#86).
import { civilToday } from '../profile.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { action, button } from '../identity/view.ts';
import { frameworkRules } from '../governance/framework.ts';
import type { FrameworkRules } from '../governance/framework.ts';

type Values = Record<string, string>;
const blocks = [
  { key: 'ag', kind: 'assembly', functions: 0, title: ['Assemblée générale', 'الجمعية العامة'], optional: false },
  { key: 'bureau', kind: 'executive', functions: 8, title: ['Bureau exécutif', 'المكتب التنفيذي'], optional: false },
  { key: 'section', kind: 'section-bureau', functions: 3, title: ['Bureaux de section', 'مكاتب الفروع'], optional: true },
  { key: 'commission', kind: 'commission', functions: 3, title: ['Commissions', 'اللجان'], optional: true },
] as const;
type Block = typeof blocks[number];
const obligationRows = [1, 2, 3];
const rights = [
  ['governance.read', 'Consulter les organes', 'الاطلاع على الأجهزة'],
  ['governance.manage', 'Gérer les organes et les mandats', 'تسيير الأجهزة والعهدات'],
  ['meeting.manage', 'Convoquer les réunions', 'استدعاء الاجتماعات'],
  ['meeting.record', 'Tenir la séance et le procès-verbal', 'تسيير الجلسة والمحضر'],
  ['meeting.certify', 'Approuver le procès-verbal', 'المصادقة على المحضر'],
] as const;

const word = (lang: Language, value: Text) => value[lang === 'ar' ? 1 : 0];

function input(lang: Language, values: Values, name: string, label: Text, attrs = '') {
  return field(lang, name, label, `${attrs} value="${esc(values[name] ?? '')}"`);
}
function choose(lang: Language, values: Values, name: string, label: Text, options: [string, Text][], required = true) {
  return `<label>${t(lang, label)}<select name="${name}"${required ? ' required' : ''}><option value="">${t(lang, ['Choisir', 'اختر'])}</option>` +
    options.map(([id, text]) => `<option value="${id}"${values[name] === id ? ' selected' : ''}>${esc(word(lang, text))}</option>`).join('') +
    '</select></label>';
}
const check = (lang: Language, values: Values, name: string, label: Text) =>
  `<label><input type="checkbox" name="${name}" value="yes"${values[name] ? ' checked' : ''}>${t(lang, label)}</label>`;
const both = (lang: Language, values: Values, name: string, label: Text, required: boolean) =>
  input(lang, values, name + '_fr', [label[0] + ' (français)', label[1] + ' (بالفرنسية)'], `maxlength="300"${required ? ' required' : ''}`) +
  input(lang, values, name + '_ar', [label[0] + ' (arabe)', label[1] + ' (بالعربية)'], `maxlength="300" dir="rtl"${required ? ' required' : ''}`);
const number = (lang: Language, values: Values, name: string, label: Text, min: number, max: number, required: boolean) =>
  input(lang, values, name, label, `type="number" min="${min}" max="${max}"${required ? ' required' : ''}`);

function functionFields(lang: Language, values: Values, block: Block, index: number) {
  const name = `${block.key}_fn${index}`;
  const required = !block.optional && index === 1;
  const ways: [string, Text][] = [['election', ['Élection par l’assemblée générale', 'انتخاب من الجمعية العامة']]];
  ways.push(['designation', ['Désignation par le bureau exécutif', 'تعيين من المكتب التنفيذي']]);
  return `<fieldset><legend>${t(lang, [`Fonction ${index}`, `الوظيفة ${index}`])}</legend>` +
    both(lang, values, name, ['Intitulé', 'التسمية'], required) +
    number(lang, values, name + '_seats', ['Nombre de titulaires', 'عدد المناصب'], 1, 100, required) +
    number(lang, values, name + '_term', ['Durée du mandat en mois', 'مدة العهدة بالأشهر'], 1, 120, required) +
    choose(lang, values, name + '_way', ['Comment la fonction est attribuée', 'كيف تسند الوظيفة'], ways, required) +
    `<p>${t(lang, ['Ce que la fonction permet dans l’application', 'ما تتيحه الوظيفة داخل التطبيق'])}</p>` +
    rights.map(([id, fr, ar]) => check(lang, values, `${name}_${id.replace('.', '-')}`, [fr, ar])).join('') + '</fieldset>';
}

function organFields(lang: Language, values: Values, block: Block) {
  const key = block.key;
  const required = !block.optional;
  const inner = both(lang, values, key, ['Nom de l’organe', 'اسم الجهاز'], required) +
    input(lang, values, key + '_article', ['Article des statuts', 'المادة من القانون الأساسي'], `maxlength="60"${required ? ' required' : ''}`) +
    (block.functions ? `<p>${t(lang, ['La fonction 1 préside les réunions de cet organe. Laissez vides les fonctions inutilisées.',
      'الوظيفة 1 تترأس اجتماعات هذا الجهاز. اتركوا الوظائف غير المستعملة فارغة.'])}</p>` +
      [1, 2].filter((index) => index <= block.functions).map((index) => functionFields(lang, values, block, index)).join('') +
      `<details><summary>${t(lang, ['Autres fonctions', 'وظائف أخرى'])}</summary>` +
      Array.from({ length: block.functions - 2 }, (_, offset) => functionFields(lang, values, block, offset + 3)).join('') + '</details>' : '') +
    `<fieldset><legend>${t(lang, ['Réunions', 'الاجتماعات'])}</legend>` +
    number(lang, values, key + '_ordinary', ['Préavis d’une réunion ordinaire, en jours', 'أجل الاستدعاء للاجتماع العادي، بالأيام'], 0, 366, required) +
    number(lang, values, key + '_extraordinary', ['Préavis d’une réunion extraordinaire, en jours', 'أجل الاستدعاء للاجتماع الاستثنائي، بالأيام'], 0, 366, required) +
    number(lang, values, key + '_num', ['Quorum : combien', 'النصاب: كم'], 1, 100, required) +
    number(lang, values, key + '_den', ['Quorum : sur combien', 'النصاب: من أصل'], 1, 100, required) +
    number(lang, values, key + '_second', ['Deuxième convocation : délai maximal en jours', 'الاستدعاء الثاني: الأجل الأقصى بالأيام'], 0, 366, false) +
    check(lang, values, key + '_waived', ['Aucun quorum n’est exigé à la deuxième convocation', 'لا يشترط نصاب في الاستدعاء الثاني']) +
    choose(lang, values, key + '_majority', ['Majorité requise', 'الأغلبية المطلوبة'], [
      ['votes-cast', ['Des suffrages exprimés', 'من الأصوات المعبر عنها']],
      ['members-present', ['Des membres présents ou représentés', 'من الأعضاء الحاضرين أو الممثلين']],
      ['members', ['De tous les membres', 'من جميع الأعضاء']]], required) +
    check(lang, values, key + '_casting', ['La voix du président départage', 'صوت الرئيس مرجح']) +
    number(lang, values, key + '_proxies', ['Procurations par membre présent', 'عدد الوكالات لكل عضو حاضر'], 0, 20, required) +
    check(lang, values, key + '_secretelection', ['Les élections se font à bulletin secret', 'الانتخابات بالاقتراع السري']) +
    '</fieldset>';
  return block.optional
    ? `<details${values[key + '_fr'] ? ' open' : ''}><summary>${t(lang, [block.title[0] + ' (facultatif)', block.title[1] + ' (اختياري)'])}</summary>${inner}</details>`
    : `<h2>${t(lang, [block.title[0], block.title[1]])}</h2>${inner}`;
}

function obligationFields(lang: Language, values: Values, index: number) {
  const name = 'duty' + index;
  const responsible = (['bureau', 'section', 'commission'] as const).flatMap((key) => [1, 2, 3].map((position) => {
    const block = blocks.find((item) => item.key === key)!;
    return [`${key}:${position}`, [`${block.title[0]}, fonction ${position}`, `${block.title[1]}، الوظيفة ${position}`]] as [string, Text];
  }));
  return `<fieldset><legend>${t(lang, [`Obligation ${index}`, `الالتزام ${index}`])}</legend>` +
    both(lang, values, name, ['Ce qu’il faut faire', 'المطلوب القيام به'], false) +
    choose(lang, values, name + '_trigger', ['Déclenchée quand', 'تنطلق عند'], [
      ['meeting.closed', ['Une réunion est close', 'رفع جلسة']],
      ['minutes.approved', ['Un procès-verbal est approuvé', 'المصادقة على محضر']],
      ['office.changed', ['Un mandat change', 'تغيير عهدة']]], false) +
    choose(lang, values, name + '_organ', ['Organe concerné', 'الجهاز المعني'],
      blocks.map((block) => [block.key, [block.title[0], block.title[1]]]), false) +
    number(lang, values, name + '_delay', ['Délai en jours', 'الأجل بالأيام'], 0, 366, false) +
    choose(lang, values, name + '_who', ['Qui en est chargé', 'المكلف به'], responsible, false) +
    input(lang, values, name + '_evidence', ['Justificatif attendu', 'الإثبات المنتظر'], 'maxlength="300"') +
    input(lang, values, name + '_article', ['Article des statuts', 'المادة من القانون الأساسي'], 'maxlength="60"') + '</fieldset>';
}

export function frameworkFormPage(lang: Language, recette: boolean, verifiers: { id: string; label: string }[],
  values: Values = {}, error?: string) {
  const content = notice(lang, error) +
    `<p>${t(lang, ['Ayez les statuts sous les yeux et recopiez ce qu’ils disent. Rien n’est rempli à votre place. La personne désignée relit avant que cela prenne effet.',
      'ضعوا القانون الأساسي أمامكم وانقلوا ما ينص عليه. لا يملأ أي شيء مكانكم. ويراجع الشخص المعين قبل السريان.'])}</p>` +
    action(lang, '/operator/framework', `<h2>${t(lang, ['Textes de référence', 'النصوص المرجعية'])}</h2>` +
      choose(lang, values, 'nature', ['Nature de l’organisation', 'طبيعة التنظيم'], [['association', ['Association', 'جمعية']],
        ['csa-unisport', ['Club sportif amateur, une discipline', 'نادي رياضي هاو أحادي الرياضة']],
        ['csa-omnisports', ['Club sportif amateur, plusieurs disciplines', 'نادي رياضي هاو متعدد الرياضات']]]) +
      input(lang, values, 'statutes', ['Statuts : intitulé et date d’adoption', 'القانون الأساسي: العنوان وتاريخ المصادقة'], 'required maxlength="200"') +
      input(lang, values, 'law', ['Texte légal appliqué', 'النص القانوني المطبق'], 'required maxlength="200"') +
      blocks.map((block) => organFields(lang, values, block)).join('') +
      `<details><summary>${t(lang, ['Obligations après une réunion ou un changement (facultatif)', 'الالتزامات بعد اجتماع أو تغيير (اختياري)'])}</summary>` +
      obligationRows.map((index) => obligationFields(lang, values, index)).join('') + '</details>' +
      `<h2>${t(lang, ['Proposer', 'الاقتراح'])}</h2>` +
      input(lang, values, 'effectiveFrom', ['Date d’effet', 'تاريخ السريان'], `type="date" required max="${civilToday()}"`) +
      input(lang, values, 'evidence', ['Référence de la preuve (PV d’adoption)', 'مرجع الإثبات (محضر المصادقة)'], 'required maxlength="120"') +
      choose(lang, values, 'verifierPersonId', ['Personne chargée de vérifier', 'الشخص المكلف بالتحقق'],
        verifiers.map((item) => [item.id, [item.label, item.label]])) +
      field(lang, 'secret', ['Secret d’installation du serveur', 'سر تثبيت الخادم'], 'type="password" required maxlength="256" autocomplete="off"') +
      button(lang, ['Proposer à la vérification', 'عرض للتحقق'])) +
    `<p><a href="/operator?lang=${lang}">${t(lang, ['Retour aux actes de l’opérateur', 'العودة إلى أعمال المشغل'])}</a></p>`;
  return page(lang, ['Préparer le référentiel statutaire', 'إعداد المرجع التنظيمي'], content, recette, '/operator/framework');
}

const slug = (label: string) => label.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 36);

// Function codes follow the French name, as the recorded mandates of a taken-over organisation do.
function functionCodes(values: Values, key: string, count: number) {
  const used = new Set<string>();
  return Array.from({ length: count }, (_, offset) => {
    if (!values[`${key}_fn${offset + 1}_fr`]?.trim()) return undefined;
    let code = slug(values[`${key}_fn${offset + 1}_fr`]!);
    if (code.length < 2 || used.has(code)) code = `fonction-${offset + 1}`;
    used.add(code);
    return code;
  });
}

export function frameworkFromForm(values: Values): FrameworkRules | undefined {
  const text = (name: string) => ({ fr: (values[name + '_fr'] ?? '').trim(), ar: (values[name + '_ar'] ?? '').trim() });
  const figure = (name: string) => values[name]?.trim() ? Number(values[name]) : Number.NaN;
  const source = (article: string) => ({ code: 'statuts', article: (values[article] ?? '').trim() });
  const used = blocks.filter((block) => !block.optional || values[block.key + '_fr']?.trim());
  const codes = new Map(used.map((block) => [block.key as string, functionCodes(values, block.key, block.functions)]));
  const chair = (key: string) => ({ organ: key === 'ag' ? 'bureau' : key, function: codes.get(key === 'ag' ? 'bureau' : key)?.[0] ?? '' });
  const organs = used.map((block) => {
    const key = block.key;
    const scope = block.kind === 'assembly' || block.kind === 'executive' ? 'organisation' : 'organ';
    const second = values[key + '_second']?.trim();
    return {
      code: key, kind: block.kind, label: text(key), mission: text(key),
      categories: [{ code: 'membre', label: { fr: 'Membre', ar: 'عضو' }, voting: true }],
      functions: codes.get(key)!.flatMap((code, offset) => {
        if (!code) return [];
        const name = `${key}_fn${offset + 1}`;
        const election = values[name + '_way'] === 'election';
        return [{
          code, label: text(name), mission: text(name), seats: figure(name + '_seats'), termMonths: figure(name + '_term'),
          attributions: [{ mode: election ? 'election' : 'designation', organ: election ? 'ag' : 'bureau' }],
          permissions: rights.filter(([id]) => values[`${name}_${id.replace('.', '-')}`]).map(([id]) => ({ permission: id, scope })),
          source: source(key + '_article'),
        }];
      }),
      meetings: {
        ordinaryNoticeDays: figure(key + '_ordinary'), extraordinaryNoticeDays: figure(key + '_extraordinary'),
        quorum: { num: figure(key + '_num'), den: figure(key + '_den') },
        ...(second ? { secondCall: { maxDays: Number(second), quorumWaived: Boolean(values[key + '_waived']) } } : {}),
        majority: values[key + '_majority'], chair: chair(key), castingVote: Boolean(values[key + '_casting']),
        secretKinds: values[key + '_secretelection'] ? ['election'] : [], maxProxiesPerHolder: figure(key + '_proxies'),
        source: source(key + '_article'),
      },
      source: source(key + '_article'),
    };
  });
  const obligations = obligationRows.filter((index) => values[`duty${index}_fr`]?.trim()).map((index) => {
    const name = 'duty' + index;
    const [organ = '', position = ''] = (values[name + '_who'] ?? '').split(':');
    return {
      code: 'obligation-' + index, trigger: values[name + '_trigger'], organ: values[name + '_organ'],
      delayDays: figure(name + '_delay'), responsible: { organ, function: codes.get(organ)?.[Number(position) - 1] ?? '' },
      title: text(name), evidence: (values[name + '_evidence'] ?? '').trim(), source: source(name + '_article'),
    };
  });
  const parsed = frameworkRules.safeParse({
    natures: [values.nature],
    sources: [{ code: 'statuts', citation: values.statutes?.trim(), kind: 'statute', verification: 'unqualified' },
      { code: 'loi', citation: values.law?.trim(), kind: 'law', verification: 'unqualified' }],
    organs, obligations,
  });
  return parsed.success ? parsed.data : undefined;
}
