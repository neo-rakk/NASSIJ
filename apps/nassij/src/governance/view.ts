import { sections, steps } from '../../../../packages/ui/src/kit.ts';
import { action, button, dateLine, hidden, ref, select } from '../identity/view.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { meetingDetail, officerWorkspace, organDetail, organDirectory } from './workspace.ts';

type Workspace = Awaited<ReturnType<typeof officerWorkspace>>;
type Directory = Awaited<ReturnType<typeof organDirectory>>;
type Organ = Awaited<ReturnType<typeof organDetail>>;
type Meeting = Awaited<ReturnType<typeof meetingDetail>>;

const words: Record<string, Text> = {
  draft: ['En préparation', 'قيد التحضير'], convened: ['Convoquée', 'تم الاستدعاء'], open: ['En séance', 'منعقدة'],
  closed: ['Close', 'مغلقة'], cancelled: ['Annulée', 'ملغاة'], ordinary: ['Ordinaire', 'عادية'],
  extraordinary: ['Extraordinaire', 'استثنائية'], adopted: ['Adoptée', 'تمت المصادقة'], rejected: ['Rejetée', 'مرفوضة'],
  inconclusive: ['Non concluante', 'غير حاسمة'], approved: ['Approuvé', 'مصادق عليه'], secret: ['Scrutin secret', 'اقتراع سري'],
  present: ['Présent', 'حاضر'], proxy: ['Représenté', 'ممثل بوكالة'], absent: ['Absent', 'غائب'],
  information: ['Information', 'للإعلام'], decision: ['Décision', 'للقرار'], accounts: ['Rapports et comptes', 'التقارير والحسابات'],
  election: ['Élection', 'انتخاب'], existing: ['Mandat antérieur', 'عهدة سابقة'], designation: ['Désignation', 'تعيين'],
  interim: ['Intérim', 'بالنيابة'], replacement: ['Remplacement', 'استخلاف'],
};
const word = (lang: Language, key: string) => words[key] ? t(lang, words[key]) : esc(key);
const local = (lang: Language, value: { fr: string; ar: string } | undefined, fallback = '') => esc(value?.[lang] ?? fallback);
const moment = (value: string) => dateLine(new Intl.DateTimeFormat('fr-DZ', {
  timeZone: 'Africa/Algiers', dateStyle: 'short', timeStyle: 'short',
}).format(new Date(value.replace(' ', 'T') + 'Z')));
const link = (lang: Language, href: string, label: string) => `<a href="${href}?lang=${lang}">${label}</a>`;
const channels = (lang: Language) => [['hand', 'Remise en main propre', 'تسليم باليد'], ['post', 'Courrier', 'بريد'],
  ['email', 'Courriel', 'بريد إلكتروني'], ['posting', 'Affichage', 'تعليق'], ['other', 'Autre', 'أخرى']]
  .map(([key, fr, ar]) => ({ id: key!, label: lang === 'ar' ? ar! : fr! }));
const heading = (lang: Language, text: Text) => '<h2>' + t(lang, text) + '</h2>';
const list = (items: string[], empty: string) => items.length ? '<ul>' + items.map((item) => '<li>' + item + '</li>').join('') + '</ul>' : '<p>' + empty + '</p>';
const none = (lang: Language) => t(lang, ['Rien à signaler.', 'لا يوجد ما يذكر.']);

function command(lang: Language, name: string, returnTo: string, content: string, label: Text) {
  return action(lang, '/governance/command', hidden('action', name) + hidden('returnTo', returnTo) + content + button(lang, label));
}
const area = (lang: Language, name: string, label: Text, value = '') =>
  `<div class="field"><label for="${name}">${t(lang, label)}</label><textarea id="${name}" name="${name}" rows="5" required>${esc(value)}</textarea></div>`;
const choice = (lang: Language, name: string, label: Text, keys: string[], blank?: Text) =>
  select(lang, name, label, keys.map((key) => ({ id: key, label: words[key] ? t(lang, words[key]) : key })), blank);
const number = (lang: Language, name: string, label: Text, value = '0') =>
  field(lang, name, label, `type="number" min="0" value="${value}"`);

export function workspacePage(lang: Language, recette: boolean, data: Workspace, alerts: number, error?: string) {
  const back = '/governance';
  const offices = data.offices.map((office) => `<strong>${local(lang, office.label, office.code)}</strong> · ${link(lang,
    '/governance/organs/' + office.organId, esc(office.organ))}<br>${local(lang, office.mission)}<br>
    ${t(lang, ['Fin de mandat', 'نهاية العهدة'])} ${moment(office.endsAt)}` + (office.suspended
    ? '<br>' + t(lang, ['Accès suspendu ; le mandat n’est pas juridiquement terminé.', 'الوصول معلق؛ العهدة لم تنته قانوناً.']) : '') +
    (office.pending ? '<br>' + t(lang, ['Prise d’effet à vérifier avant tout accès.', 'يجب التحقق من سريان العهدة قبل أي وصول.']) : ''));
  const obligations = data.obligations.map((item) => {
    const status = item.state === 'done' ? t(lang, ['Réalisée', 'منجزة'])
      : item.overdue ? t(lang, ['En retard', 'متأخرة']) : t(lang, ['À faire', 'للإنجاز']);
    const source = [item.source.citation, item.source.article].filter(Boolean).join(' · ');
    const unqualified = item.source.verification === 'unqualified' ? ' · ' + t(lang, ['Référence non qualifiée', 'مرجع غير مؤهل']) : '';
    return `<strong>${local(lang, item.title)}</strong> · ${status}<br>${t(lang, ['Échéance', 'الأجل'])} ${moment(item.dueAt)}<br>
      ${t(lang, ['Responsable', 'المسؤول'])} : ${esc(item.holder ?? (lang === 'ar' ? 'شاغر' : 'Poste vacant'))} · ${item.organLabel
        ? esc(item.organLabel) : t(lang, ['Organe à préciser', 'الجهاز يحتاج إلى تحديد'])}<br>
      ${t(lang, ['Preuve attendue', 'الإثبات المنتظر'])} : ${esc(item.evidenceExpected)}
      ${source ? '<br><bdi>' + esc(source) + '</bdi>' + unqualified : ''}` +
      (item.state === 'pending' ? command(lang, 'obligation.complete', back, hidden('obligationId', item.id) +
        field(lang, 'evidence', ['Référence de la preuve', 'مرجع الإثبات'], 'required maxlength="120"'),
        ['Déclarer réalisée', 'التصريح بالإنجاز']) +
        `<form action="/governance/obligations/${esc(item.id)}/remind?lang=${lang}" method="post"><button>${t(lang, ['Envoyer un rappel interne', 'إرسال تذكير داخلي'])}</button></form>`
        : '<br>' + esc(item.evidence ?? ''));
  });
  const meetings = data.upcoming.map((item) =>
    link(lang, '/governance/meetings/' + item.id, esc(item.organ_label)) + ' · ' + moment(item.scheduled_at) + ' · ' + word(lang, item.state));
  const documents = data.documents.map((item) => link(lang, '/governance/meetings/' + item.meetingId,
    item.task === 'approve' ? t(lang, ['Procès-verbal à approuver', 'محضر للمصادقة']) : t(lang, ['Procès-verbal à rédiger', 'محضر للتحرير'])) +
    ' · ' + esc(item.organ) + ' · ' + moment(item.scheduledAt));
  const handover = data.toPrepare.map((item) => `${local(lang, item.label, item.code)} · ${esc(item.organ)} · ` +
    link(lang, '/governance/handover/' + item.id, t(lang, ['Dossier de passation', 'ملف تسليم المهام'])) +
    command(lang, 'handover.prepare', back, hidden('officeId', item.id) +
      area(lang, 'items', ['Dossiers, documents et affaires en cours', 'الملفات والوثائق والقضايا الجارية']) + ref(lang),
      ['Préparer la passation', 'تحضير تسليم المهام']))
    .concat(data.toReceive.map((item) => esc(item.from) + ' : ' + esc(item.items) + ' · ' +
      link(lang, '/governance/handover/' + item.officeId, t(lang, ['Dossier de passation', 'ملف تسليم المهام'])) +
      command(lang, 'handover.receive', back,
        hidden('officeId', item.officeId) + hidden('incomingOfficeId', item.incomingId), ['Accuser réception', 'تأكيد الاستلام'])));
  const awaiting = data.awaiting.map((item) => `${esc(item.person)} · ${local(lang, item.label)} · ${esc(item.organ)}<br>` +
    command(lang, 'office.take-effect', '/governance', hidden('officeId', item.id) + ref(lang),
      ['Vérifier et rendre effectif', 'التحقق وتفعيل العهدة']));
  const reviews = data.reviews.map((item) => `${esc(item.person)} · ${local(lang, item.label)} · ${esc(item.organ)}<br>` +
    (item.suspended ? t(lang, ['Accès suspendu ; le mandat n’est pas juridiquement terminé.', 'الوصول معلق؛ العهدة لم تنته قانوناً.'])
      : t(lang, ['Condition non satisfaite : à examiner.', 'شرط غير مستوفى: يجب فحصه.']) +
        command(lang, 'office.review', back, hidden('officeId', item.id) + select(lang, 'outcome', ['Décision', 'القرار'],
          [{ id: 'maintained', label: lang === 'ar' ? 'الإبقاء' : 'Maintenir' },
            { id: 'access-suspended', label: lang === 'ar' ? 'تعليق الوصول' : 'Suspendre l’accès' }]) + ref(lang),
          ['Enregistrer', 'تسجيل'])));
  const kinds: Record<string, Text> = { office: ['Désignation dépendante', 'تعيين تابع'],
    resolution: ['Voix prépondérante à examiner', 'صوت مرجح يجب فحصه'], act: ['Acte à examiner', 'عمل يجب فحصه'],
    'family-transition': ['Décision familiale à examiner', 'قرار عائلي يجب فحصه'] };
  const dependencies = data.dependencies.map((item) => `<strong>${t(lang, kinds[item.type]!)}</strong> · <bdi>${esc(item.detail ?? item.subjectId)}</bdi><br>` +
    t(lang, ['Mandat non vérifié', 'عهدة لم يتم التحقق منها']) + ` : ${esc(item.person)} · ${esc(item.organ)}` +
    (item.contested ? '<br>' + t(lang, ['Contesté : inutilisable en l’état.', 'محل اعتراض: لا يمكن استعماله على حاله.']) : '') +
    command(lang, 'dependency.review', back, hidden('officeId', item.officeId) + hidden('subjectType', item.type) +
      hidden('subjectId', item.subjectId) + select(lang, 'finding', ['Conclusion', 'الخلاصة'],
        [{ id: 'confirmed', label: lang === 'ar' ? 'مؤكد بعد الفحص' : 'Confirmé après examen' },
          { id: 'contested', label: lang === 'ar' ? 'محل اعتراض' : 'Contesté' }]) + ref(lang),
      ['Enregistrer l’examen', 'تسجيل الفحص']));
  const cadence = data.cadence.map((item) => `${esc(item.organ)} : <bdi dir="ltr">${item.held}/${item.expected}</bdi> ` +
    t(lang, [`réunions tenues sur ${item.months} mois (indicateur)`, `اجتماعات خلال ${item.months} أشهر (مؤشر)`]));
  const framework = data.framework ? '<p>' + t(lang, ['Référentiel statutaire', 'المرجع القانوني الأساسي']) + ' · <bdi>' +
    esc(data.framework.reference) + '</bdi> · v' + data.framework.version + '</p>'
    : '<p class="notice">' + t(lang, ['Aucun référentiel statutaire enregistré. Tant qu’il manque, les organes, les réunions et les mandats ne peuvent pas être gérés. La personne qui administre l’installation l’enregistre à partir des statuts de votre organisation.',
      'لم يسجل أي مرجع قانوني أساسي. وما دام غائباً، لا يمكن تسيير الأجهزة والاجتماعات والعهدات. يسجله المكلف بإدارة التثبيت انطلاقاً من القانون الأساسي لمنظمتكم.']) + '</p>';
  const part = (title: Text, items: string[], about?: Text) => items.length
    ? heading(lang, title) + (about ? '<p>' + t(lang, about) + '</p>' : '') + list(items, '') : '';
  // What waits for this person comes first; a heading with nothing under it is not shown.
  const waiting = part(['Prises d’effet à vérifier', 'سريان العهدات المطلوب التحقق منه'], awaiting,
      ['La personne désignée n’obtient ses accès qu’après cette vérification.', 'لا يحصل المعين على صلاحياته إلا بعد هذا التحقق.']) +
    part(['Obligations et décisions à exécuter', 'الالتزامات والقرارات الواجب تنفيذها'], obligations) +
    part(['Documents et validations attendus', 'الوثائق والمصادقات المنتظرة'], documents) +
    part(['Conditions de fonction à examiner', 'شروط الوظيفة المطلوب فحصها'], reviews) +
    part(['Actes dépendant d’un mandat non vérifié', 'أعمال مرتبطة بعهدة لم يتم التحقق منها'], dependencies) +
    part(['Réunions à venir', 'الاجتماعات القادمة'], meetings);
  const entry = (href: string, label: Text, about: Text, extra = '') =>
    '<li>' + link(lang, href, t(lang, label) + extra) + '<br>' + t(lang, about) + '</li>';
  const entries = '<ul>' +
    entry('/governance/agenda', ['Échéances et alertes', 'الآجال والتنبيهات'],
      ['Les dates à ne pas manquer.', 'المواعيد التي لا يجب تفويتها.'], alerts ? ' (' + alerts + ')' : '') +
    entry('/governance/organs', ['Organes', 'الأجهزة'],
      ['Assemblée, bureau, commissions : leurs membres, leurs mandats et leurs réunions.', 'الجمعية العامة والمكتب واللجان: أعضاؤها وعهداتها واجتماعاتها.']) +
    entry('/governance/rules', ['Règles et paramètres', 'القواعد والمعلمات'],
      ['Ce que disent vos statuts : délais, quorum, durée des mandats.', 'ما ينص عليه قانونكم الأساسي: الآجال والنصاب ومدة العهدات.']) +
    entry('/governance/templates', ['Modèles statutaires et formalités', 'النماذج الأساسية والإجراءات'],
      ['Les documents à préparer et les démarches à suivre.', 'الوثائق المطلوب تحضيرها والإجراءات الواجب اتباعها.']) +
    entry('/requests', ['Demandes et circuits de validation', 'الطلبات ومسارات المصادقة'],
      ['Déposer une demande et suivre qui doit la valider.', 'إيداع طلب ومتابعة من يجب أن يصادق عليه.']) + '</ul>';
  return page(lang, ['Mon espace de responsable', 'فضاء المسؤول'], sections(lang, notice(lang, error) + framework +
    (waiting || '<p>' + t(lang, ['Rien ne vous attend pour le moment.', 'لا شيء ينتظرك حالياً.']) + '</p>') +
    part(['Mes fonctions', 'وظائفي'], offices) +
    part(['Transmission des dossiers entre titulaires', 'تسليم الملفات بين أصحاب العهدات'], handover,
      ['Cette transmission garde la trace des dossiers remis. La prise de fonction du successeur n’en dépend pas.',
        'يوثق هذا التسليم الملفات المسلمة. ولا يتوقف تولي الخلف لمهامه عليه.']) +
    part(['Fréquence des réunions', 'وتيرة الاجتماعات'], cadence) +
    heading(lang, ['Consulter et préparer', 'الاطلاع والتحضير']) + entries), recette, '/governance');
}

export function organsPage(lang: Language, recette: boolean, data: Directory, error?: string) {
  const organs = data.organs.map((organ) => link(lang, '/governance/organs/' + organ.id, esc(organ.label)));
  const create = data.manager && data.rules.length ? heading(lang, ['Créer un organe', 'إنشاء جهاز']) +
    command(lang, 'organ.create', '/governance/organs',
      select(lang, 'code', ['Type prévu par les statuts', 'النوع المنصوص عليه'], data.rules.map((rule) => ({ id: rule.code, label: rule.label[lang] }))) +
      field(lang, 'label', ['Dénomination', 'التسمية'], 'required maxlength="120"') + ref(lang), ['Créer', 'إنشاء']) : '';
  return page(lang, ['Organes', 'الأجهزة'], notice(lang, error) + '<p>' + link(lang, '/governance', t(lang, ['Mon espace', 'فضائي'])) +
    '</p>' + list(organs, none(lang)) + create, recette, '/governance/organs');
}

const task = (lang: Language, title: Text, about: Text, content: string) =>
  `<details class="task"><summary>${t(lang, title)}</summary><p>${t(lang, about)}</p>${content}</details>`;
const group = (lang: Language, title: Text, content: string) => `<fieldset><legend>${t(lang, title)}</legend>${content}</fieldset>`;
function agendaRows(lang: Language, from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, offset) => {
    const index = from + offset;
    return field(lang, 'agenda_title_' + index, [`Point ${index}`, `النقطة ${index}`], 'maxlength="300"' + (index === 1 ? ' required' : '')) +
      select(lang, 'agenda_kind_' + index, [`Nature du point ${index}`, `طبيعة النقطة ${index}`],
        ['decision', 'information', 'accounts', 'election'].map((id) => ({ id, label: words[id]![lang === 'ar' ? 1 : 0] })));
  }).join('');
}

export function organPage(lang: Language, recette: boolean, data: Organ, error?: string) {
  const back = '/governance/organs/' + data.organ.id;
  const functionName = (code: string) => local(lang, data.rule?.functions.find((item) => item.code === code)?.label, code);
  const people = data.people.map((person) => ({ id: person.id, label: person.name }));
  const members = data.members.map((member) => esc(member.name) + ' · ' +
    local(lang, data.rule?.categories.find((item) => item.code === member.category)?.label, member.category) +
    (member.ended_at ? ' · ' + moment(member.starts_at) + ' – ' + moment(member.ended_at) : data.manage
      ? command(lang, 'member.end', back, hidden('memberId', member.id) + ref(lang), ['Retirer', 'إنهاء العضوية']) : ''));
  const offices = data.offices.map((office) => `${functionName(office.function_code)} · ${esc(office.person_name)} ·
    ${word(lang, office.basis)} · ${moment(office.starts_at)} – ${moment(office.ended_at ?? office.ends_at)}` +
    (!office.ended_at && data.manage ? command(lang, 'office.end', back, hidden('officeId', office.id) +
      select(lang, 'reason', ['Motif', 'السبب'], [['term', 'Fin de mandat', 'نهاية العهدة'], ['resignation', 'Démission', 'استقالة'],
        ['revocation', 'Retrait', 'سحب الثقة'], ['vacancy', 'Vacance', 'شغور'], ['error', 'Erreur de saisie', 'خطأ في التسجيل']]
        .map(([id, fr, ar]) => ({ id: id!, label: lang === 'ar' ? ar! : fr! }))) + ref(lang), ['Mettre fin', 'إنهاء']) : ''));
  const vacancies = data.vacancies.map((item) => local(lang, item.label) + ' · <bdi dir="ltr">' + item.missing + '</bdi>');
  const composition = data.composition.length
    ? heading(lang, ['Composition à vérifier', 'التشكيلة تحتاج إلى تحقق']) + '<p>' +
      t(lang, ['Les nouvelles convocations sont bloquées tant que la composition ne correspond pas au cadre applicable. Les listes d’électeurs déjà figées ne sont pas réécrites ; les procédures en cours restent soumises à leurs réexamens.',
        'تتوقف الاستدعاءات الجديدة إلى أن تطابق التشكيلة الإطار الساري. لا تعاد كتابة قوائم الناخبين المثبتة سابقاً؛ وتظل الإجراءات الجارية خاضعة لإعادة نظرها.']) +
      '</p>' + list(data.composition.map(item => {
        const names = data.rule?.categories.find(entry => entry.code === item.category)?.label;
        const reason: Text = item.reason === 'unknown-category' ? ['Catégorie absente du cadre', 'الفئة غير موجودة في الإطار']
          : item.reason === 'voting-mismatch' ? ['Droit de vote enregistré différent', 'حق التصويت المسجل مختلف']
            : ['Plafond configuré dépassé', 'تجاوز الحد المضبوط'];
        return local(lang, names, item.category) + ' · ' + t(lang, reason) + ' · <bdi dir="ltr">' + item.count +
          (item.maximum !== undefined ? ' / ' + item.maximum : '') + '</bdi>';
      }), '') : '';
  const meetings = data.meetings.map((meeting) => link(lang, '/governance/meetings/' + meeting.id, moment(meeting.scheduled_at)) +
    ' · ' + word(lang, meeting.kind) + ' · ' + word(lang, meeting.state));
  const member = !data.manage || !data.rule ? '' : task(lang, ['Ajouter un membre à cet organe', 'إضافة عضو إلى هذا الجهاز'],
    ['La personne doit déjà avoir un dossier. Choisissez en quelle qualité elle siège.', 'يجب أن يكون للشخص ملف. اختاروا الصفة التي يشارك بها.'],
    command(lang, 'member.add', back, hidden('organId', data.organ.id) +
      select(lang, 'personId', ['Personne', 'الشخص'], people) + select(lang, 'category', ['Qualité', 'الصفة'],
        data.rule.categories.map((item) => ({ id: item.code, label: item.label[lang] }))) + ref(lang), ['Ajouter', 'إضافة']));
  const office = !data.manage || !data.rule?.functions.length ? '' : task(lang,
    ['Attribuer ou reprendre un mandat', 'إسناد عهدة أو استلامها'],
    ['La prise de fonction ne dépend pas d’une passation de l’ancien titulaire. Une fonction ne donne aucune habilitation dans l’application.',
      'لا يتوقف تولي المهام على تسليم من سلفكم. ولا تمنح الوظيفة أي صلاحية داخل التطبيق.'],
    command(lang, 'office.record', back, hidden('organId', data.organ.id) +
      group(lang, ['1. Qui, et pour quelle fonction', '1. من، ولأي وظيفة'],
        select(lang, 'personId', ['Membre', 'العضو'], data.members.filter((entry) => !entry.ended_at)
          .map((entry) => ({ id: entry.person_id, label: entry.name }))) +
        select(lang, 'functionCode', ['Fonction', 'الوظيفة'], data.rule.functions.map((item) => ({ id: item.code, label: item.label[lang] })))) +
      group(lang, ['2. D’où vient ce mandat', '2. مصدر هذه العهدة'],
        choice(lang, 'basis', ['Fondement', 'الأساس'], ['election', 'designation', 'interim', 'replacement']) +
        select(lang, 'resolutionId', ['Résolution collective qui l’a décidé', 'القرار الجماعي الذي قرره'], data.elections.map((item) =>
          ({ id: item.id, label: item.text.slice(0, 80) })), ['Aucune', 'لا يوجد']) +
        select(lang, 'decidedByOfficeId', ['Ou désignation prise en ma qualité de', 'أو تعيين أتخذه بصفتي'],
          data.deciders.map((item) => ({ id: item.id, label: item.organ_label + ' · ' + functionName(item.function_code) })),
          ['Aucune', 'لا يوجد'])) +
      group(lang, ['3. Dates', '3. التواريخ'],
        field(lang, 'startsAt', ['Début', 'البداية'], 'type="date" required') + field(lang, 'endsAt', ['Fin', 'النهاية'], 'type="date" required') +
        select(lang, 'replacesId', ['Mandat remplacé', 'العهدة المستخلفة'], data.offices.filter((entry) => entry.ended_at).map((entry) =>
          ({ id: entry.id, label: entry.person_name })), ['Aucun', 'لا يوجد'])) +
      group(lang, ['4. Preuves', '4. الإثباتات'],
        field(lang, 'eligibilityReference', ['Attestation que les conditions sont remplies', 'إثبات استيفاء الشروط'], 'maxlength="120"') + ref(lang)),
      ['Enregistrer le mandat', 'تسجيل العهدة']));
  const meeting = !data.convene ? '' : task(lang, ['Préparer une réunion', 'تحضير اجتماع'],
    ['Fixez la date et l’ordre du jour. La convocation se fait ensuite, depuis la page de la réunion.', 'حددوا التاريخ وجدول الأعمال. يتم الاستدعاء بعد ذلك من صفحة الاجتماع.'],
    command(lang, 'meeting.create', back, hidden('organId', data.organ.id) +
      group(lang, ['1. Quand et où', '1. متى وأين'],
        choice(lang, 'kind', ['Nature', 'النوع'], ['ordinary', 'extraordinary']) +
        field(lang, 'scheduledAt', ['Date et heure', 'التاريخ والساعة'], 'type="datetime-local" required') +
        field(lang, 'place', ['Lieu', 'المكان'], 'required maxlength="200"')) +
      group(lang, ['2. Ordre du jour', '2. جدول الأعمال'], agendaRows(lang, 1, 4) +
        `<details><summary>${t(lang, ['Ajouter d’autres points', 'إضافة نقاط أخرى'])}</summary>${agendaRows(lang, 5, 12)}</details>`) +
      group(lang, ['3. Justificatif', '3. الإثبات'], ref(lang)), ['Préparer la réunion', 'تحضير الاجتماع']));
  const tasks = meeting + member + office;
  return page(lang, ['Organe', 'الجهاز'], sections(lang, notice(lang, error) + '<p>' + link(lang, '/governance/organs', t(lang, ['Tous les organes', 'كل الأجهزة'])) +
    '</p><h2>' + esc(data.organ.label) + '</h2><p>' + local(lang, data.rule?.mission) + '</p>' +
    (tasks ? heading(lang, ['Que voulez-vous faire ?', 'ماذا تريدون أن تفعلوا؟']) + tasks : '') +
    heading(lang, ['Fonctions et mandats', 'الوظائف والعهدات']) + list(offices, none(lang)) +
    (vacancies.length ? heading(lang, ['Sièges vacants', 'المقاعد الشاغرة']) + list(vacancies, '') : '') +
    composition + heading(lang, ['Composition et historique', 'التشكيلة وسجلها']) + list(members, none(lang)) +
    heading(lang, ['Réunions', 'الاجتماعات']) + list(meetings, none(lang))), recette, back);
}

export function meetingPage(lang: Language, recette: boolean, data: Meeting, error?: string) {
  const back = '/governance/meetings/' + data.id;
  const id = hidden('meetingId', data.id);
  const simple = (name: string, label: Text) => command(lang, name, back, id, label);
  const names = new Map(data.electors.map((entry) => [entry.person_id, entry.name]));
  const electors = data.electors.map((entry) => esc(entry.name) + (entry.voting ? '' : ' · ' + t(lang, ['Voix consultative', 'صوت استشاري'])) +
    (entry.notice_at ? ' · ' + t(lang, ['Convocation transmise', 'تم إرسال الاستدعاء']) + ' ' +
      moment(entry.notice_sent_at ?? entry.notice_at) : '') +
    (entry.notice_received_at ? ' · ' + t(lang, ['Réception prouvée', 'الاستلام مثبت']) + ' ' + moment(entry.notice_received_at) : '') +
    (entry.acknowledged_at ? ' · ' + t(lang, ['Lecture confirmée', 'تأكيد الاطلاع']) : '') +
    (entry.attendance ? ' · ' + word(lang, entry.attendance) : ''));
  const agenda = data.agenda.map((item) => esc(item.title) + ' · ' + word(lang, item.kind));
  const resolutions = data.resolutions.map((item) => {
    const elected = (typeof item.elected === 'string' ? JSON.parse(item.elected) as string[] : item.elected as string[] | null) ?? [];
    return `${item.position}. ${esc(item.text)} · ${word(lang, item.outcome)}<br>` + (elected.length
      ? elected.map((person) => esc(names.get(person) ?? person)).join('، ')
      : `<bdi dir="ltr">${item.votes_for} / ${item.votes_against} / ${item.abstentions}</bdi> ` +
        t(lang, ['pour / contre / abstentions', 'مع / ضد / ممتنع'])) +
      (item.method === 'secret' ? ' · ' + word(lang, 'secret') : '') +
      (data.suspended[item.id] === 'suspended' ? '<br><strong>' + t(lang, ['Suspendue : une personne a pu compter deux fois.',
        'معلق: ربما احتُسب شخص مرتين.']) + '</strong>' : data.suspended[item.id] ? '<br>' + t(lang,
        ['Recomptée et maintenue.', 'أعيد فرزه وأبقي عليه.']) : '');
  });
  const minutes = data.minutes.map((item) => `v${item.version} · ${item.state === 'approved' ? word(lang, 'approved') : word(lang, 'draft')}
    <p>${esc(item.body).replaceAll('\n', '<br>')}</p>${item.digest ? '<small class="digest" dir="ltr">SHA-256 ' + item.digest + '</small>' : ''}` +
    (item.state === 'draft' && data.certify && !item.own
      ? command(lang, 'minutes.approve', back, id + hidden('version', String(item.version)), ['Approuver le procès-verbal', 'المصادقة على المحضر']) : ''));
  let tools = '';
  let other = '';
  const fold = (title: Text, content: string) => `<details class="task"><summary>${t(lang, title)}</summary>${content}</details>`;
  if (data.entitled && !data.acknowledged && (data.state === 'convened' || data.state === 'open')) {
    tools += simple('meeting.acknowledge', ['Confirmer la lecture de la convocation', 'تأكيد الاطلاع على الاستدعاء']);
  }
  if (data.manage && data.state === 'draft') {
    tools += simple('meeting.convene', ['Arrêter la liste et convoquer', 'ضبط القائمة والاستدعاء']);
  }
  if (data.manage && data.state === 'convened') {
    const pending = data.electors.filter((entry) => !entry.notice_at);
    if (pending.length) tools += heading(lang, ['Preuve de transmission', 'إثبات الإرسال']) + command(lang, 'meeting.notice', back, id +
      pending.map((entry) => `<div><label class="check"><input type="checkbox" name="notify_${entry.person_id}" value="1" checked> ${esc(entry.name)}</label></div>`).join('') +
      select(lang, 'channel', ['Moyen', 'الوسيلة'], channels(lang)) +
      field(lang, 'sentAt', ['Date réelle de transmission (vide : maintenant)', 'تاريخ الإرسال الفعلي (فارغ: الآن)'], 'type="datetime-local"') +
      field(lang, 'receivedAt', ['Date de réception, si elle est prouvée', 'تاريخ الاستلام إن ثبت'], 'type="datetime-local"') +
      ref(lang), ['Enregistrer', 'تسجيل']);
    tools += simple('meeting.open', ['Ouvrir la séance', 'افتتاح الجلسة']);
  }
  const sent = data.electors.filter((entry) => entry.notice_at);
  const choices = (entries: typeof sent) => entries.map((entry) => ({ id: entry.person_id, label: entry.name }));
  const unreceived = sent.filter((entry) => !entry.notice_received_at);
  if (data.manage && unreceived.length && ['convened', 'open', 'closed'].includes(data.state) &&
    !data.minutes.some((item) => item.state === 'approved')) {
    other += fold(['Compléter une preuve de réception', 'استكمال إثبات الاستلام'], command(lang, 'meeting.receipt', back, id +
      select(lang, 'personId', ['Destinataire', 'المرسل إليه'], choices(unreceived), undefined, 'receipt-person') +
      field(lang, 'receivedAt', ['Date de réception prouvée', 'تاريخ الاستلام المثبت'], 'type="datetime-local" required') +
      select(lang, 'channel', ['Moyen de preuve', 'وسيلة الإثبات'], channels(lang), undefined, 'receipt-channel') +
      ref(lang), ['Enregistrer la réception', 'تسجيل الاستلام']));
  }
  if (data.certify && data.state === 'convened' && sent.length) {
    other += fold(['Corriger une erreur de saisie', 'تصحيح خطأ في الإدخال'], command(lang, 'meeting.notice-rectify', back, id +
      select(lang, 'personId', ['Destinataire', 'المرسل إليه'], choices(sent), undefined, 'rectify-person') +
      field(lang, 'sentAt', ['Date d’envoi corrigée', 'تاريخ الإرسال المصحح'], 'type="datetime-local"') +
      field(lang, 'receivedAt', ['Date de réception corrigée', 'تاريخ الاستلام المصحح'], 'type="datetime-local"') +
      select(lang, 'withdraw', ['Ou retirer une preuve saisie par erreur', 'أو سحب إثبات أُدخل خطأً'], [
        { id: 'receipt', label: t(lang, ['La réception', 'الاستلام']) },
        { id: 'notice', label: t(lang, ['L’envoi et la réception', 'الإرسال والاستلام']) }], ['Non', 'لا']) +
      field(lang, 'reason', ['Motif de la correction', 'سبب التصحيح'], 'required maxlength="300"') +
      ref(lang), ['Enregistrer la correction', 'تسجيل التصحيح']));
  }
  if (data.record && data.state === 'open') {
    if (!data.resolutions.length) {
      const holders = data.electors.filter((entry) => entry.voting).map((entry) => ({ id: entry.person_id, label: entry.name }));
      tools += heading(lang, ['Feuille de présence', 'ورقة الحضور']) + command(lang, 'meeting.attendance', back, id +
        data.electors.map((entry) => `<fieldset><legend>${esc(entry.name)}</legend>` +
          choice(lang, 'attendance_' + entry.person_id, ['Présence', 'الحضور'], ['present', 'proxy', 'absent'], ['Non renseignée', 'غير محدد']) +
          select(lang, 'holder_' + entry.person_id, ['Mandataire', 'الوكيل'], holders.filter((holder) => holder.id !== entry.person_id),
            ['Aucun', 'لا يوجد']) + '</fieldset>').join('') + ref(lang), ['Enregistrer les présences', 'تسجيل الحضور']);
    }
    const items = data.agenda.map((item, index) => ({ item, position: index + 1 })).filter(({ item, position }) =>
      item.kind !== 'information' && !data.resolutions.some((done) => done.position === position));
    const roles = (items: Meeting['functions']) => items.map((item) => ({ id: item.id, label: item.label[lang] + ' · ' + item.organ }));
    const attestation = (person: { id: string; name: string }) => field(lang, 'proof_' + person.id,
      [`Attestation des conditions de ${person.name}`, `إثبات شروط ${person.name}`], 'maxlength="120"');
    for (const { item, position } of items) {
      const election = item.kind !== 'election' ? '' :
        select(lang, 'electedFunction', ['Fonction à pourvoir', 'الوظيفة المطلوب شغلها'], roles(data.functions.filter((role) => role.elect))) +
        number(lang, 'seats', ['Sièges', 'المقاعد'], '1') +
        data.electors.filter((entry) => entry.voting).map((entry) => field(lang, 'tally_' + entry.person_id,
          [`Voix pour ${entry.name}`, `الأصوات لفائدة ${entry.name}`], 'type="number" min="0"') +
          attestation({ id: entry.person_id, name: entry.name })).join('');
      const appointable = roles(data.functions.filter((role) => role.designate));
      const designation = item.kind !== 'decision' || !appointable.length ? '' : '<details><summary>' +
        t(lang, ['Désigner à une fonction', 'التعيين في وظيفة']) + '</summary>' +
        select(lang, 'designatedFunction', ['Fonction', 'الوظيفة'], appointable, ['Aucune', 'لا يوجد']) +
        data.people.map((person) => `<div><label class="check"><input type="checkbox" name="designate_${person.id}" value="1"> ${esc(person.name)}</label></div>` +
          attestation(person)).join('') + '</details>';
      const votes = item.kind === 'election' ? '' : number(lang, 'votesFor', ['Pour', 'مع']) +
        number(lang, 'votesAgainst', ['Contre', 'ضد']) + number(lang, 'abstentions', ['Abstentions', 'ممتنعون']) +
        choice(lang, 'castingVote', ['Voix prépondérante (partage)', 'الصوت المرجح (عند التعادل)'], ['for', 'against'], ['Aucune', 'لا يوجد']);
      tools += `<h2>${position}. ${esc(item.title)}</h2>` + command(lang, 'meeting.resolve', back, id + hidden('position', String(position)) +
        area(lang, 'text', ['Texte de la résolution', 'نص القرار'], item.title) + designation +
        select(lang, 'method', ['Mode de scrutin', 'طريقة التصويت'], [{ id: 'secret', label: lang === 'ar' ? 'سري' : 'Secret' },
          { id: 'open', label: lang === 'ar' ? 'علني' : 'Public' }]) + votes + election +
        select(lang, 'executionFunction', ['Exécution confiée à', 'يكلف بالتنفيذ'], roles(data.functions), ['Aucune', 'لا يوجد']) +
        field(lang, 'dueAt', ['Échéance d’exécution', 'أجل التنفيذ'], 'type="date"') +
        field(lang, 'evidence', ['Preuve attendue', 'الإثبات المنتظر'], 'maxlength="300"'), ['Enregistrer le résultat', 'تسجيل النتيجة']);
    }
    tools += simple('meeting.close', ['Clore la séance', 'رفع الجلسة']);
  }
  if (data.record && data.state === 'closed') {
    const draft = data.minutes[0]?.state === 'draft' ? data.minutes[0].body : '';
    tools += heading(lang, ['Rédiger le procès-verbal', 'تحرير المحضر']) + command(lang, 'minutes.save', back,
      id + area(lang, 'body', ['Contenu', 'المحتوى'], draft) + (data.minutes.some((item) => item.state === 'approved')
        ? field(lang, 'reason', ['Motif du rectificatif', 'سبب التصحيح'], 'required maxlength="300"') : ''),
      ['Enregistrer le projet', 'حفظ المشروع']);
    if (data.manage && data.quorumMet === 0 && !data.secondCall) tools += heading(lang, ['Seconde convocation', 'الاستدعاء الثاني']) +
      command(lang, 'meeting.recall', back, id + field(lang, 'scheduledAt', ['Date et heure', 'التاريخ والساعة'], 'type="datetime-local" required') +
        field(lang, 'place', ['Lieu', 'المكان'], 'required maxlength="200"') + ref(lang), ['Préparer', 'تحضير']);
  }
  if (data.manage && (data.state === 'draft' || data.state === 'convened')) {
    other += fold(['Annuler la réunion', 'إلغاء الاجتماع'], command(lang, 'meeting.cancel', back, id + ref(lang), ['Annuler la réunion', 'إلغاء الاجتماع']));
  }
  const quorum = data.state === 'closed' ? '<p>' + (data.quorumMet ? t(lang, ['Quorum atteint', 'اكتمل النصاب'])
    : t(lang, ['Quorum non atteint', 'لم يكتمل النصاب'])) + '</p>' : '';
  const review = data.review ? '<p class="notice">' + t(lang, ['Les règles ont changé ou ne sont plus applicables : réexamen requis.',
    'تغيرت القواعد أو لم تعد قابلة للتطبيق: يلزم إعادة الفحص.']) + '</p>' : '';
  if (data.review && data.certify) tools += command(lang, 'meeting.review', back, id + ref(lang), ['Enregistrer le réexamen', 'تسجيل إعادة الفحص']);
  const duplicate = data.duplicate && (data.manage || data.record || data.certify) ? '<p class="notice">' + t(lang,
    ['Deux fiches de votants désignent ou peuvent désigner la même personne : elle compte une fois. Vérifiez les fiches, puis régularisez avant toute nouvelle convocation.',
      'بطاقتان لمصوتين تخصان أو قد تخصان الشخص نفسه: يحتسب مرة واحدة. تحققوا من البطاقتين ثم سووا الوضعية قبل أي استدعاء جديد.']) + '</p>' : '';
  const approved = data.minutes.some((item) => item.state === 'approved');
  const stage = data.state === 'draft' ? 1 : data.state === 'convened'
    ? data.electors.some((entry) => !entry.notice_at) ? 1 : 2 : data.state === 'open' ? 2 : approved ? 4 : 3;
  const guidance: Record<string, Text> = {
    draft: ['Vérifiez la date et l’ordre du jour, puis arrêtez la liste des membres et convoquez-les.', 'تحققوا من التاريخ وجدول الأعمال، ثم اضبطوا قائمة الأعضاء واستدعوهم.'],
    convened: ['Enregistrez la preuve de transmission des convocations, puis ouvrez la séance le jour venu.', 'سجلوا إثبات إرسال الاستدعاءات، ثم افتتحوا الجلسة في يومها.'],
    open: ['Dans l’ordre : la feuille de présence, le résultat de chaque point, puis la clôture.', 'بالترتيب: ورقة الحضور، ثم نتيجة كل نقطة، ثم رفع الجلسة.'],
    closed: approved ? ['Le procès-verbal est approuvé. Les décisions à exécuter figurent dans votre espace.', 'تمت المصادقة على المحضر. القرارات الواجب تنفيذها تظهر في فضائكم.']
      : ['Rédigez le procès-verbal. Une autre personne habilitée l’approuve.', 'حرروا المحضر. يصادق عليه شخص آخر مؤهل.'],
    cancelled: ['Cette réunion est annulée.', 'هذا الاجتماع ملغى.'],
  };
  const path = data.state === 'cancelled' ? '' : steps(lang, [['Préparer', 'التحضير'], ['Convoquer', 'الاستدعاء'],
    ['Tenir la séance', 'عقد الجلسة'], ['Procès-verbal', 'المحضر'], ['Terminée', 'منتهية']]
    .map((label) => label[lang === 'ar' ? 1 : 0]!), stage);
  const next = heading(lang, ['Prochaine étape', 'الخطوة الموالية']) + '<p>' + t(lang, guidance[data.state]!) + '</p>' +
    (tools || (data.state === 'cancelled' || approved ? '' : '<p>' + t(lang,
      ['Vous n’avez rien à saisir à ce stade : la personne habilitée s’en charge.', 'لا يوجد ما تدخلونه في هذه المرحلة: يتولى ذلك الشخص المؤهل.']) + '</p>'));
  return page(lang, ['Réunion', 'الاجتماع'], sections(lang, notice(lang, error) + review + duplicate + '<p>' + link(lang, '/governance/organs/' + data.organId,
    t(lang, ['Retour à l’organe', 'العودة إلى الجهاز'])) + '</p><p>' + moment(data.scheduledAt) + ' · ' + esc(data.place) + ' · ' +
    word(lang, data.kind) + ' · ' + word(lang, data.state) + (data.secondCall ? ' · ' + t(lang, ['Seconde convocation', 'استدعاء ثان']) : '') +
    '</p><p>' + t(lang, ['Votants présents ou représentés', 'المصوتون الحاضرون أو الممثلون']) + ' <bdi dir="ltr">' +
    data.count.represented + '/' + data.count.electors + '</bdi></p>' + quorum + path + next +
    heading(lang, ['Ordre du jour', 'جدول الأعمال']) + list(agenda, '') +
    heading(lang, ['Membres convoqués', 'الأعضاء المستدعون']) + list(electors, none(lang)) +
    heading(lang, ['Résolutions', 'القرارات']) + list(resolutions, none(lang)) +
    heading(lang, ['Procès-verbal', 'المحضر']) +
    '<p>' + t(lang, ['La validation dans l’application n’est pas une signature électronique qualifiée.',
      'المصادقة داخل التطبيق ليست توقيعاً إلكترونياً مؤهلاً.']) + '</p>' + list(minutes, none(lang)) +
    (other ? heading(lang, ['Autres actions', 'إجراءات أخرى']) + other : '')), recette, back);
}
