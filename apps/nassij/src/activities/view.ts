import { sections, steps } from '../../../../packages/ui/src/kit.ts';
import { ageOn, civilMajority } from '../identity/civil.ts';
import { civilToday } from '../profile.ts';
import { day } from '../site/view.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { action, button, dateLine, hidden, ref, select } from '../identity/view.ts';
import type { Followed } from './public.ts';
import type { claimDesk } from './claims.ts';
import type { Policy } from '../identity/nin.ts';
import type {
  activityHome, applicationDetail, applicationQueue, gradeAdmin, groupDetail, myActivities, offerAdmin, PublicOffer, resourceDesk, batchDesk,
} from './queries.ts';

type Data<F extends (...args: never[]) => Promise<unknown>> = Awaited<ReturnType<F>>;
const kinds: Record<string, Text> = {
  membership: ['Adhésion', 'انخراط'], activity: ['Activité', 'نشاط'], workshop: ['Atelier', 'ورشة'],
  stage: ['Stage', 'تربص'], training: ['Formation', 'تكوين'], 'grade-exam': ['Examen de grade', 'امتحان الدرجة'],
};
const claimStates:Record<string,Text>={pending:['À vérifier','قيد التحقق'],approved:['Rattaché','تم الربط'],rejected:['Refusé','مرفوض'],superseded:['Sans objet','انتهى موضوعه']};
const states: Record<string, Text> = {
  submitted: ['Déposé, en attente d’examen', 'مودع في انتظار الدراسة'], 'needs-info': ['Complément demandé', 'مطلوب استكمال'],
  waitlisted: ['Liste d’attente', 'قائمة الانتظار'], accepted: ['Accepté, à confirmer', 'مقبول في انتظار التأكيد'],
  confirmed: ['Inscription confirmée', 'تسجيل مؤكد'], rejected: ['Refusé', 'مرفوض'], withdrawn: ['Retiré', 'مسحوب'],
  draft: ['Brouillon', 'مسودة'], published: ['Publiée', 'منشورة'], closed: ['Fermée', 'مغلقة'],
  present: ['Présent', 'حاضر'], absent: ['Absent', 'غائب'], excused: ['Excusé', 'معذور'],
  member: ['Pratiquant', 'منخرط في الفوج'], coach: ['Encadrant', 'مؤطر'],
};
const label = (lang: Language, map: Record<string, Text>, value: unknown) =>
  esc(map[String(value)] ? t(lang, map[String(value)]!) : String(value));
const title = (lang: Language, row: Record<string, unknown>) =>
  esc(String(row[lang === 'ar' ? 'title_ar' : 'title_fr']));
const heading = (lang: Language, text: Text) => '<h2>' + t(lang, text) + '</h2>';
const link = (lang: Language, href: string, text: string) => `<a href="${href}?lang=${lang}">${text}</a>`;
const list = (items: string[], empty = '') => items.length ? '<ul>' + items.map((item) => '<li>' + item + '</li>').join('') + '</ul>' : empty;
const empty = (lang: Language) => '<p>' + t(lang, ['Aucun élément pour le moment.', 'لا يوجد أي عنصر حالياً.']) + '</p>';
// Stored instants are UTC; Algeria is UTC+1 throughout the year.
export const local = (value: unknown) =>
  dateLine(new Date(Date.parse(String(value).replace(' ', 'T') + 'Z') + 3_600_000).toISOString().slice(0, 16).replace('T', ' '));

const input = (lang: Language, name: string, text: Text, attrs = 'required') => field(lang, name, text, attrs);
const number = (lang: Language, name: string, text: Text) => input(lang, name, text, 'type="number" min="0" max="10000"');
const area = (lang: Language, name: string, text: Text, attrs = '') =>
  `<label>${t(lang, text)}<textarea name="${name}" rows="4" ${attrs}></textarea></label>`;
const check = (lang: Language, name: string, text: Text) =>
  `<p><label class="check"><input type="checkbox" name="${name}" value="yes"> ${t(lang, text)}</label></p>`;

function command(lang: Language, name: string, returnTo: string, content: string, submit: Text) {
  return action(lang, '/activities/command', hidden('action', name) + hidden('returnTo', returnTo) + content + button(lang, submit));
}

/* Public pages */
const tracking = (lang: Language) => '<p>' + link(lang, '/inscriptions/suivi',
  t(lang, ['Suivre un dossier déjà déposé', 'متابعة ملف مودع'])) + '</p>';

// How a public page is framed: the application's bare layout, or the association's public site.
export type Frame = (title: Text, content: string, route: string) => string;
const bare = (lang: Language, recette: boolean): Frame => (title, content, route) => page(lang, title, content, recette, route);

export function offersPage(lang: Language, recette: boolean, offers: PublicOffer[], error?: string,
  frame = bare(lang, recette)) {
  const items = offers.map((offer) => `<section class="panel"><h2>${title(lang, offer)}</h2>
    <p>${label(lang, kinds, offer.kind)} · ${t(lang, ['jusqu’au', 'إلى غاية'])} ${day(lang, offer.closes_on)}
    ${offer.full ? ' · ' + t(lang, ['Complet : liste d’attente', 'مكتمل: قائمة الانتظار']) : ''}</p>
    <p>${link(lang, '/inscriptions/' + offer.id, t(lang, ['Déposer un dossier : ', 'إيداع ملف: ']) + title(lang, offer))}</p></section>`).join('');
  return frame(['Inscriptions ouvertes', 'التسجيلات المفتوحة'],
    notice(lang, error) + (items || empty(lang)) + tracking(lang), '/inscriptions');
}

const upload = (lang: Language, code: string, text: string, required: boolean) =>
  `<label>${text} (PDF, PNG, JPEG · 2 ${t(lang, ['Mo', 'ميغابايت'])})<input type="file" name="doc_${code}"
   accept="application/pdf,image/png,image/jpeg"${required ? ' required' : ''}></label>`;

// Asked only under a recorded policy, never required: a file without a number stays provisional.
function identifierFields(lang: Language, policy: Policy | undefined) {
  if (!policy) return '';
  const field = (name: string, text: Text) =>
    input(lang, name, text, 'inputmode="numeric" maxlength="24" autocomplete="off" dir="ltr"');
  return `<fieldset><legend>${t(lang, ['Numéro d’identification national (facultatif)', 'رقم التعريف الوطني (اختياري)'])}</legend>
    ${hidden('ninPolicyVersion', String(policy.version))}
    <p>${esc(lang === 'ar' ? policy.purpose_ar : policy.purpose_fr)}</p>
    ${field('nin', ['18 chiffres de la personne inscrite', '18 رقما للشخص المسجل'])}
    ${field('representativeNin', ['18 chiffres du représentant (personne mineure)', '18 رقما للممثل (للقاصر)'])}` +
    (policy.basis === 'consent' ? `<p><label class="check"><input type="checkbox" name="ninConsent" value="yes">
    ${t(lang, ['J’accepte l’enregistrement de ces numéros pour la finalité ci-dessus (version ',
    'أوافق على تسجيل هذين الرقمين للغرض المذكور (النسخة ']) + Number(policy.version)}). ${t(lang,
    ['Je peux retirer cet accord depuis le suivi du dossier.', 'يمكنني سحب هذه الموافقة من متابعة الملف.'])}</label></p>` : '') +
    '</fieldset>';
}

export function offerPage(lang: Language, recette: boolean, offer: PublicOffer, error?: string, policy?: Policy,
  frame = bare(lang, recette)) {
  const route = '/inscriptions/' + offer.id;
  const extra = offer.fields.map((item) => input(lang, 'field_' + item.code, [esc(item.fr), esc(item.ar)],
    `${item.type === 'text' ? 'maxlength="500"' : 'type="' + item.type + '"'}${item.required ? ' required' : ''}`)).join('');
  const documents = offer.documents.map((item) => upload(lang, item.code, esc(t(lang, [item.fr, item.ar])), item.required)).join('');
  const notes = [
    offer.members_only ? t(lang, ['Réservé aux adhérents.', 'خاص بالمنخرطين.']) : '',
    offer.audience_kind === 'external' ? t(lang, ['Réservé aux personnes extérieures.', 'خاص بغير المنخرطين.']) : '',
    offer.audience_kind === 'invited' ? t(lang, ['Sur invitation.', 'بدعوة.']) : '',
    offer.fee_required ? t(lang, ['Une cotisation ou des frais s’appliquent. Aucun paiement n’est demandé sur ce site.',
      'تطبق رسوم أو اشتراك. لا يطلب أي دفع عبر هذا الموقع.']) : '',
    offer.renewal ? t(lang, ['Demande de renouvellement d’une adhésion existante.', 'طلب تجديد انخراط سابق.']) :
      offer.kind === 'membership' ? t(lang, ['Le dépôt est une demande : il ne vaut pas adhésion.', 'الإيداع طلب فقط ولا يعد انخراطاً.']) : '',
    offer.full ? t(lang, ['L’offre est complète : le dossier sera placé en liste d’attente.', 'العرض مكتمل: سيوضع الملف في قائمة الانتظار.']) : '',
  ].filter(Boolean).map((note) => '<p>' + note + '</p>').join('');
  if (offer.audience_kind === 'section' || offer.audience_kind === 'group' || offer.audience_kind === 'category') {
    return frame([esc(offer.title_fr), esc(offer.title_ar)], notes +
      `<p><a href="/family/register/${offer.id}?lang=${lang}">${t(lang,
        ['Déposer depuis mon espace famille', 'الإيداع من فضاء الأسرة'])}</a></p>`, route);
  }
  const form = `<form class="panel" method="post" enctype="multipart/form-data" action="${route}?lang=${lang}">
    ${offer.audience_kind === 'invited' ? input(lang, 'invitation', ['Code d’invitation', 'رمز الدعوة'],
      'required maxlength="80" autocomplete="off" dir="ltr"') : ''}
    ${input(lang, 'name', ['Nom et prénom de la personne inscrite', 'اسم ولقب الشخص المسجل'], 'required maxlength="120"')}
    ${input(lang, 'birthDate', ['Date de naissance', 'تاريخ الميلاد'], 'type="date" required')}
    <fieldset><legend>${t(lang, ['Personne mineure : représentant légal', 'القاصر: الممثل الشرعي'])}</legend>
    ${input(lang, 'representativeName', ['Nom du représentant', 'اسم الممثل'], 'maxlength="120"')}
    ${input(lang, 'representativeRelation', ['Lien avec l’enfant', 'صلة القرابة'], 'maxlength="60"')}</fieldset>
    ${identifierFields(lang, policy)}
    <fieldset><legend>${t(lang, ['Contact', 'الاتصال'])}</legend>
    ${input(lang, 'household', ['Code de suivi de la famille, si vous en avez déjà un', 'رمز متابعة العائلة إن وجد'], 'maxlength="22" autocomplete="off"')}
    <p>${t(lang, ['Sans code de suivi, une adresse électronique est obligatoire.', 'في غياب رمز المتابعة يكون البريد الإلكتروني إلزامياً.'])}</p>
    ${input(lang, 'email', ['Adresse électronique', 'البريد الإلكتروني'], 'type="email" maxlength="254" autocomplete="email"')}
    ${input(lang, 'phone', ['Téléphone', 'الهاتف'], 'type="tel" maxlength="30" autocomplete="tel"')}</fieldset>
    ${extra}${documents}
    <div class="trap" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
    <p><label class="check"><input type="checkbox" name="consent" value="yes" required>
    ${t(lang, ['Je certifie l’exactitude des informations et j’accepte leur traitement pour examiner ce dossier.',
    'أشهد بصحة المعلومات وأوافق على معالجتها لدراسة هذا الملف.'])}</label></p>
    ${button(lang, ['Déposer le dossier', 'إيداع الملف'])}</form>`;
  return frame([esc(offer.title_fr), esc(offer.title_ar)], notice(lang, error) + notes + form + tracking(lang), route);
}

export function submittedPage(lang: Language, recette: boolean, token: string, state: string, frame = bare(lang, recette)) {
  return frame(['Dossier déposé', 'تم إيداع الملف'],
    `<p role="status">${label(lang, states, state)}</p>
     <p>${t(lang, ['Notez ce code de suivi. Il ne sera plus affiché et donne accès aux dossiers de votre famille.',
    'احتفظ برمز المتابعة. لن يعرض مرة أخرى وهو يفتح ملفات عائلتك.'])}</p>
     <p><code dir="ltr">${esc(token)}</code></p>` + tracking(lang), '/inscriptions');
}

export function trackingPage(lang: Language, recette: boolean, data?: { token: string; files: Followed[] }, error?: string,
  frame = bare(lang, recette)) {
  const enter = `<form class="panel" method="post" action="/inscriptions/suivi?lang=${lang}">
    ${input(lang, 'token', ['Code de suivi', 'رمز المتابعة'], 'required maxlength="22" autocomplete="off"')}
    ${button(lang, ['Afficher mes dossiers', 'عرض ملفاتي'])}</form>`;
  const files = data?.files.map((file) => {
    const history = list(file.events.map((event) => local(event.at) + ' · ' + label(lang, states, event.state) +
      (event.message ? ' · ' + esc(event.message) : '')));
    const reply = (content: string, kind: string, text: Text) =>
      `<form method="post" enctype="multipart/form-data" action="/inscriptions/suivi/dossier?lang=${lang}">
       ${hidden('token', data.token)}${hidden('applicationId', file.id)}${hidden('action', kind)}${content}${button(lang, text)}</form>`;
    const complement = file.state === 'needs-info'
      ? reply(area(lang, 'message', ['Votre réponse', 'ردكم'], 'maxlength="1000"') +
        file.documents.map((item) => upload(lang, item.code, esc(t(lang, [item.fr, item.ar])), false)).join(''),
      'reply', ['Envoyer le complément', 'إرسال الاستكمال']) : '';
    const withdraw = ['submitted', 'needs-info', 'waitlisted', 'accepted'].includes(file.state)
      ? reply('', 'withdraw', ['Retirer ce dossier', 'سحب هذا الملف']) : '';
    const revoke = (file.consented.includes('applicant') && !file.lapsed
      ? reply('', 'withdraw-consent', ['Retirer l’accord sur le numéro de la personne inscrite', 'سحب الموافقة على رقم المسجل']) : '') +
      (file.consented.includes('representative')
        ? reply('', 'withdraw-representative-consent', ['Retirer l’accord sur le numéro du représentant', 'سحب الموافقة على رقم الممثل'])
        : '');
    const lapsed = file.lapsed ? '<p>' + t(lang, ['Ce code ne prouve plus la représentation de cette personne. Elle agit depuis son compte, ou auprès de la structure.',
      'هذا الرمز لم يعد يثبت تمثيل هذا الشخص. يتصرف من حسابه أو لدى الهيكل.']) + '</p>' : '';
    return `<section class="panel"><h2>${esc(file.name)} · ${esc(t(lang, [file.offer.fr, file.offer.ar]))}</h2>
      <p><strong>${label(lang, states, file.state)}</strong></p>${file.lapsed?'':'<p>'+t(lang,['Référence du dossier','مرجع الملف'])+' : <bdi>'+esc(file.id)+'</bdi></p>'}${lapsed}${history}${file.lapsed ? '' : complement + withdraw}${revoke}${file.ticket&&!file.lapsed?'<form method="post" action="/inscriptions/suivi/billet?lang='+lang+'">'+hidden('token',data.token)+hidden('applicationId',file.id)+button(lang,['Voir le billet','عرض التذكرة'])+'</form>':''}</section>`;
  }).join('') ?? '';
  return frame(['Suivi des dossiers', 'متابعة الملفات'], notice(lang, error) + files + enter +
    '<p>' + link(lang, '/inscriptions', t(lang, ['Voir les inscriptions ouvertes', 'التسجيلات المفتوحة'])) + ' · '+link(lang,'/activities/claims',t(lang,['Compte existant : rattacher un dossier d’activité (Pro)','حساب موجود: ربط ملف نشاط (المحترف)']))+'</p>',
  '/inscriptions/suivi');
}

/* Staff and member pages */
// The criteria of a group, entered at its creation or changed later.
function groupCriteria(lang: Language, club: boolean, group: Record<string, unknown> = {}, conditions: string[] = []) {
  const value = (name: string) => group[name] === null || group[name] === undefined ? '' : ` value="${esc(String(group[name]))}"`;
  const bounded = (name: string, column: string, text: Text) =>
    input(lang, name, text, 'type="number" min="0" max="10000"' + value(column));
  const short = (name: string, column: string, text: Text) => input(lang, name, text, 'maxlength="80"' + value(column));
  const ageRules = [
    { id: 'mandatory', label: t(lang, ['Obligatoire', 'إلزامي']) },
    { id: 'indicative', label: t(lang, ['Indicatif, dérogation motivée possible', 'إرشادي مع إمكانية استثناء معلل']) },
  ];
  if (group.age_rule === 'indicative') ageRules.reverse();
  return bounded('minAge', 'min_age', ['Âge minimal', 'السن الأدنى']) +
    bounded('maxAge', 'max_age', ['Âge maximal', 'السن الأقصى']) +
    select(lang, 'ageRule', ['Portée du critère d’âge', 'إلزامية شرط السن'], ageRules) +
    bounded('capacity', 'capacity', ['Capacité', 'سعة الفوج']) +
    `<p><label class="check"><input type="checkbox" name="membersRequired" value="yes"${group.members_required ? ' checked' : ''}> ${
      t(lang, ['Réservé aux adhérents', 'خاص بالمنخرطين'])}</label></p>` +
    `<p><label class="check"><input type="checkbox" name="enrolmentRequired" value="yes"${group.enrolment_required ? ' checked' : ''}> ${
      t(lang, ['Inscription confirmée obligatoire', 'يشترط تسجيل مؤكد'])}</label></p>` +
    short('requiredCategory', 'required_category', ['Catégorie exigée', 'الصنف المشترط']) +
    short('requiredLevel', 'required_level', ['Niveau exigé', 'المستوى المشترط']) +
    `<label>${t(lang, ['Autres conditions exigées, une par ligne (5 au plus)', 'شروط أخرى، شرط في كل سطر (5 على الأكثر)'])}
      <textarea name="requiredConditions" rows="3">${esc(conditions.join('\n'))}</textarea></label>` +
    (club ? short('requiredDiscipline', 'required_discipline', ['Discipline du grade exigé', 'اختصاص الدرجة المشترطة']) +
      short('requiredGrade', 'required_grade', ['Grade exigé', 'الدرجة المشترطة']) : '');
}

const qualificationKinds: Record<string, Text> = {
  category: ['Catégorie', 'الصنف'], level: ['Niveau', 'المستوى'], condition: ['Condition', 'شرط'],
};
const unmetLabels: Record<string, Text> = {
  BIRTH_DATE_REQUIRED: ['date de naissance inconnue', 'تاريخ الميلاد غير معروف'],
  GROUP_AGE_MISMATCH: ['âge', 'السن'], MEMBERSHIP_REQUIRED: ['adhésion', 'الانخراط'], ENROLMENT_REQUIRED: ['inscription confirmée', 'تسجيل مؤكد'],
  GROUP_GRADE_REQUIRED: ['grade', 'الدرجة'],
  GROUP_CATEGORY_REQUIRED: ['catégorie', 'الصنف'], GROUP_LEVEL_REQUIRED: ['niveau', 'المستوى'],
  GROUP_CONDITION_REQUIRED: ['condition', 'شرط'],
};

const menu = (lang: Language, manage: boolean, decide: boolean, club: boolean) => list([
  link(lang, '/activities', t(lang, ['Sections et groupes', 'الفروع والأفواج'])),
  manage ? link(lang, '/activities/offers', t(lang, ['Campagnes d’inscription', 'حملات التسجيل'])) : '',
  decide ? link(lang, '/activities/applications', t(lang, ['Dossiers reçus', 'الملفات المستلمة'])) : '',
  manage && club ? link(lang, '/activities/grades', t(lang, ['Grades', 'الدرجات'])) : '',
  manage && club ? link(lang, '/activities/sport', t(lang, ['Configuration sportive', 'الضبط الرياضي'])) : '',
  link(lang, '/activities/mine', t(lang, ['Mes activités', 'نشاطاتي'])),
  link(lang, '/identity', t(lang, ['Mon dossier', 'ملفي'])),
].filter(Boolean));

const reference = (lang: Language, id: string) => ref(lang).replace('name="reference"', 'name="reference" id="' + id + '"');

const weekdayNames: Text[] = [['Dimanche', 'الأحد'], ['Lundi', 'الاثنين'], ['Mardi', 'الثلاثاء'], ['Mercredi', 'الأربعاء'],
  ['Jeudi', 'الخميس'], ['Vendredi', 'الجمعة'], ['Samedi', 'السبت']];

export function resourcesPage(lang: Language, recette: boolean, data: Data<typeof resourceDesk>, error?: string) {
  const back = '/activities/resources';
  const times = (id: string) => input(lang, 'startsAt', ['Début', 'البداية'], 'type="datetime-local" required id="start-' + id + '"') +
    input(lang, 'endsAt', ['Fin', 'النهاية'], 'type="datetime-local" required id="end-' + id + '"');
  const resources = list(data.resources.map((resource) => {
    const id = String(resource.id);
    const closures = data.closures.filter((row) => row.resource_id === id)
      .map((row) => local(row.starts_at) + ' – ' + local(row.ends_at) + ' · ' + esc(String(row.reference)));
    return '<bdi>' + esc(String(resource.label)) + '</bdi>' + list(closures) +
      '<details><summary>' + t(lang, ['Déclarer une indisponibilité', 'التصريح بعدم التوفر']) + '</summary>' +
      command(lang, 'resource.close', back, hidden('resourceId', id) + times(id) + reference(lang, 'close-' + id),
        ['Enregistrer', 'حفظ']) + '</details><details><summary>' + t(lang, ['Retirer du catalogue', 'سحب من القائمة']) +
      '</summary>' + command(lang, 'resource.archive', back, hidden('resourceId', id) + reference(lang, 'remove-' + id),
        ['Confirmer le retrait', 'تأكيد السحب']) + '</details>';
  }), empty(lang));
  const search = '<form class="panel" method="get" action="/activities/resources"><input type="hidden" name="lang" value="' +
    lang + '">' + times('free') + button(lang, ['Chercher les ressources libres', 'البحث عن الموارد الشاغرة']) + '</form>' +
    (data.free ? '<h3>' + t(lang, ['Libres sur ce créneau', 'الشاغرة في هذا التوقيت']) + '</h3>' +
      list(data.free.map((label) => '<bdi>' + esc(label) + '</bdi>'), empty(lang)) : '');
  return page(lang, ['Ressources du planning', 'موارد البرمجة'], sections(lang, notice(lang, error) +
    '<p>' + link(lang, '/activities', t(lang, ['Retour aux groupes', 'العودة إلى الأفواج'])) + '</p><p>' +
    t(lang, ['Une séance utilise la ressource lorsque son lieu porte exactement le même nom.',
      'تستعمل الحصة المورد عندما يحمل مكانها نفس الاسم بالضبط.']) + '</p>' + search + resources +
    command(lang, 'resource.create', back, input(lang, 'label', ['Nom de la ressource', 'اسم المورد'],
      'required maxlength="160"') + reference(lang, 'resource'), ['Ajouter au catalogue', 'إضافة إلى القائمة'])),
  recette, back);
}

export function batchPage(
  lang: Language, recette: boolean, data: Data<typeof batchDesk>,
  preview: { from: string; to: string; moved: string[]; refused: { name: string; code: string }[] } | undefined, error?: string,
) {
  const back = '/activities/batches';
  const groups = data.groups.map((group) => ({ id: String(group.id), label: group.section + ' · ' + group.label + ' · ' + group.season }));
  const chosen = (markup: string, value: string | undefined) =>
    value ? markup.replace('value="' + value + '"', 'value="' + value + '" selected') : markup;
  const choose = '<form class="panel" method="get" action="/activities/batches"><input type="hidden" name="lang" value="' + lang + '">' +
    chosen(select(lang, 'from', ['Groupe de départ', 'فوج الانطلاق'], groups), preview?.from) +
    chosen(select(lang, 'to', ['Groupe d’arrivée', 'فوج الوصول'], groups), preview?.to) +
    button(lang, ['Simuler le transfert', 'محاكاة التحويل']) + '</form>';
  const result = preview ? '<section class="panel"><h2>' + t(lang, ['Résultat simulé', 'نتيجة المحاكاة']) + '</h2><p>' +
    preview.moved.length + ' ' + t(lang, ['transférés', 'محولون']) + ' · ' + preview.refused.length + ' ' +
    t(lang, ['refusés', 'مرفوضون']) + '</p>' + list(preview.moved.map((name) => '<bdi>' + esc(name) + '</bdi>')) +
    list(preview.refused.map((item) => '<bdi>' + esc(item.name) + '</bdi>' + notice(lang, item.code))) +
    command(lang, 'batch.transfer', back, hidden('groupId', preview.from) + hidden('targetId', preview.to) +
      input(lang, 'runOn', ['Programmer au (vide : maintenant)', 'برمجة في (فارغ: الآن)'], 'type="date"') +
      reference(lang, 'batch'), ['Confirmer le transfert', 'تأكيد التحويل']) + '</section>' : '';
  const batches = list(data.batches.map((batch) => '<bdi>' + esc(String(batch.source)) + '</bdi> → <bdi>' +
    esc(String(batch.target)) + '</bdi> · <bdi dir="ltr">' + esc(String(batch.run_on)) + '</bdi> · ' + (batch.executed_at
    ? t(lang, ['exécuté', 'منفذ']) + ' · ' + Number(batch.moved) + ' / ' + (Number(batch.moved) + Number(batch.refused))
    : batch.failure ? '<strong>' + t(lang, ['non exécuté : droits ou groupes à revoir', 'لم ينفذ: راجعوا الصلاحيات أو الأفواج']) + '</strong>'
      : t(lang, ['programmé', 'مبرمج'])) + (batch.executed_at ? '' : command(lang, 'batch.cancel', back,
    hidden('batchId', String(batch.id)) + reference(lang, 'cancel-' + batch.id), ['Annuler', 'إلغاء']))), empty(lang));
  return page(lang, ['Transferts en lot', 'التحويل الجماعي'], sections(lang, notice(lang, error) + '<p>' +
    link(lang, '/activities', t(lang, ['Retour aux groupes', 'العودة إلى الأفواج'])) + '</p><p>' +
    t(lang, ['Chaque personne suit les règles ordinaires d’affectation ; une personne refusée reste dans son groupe.',
      'يخضع كل شخص لقواعد التعيين العادية، ومن يرفض يبقى في فوجه.']) + '</p>' + choose + result +
    heading(lang, ['Transferts préparés', 'التحويلات المبرمجة']) + batches), recette, back);
}

const task = (lang: Language, name: [string, string], content: string) =>
  content ? `<details class="task"><summary>${t(lang, name)}</summary>${content}</details>` : '';
const wanted = (lang: Language, content: string) => content ? heading(lang, ['Que voulez-vous faire ?', 'ماذا تريدون أن تفعلوا؟']) + content : '';

export function homePage(lang: Language, recette: boolean, data: Data<typeof activityHome>, error?: string) {
  const back = '/activities';
  const groups = list(data.groups.map((group) => {
    const name = esc(`${group.section} · ${group.label} · ${group.season}`);
    const open = group.archived_at ? name + ' (' + t(lang, ['archivé', 'مؤرشف']) + ')' : link(lang, '/activities/groups/' + group.id, name);
    return open + ' · ' + t(lang, ['effectif', 'العدد']) + ' ' + group.members + (group.capacity === null ? '' : '/' + group.capacity);
  }), empty(lang));
  const tasks = !data.actor.manage ? '' : task(lang, ['Créer une section (discipline ou domaine)', 'إنشاء فرع (اختصاص أو مجال)'],
    command(lang, 'section.create', back,
      input(lang, 'label', ['Nom de la section', 'اسم الفرع'], 'required maxlength="120"') +
      input(lang, 'discipline', ['Discipline ou domaine', 'الاختصاص'], 'maxlength="80"') + ref(lang),
      ['Créer la section', 'إنشاء الفرع'])) +
    task(lang, ['Ouvrir un groupe dans une section', 'فتح فوج داخل فرع'], data.sections.length ? command(lang, 'group.create', back,
      select(lang, 'sectionId', ['Section', 'الفرع'], data.sections.map((row) => ({ id: String(row.id), label: String(row.label) }))) +
      input(lang, 'label', ['Nom du groupe', 'اسم الفوج'], 'required maxlength="120"') +
      input(lang, 'season', ['Saison', 'الموسم'], 'required maxlength="40"') +
      input(lang, 'level', ['Niveau', 'المستوى'], 'maxlength="80"') +
      groupCriteria(lang, data.club) + ref(lang), ['Créer le groupe', 'إنشاء الفوج']) : '');
  return page(lang, ['Activités', 'النشاطات'], sections(lang, notice(lang, error) +
    menu(lang, data.actor.manage, data.actor.decide, data.club) + wanted(lang, tasks) + heading(lang, ['Groupes', 'الأفواج']) + groups),
  recette, back);
}

export function groupPage(lang: Language, recette: boolean, data: Data<typeof groupDetail>, error?: string) {
  const back = '/activities/groups/' + data.group.id;
  const manage = data.actor.manage && !data.group.archived_at;
  const others = data.groups.filter((group) => group.id !== data.group.id)
    .map((group) => ({ id: String(group.id), label: `${group.section} · ${group.label} · ${group.season}` }));
  const active = data.assignments.filter((item) => !item.ended_at);
  const roster = list(data.assignments.map((item) => {
    const line = esc(String(item.name)) + ' · ' + label(lang, states, item.role) + ' · ' + local(item.starts_at) +
      (item.ended_at ? ' – ' + local(item.ended_at) : '') +
      (!item.ended_at && data.unmet[String(item.person_id)]?.length
        ? ' · <strong>' + t(lang, ['Critères non remplis : ', 'شروط غير مستوفاة: ']) + data.unmet[String(item.person_id)]!
          .map((code) => label(lang, unmetLabels, code)).join(', ') + '</strong>' : '');
    if (!manage || item.ended_at) return line;
    const id = String(item.id);
    return line + `<details><summary>${t(lang, ['Modifier', 'تعديل'])} · ${esc(String(item.name))}</summary>` +
      command(lang, 'assignment.end', back, hidden('assignmentId', id) + reference(lang, 'end-' + id),
        ['Terminer l’affectation', 'إنهاء التعيين']) +
      (others.length ? command(lang, 'assignment.transfer', back, hidden('assignmentId', id) +
        select(lang, 'groupId', ['Nouveau groupe', 'الفوج الجديد'], others, undefined, 'to-' + id) +
        reference(lang, 'move-' + id), ['Transférer', 'تحويل']) : '') + '</details>';
  }), empty(lang));
  const assignForm = manage ? command(lang, 'assignment.start', back, hidden('groupId', String(data.group.id)) +
    select(lang, 'personId', ['Personne', 'الشخص'], data.persons) +
    select(lang, 'role', ['Rôle', 'الصفة'], ['member', 'coach'].map((role) => ({ id: role, label: t(lang, states[role]!) }))) +
    (data.group.age_rule === 'indicative'
      ? input(lang, 'derogationReference', ['Motif de dérogation d’âge (si nécessaire)', 'سبب استثناء السن (عند الحاجة)'], 'maxlength="120"')
      : '') +
    reference(lang, 'assign'), ['Affecter au groupe', 'تعيين في الفوج']) +
    `<details><summary>${t(lang, ['Enregistrer une date de naissance', 'تسجيل تاريخ ميلاد'])}</summary>` +
    command(lang, 'person.birth-date', back, select(lang, 'personId', ['Personne', 'الشخص'], data.persons, undefined, 'birth-person') +
      input(lang, 'birthDate', ['Date de naissance', 'تاريخ الميلاد'], 'type="date" required') + reference(lang, 'birth'),
    ['Enregistrer la date', 'حفظ التاريخ']) + '</details>' : '';
  const criteria = manage ? `<details><summary>${t(lang, ['Modifier le groupe et ses critères', 'تعديل الفوج وشروطه'])}</summary>` +
    command(lang, 'group.update', back, hidden('groupId', String(data.group.id)) +
      input(lang, 'label', ['Nom du groupe', 'اسم الفوج'], `required maxlength="120" value="${esc(String(data.group.label))}"`) +
      input(lang, 'level', ['Niveau', 'المستوى'], `maxlength="80" value="${esc(String(data.group.level ?? ''))}"`) +
      groupCriteria(lang, data.club, data.group, data.conditions) + reference(lang, 'criteria'),
    ['Enregistrer les critères', 'حفظ الشروط']) + '</details>' : '';
  const qualifications = manage ? heading(lang, ['Vérifications des personnes', 'إثباتات الأشخاص']) +
    list(data.qualifications.map((item) => esc(String(item.name)) + ' · ' + label(lang, qualificationKinds, item.kind) + ' · ' +
      esc(String(item.label)) + (item.valid_until ? ' · ' + dateLine(String(item.valid_until)) : '') +
      `<details><summary>${t(lang, ['Retirer', 'سحب'])} · ${esc(String(item.name))} · ${esc(String(item.label))}</summary>` +
      command(lang, 'qualification.withdraw', back, hidden('qualificationId', String(item.id)) + reference(lang, 'q-' + item.id),
        ['Confirmer le retrait', 'تأكيد السحب']) + '</details>'), empty(lang)) +
    command(lang, 'qualification.record', back, select(lang, 'personId', ['Personne', 'الشخص'], data.persons, undefined, 'qualified') +
      select(lang, 'kind', ['Nature', 'طبيعة الإثبات'],
        Object.entries(qualificationKinds).map(([id, text]) => ({ id, label: t(lang, text) }))) +
      input(lang, 'label', ['Intitulé exact exigé par le groupe', 'التسمية المطابقة لشرط الفوج'], 'required maxlength="80"') +
      input(lang, 'validUntil', ['Valable jusqu’au (facultatif)', 'صالح إلى غاية (اختياري)'], 'type="date"') +
      reference(lang, 'qualify'), ['Enregistrer la vérification', 'حفظ التحقق']) : '';
  const sessions = list(data.sessions.map((session) => {
    const id = String(session.id);
    const eligibleCampaigns=data.campaigns.filter(o=>String(o.starts_on)<=String(session.civil_start)&&String(o.ends_on)>=String(session.civil_end));
    const binding=manage&&data.campaignBinding&&!session.offer_id&&!Number(session.recorded)&&eligibleCampaigns.length?
      `<details><summary>${t(lang,['Rattacher une campagne à cette séance','ربط حملة بهذه الحصة'])}</summary>`+
      command(lang,'session.offer',back,hidden('sessionId',id)+select(lang,'offerId',['Campagne avec E-billets','حملة بالتذاكر الإلكترونية'],
        eligibleCampaigns.map(o=>({id:String(o.id),label:String(lang==='ar'?o.title_ar:o.title_fr)})),undefined,'campaign-'+id)+
        reference(lang,'campaign-'+id),['Confirmer le rattachement définitif','تأكيد الربط النهائي'])+'</details>':'';
    const line = local(session.starts_at) + ' – ' + local(session.ends_at) + ' · ' + esc(String(session.place)) +
      (session.cancelled_at ? ' · ' + t(lang, ['Annulée', 'ملغاة']) : '') +
      (Number(session.recorded) ? ` · ${t(lang, ['présents', 'الحاضرون'])} ${session.present}/${session.recorded}` : '')+
      (session.offer_id?' · '+t(lang,['Campagne : ','الحملة: '])+title(lang,session):'');
    if (session.cancelled_at) return line;
    if (!session.started) {
      const replace = manage && data.advancedPlanning ? `<details><summary>${t(lang, ['Remplacer l’encadrant · Pro',
        'تعويض المؤطر · المحترف'])}</summary>` + command(lang, 'session.substitute', back, hidden('sessionId', id) +
        select(lang, 'personId', ['Remplaçant', 'المعوض'], data.persons.map((item) => ({ id: String(item.id),
          label: String(item.label) })), undefined, 'substitute-' + id) + reference(lang, 'substitute-' + id),
        ['Enregistrer le remplacement', 'حفظ التعويض']) + '</details>' : '';
      return line + binding + replace + (manage ? `<details><summary>${t(lang, ['Annuler cette séance', 'إلغاء الحصة'])}</summary>` +
        command(lang, 'session.cancel', back, hidden('sessionId', id) + reference(lang, 'cancel-' + id),
          ['Confirmer l’annulation', 'تأكيد الإلغاء']) + '</details>' : '');
    }
    const assigned = data.assignments.filter((item) => item.role === 'member' && String(item.starts_at) <= String(session.starts_at) &&
      (!item.ended_at || String(item.ended_at) >= String(session.starts_at)));
    const present=session.offer_id?[...new Map([...data.campaignParticipants.filter(p=>p.offer_id===session.offer_id),
      ...data.attendance.filter(p=>p.session_id===id)].map(p=>[p.person_id,p])).values()]:assigned;
    const choices = present.map((item) => {
      const current = data.attendance.find((row) => row.session_id === id && row.person_id === item.person_id)?.status;
      const name = 'status_' + item.person_id;
      return `<div class="field"><label for="${name}_${id}">${esc(String(item.name))}</label><select id="${name}_${id}" name="${name}">
        ${session.offer_id&&!current?'<option value="">'+t(lang,['Non pointé','لم يسجل'])+'</option>':''}
        ${['present', 'absent', 'excused'].map((value) => `<option value="${value}"${value === current ? ' selected' : ''}>${t(lang, states[value]!)}</option>`).join('')}
        </select></div>`;
    });
    const batches=Array.from({length:Math.ceil(choices.length/500)},(_,i)=>choices.slice(i*500,(i+1)*500).join(''));
    const shown = data.publisher ? '<p>' + link(lang, '/communication/agenda?source=' + id,
      t(lang, ['Afficher sur le site', 'إظهار في الموقع'])) + '</p>' : '';
    return line + shown + binding + ((data.actor.manage || data.coach || data.substituting.includes(id)) && present.length ? `<details><summary>${t(lang, ['Faire l’appel', 'تسجيل الحضور'])} · ${local(session.starts_at)}</summary>` +
      batches.map(batch=>command(lang, 'attendance.record', back, hidden('sessionId', id) + batch, ['Enregistrer les présences', 'حفظ الحضور'])).join('') +
      '</details>' : '');
  }), empty(lang));
  const plan = manage ? command(lang, 'session.plan', back, hidden('groupId', String(data.group.id)) +
    input(lang, 'startsAt', ['Début', 'البداية'], 'type="datetime-local" required') +
    input(lang, 'endsAt', ['Fin', 'النهاية'], 'type="datetime-local" required') +
    input(lang, 'place', ['Lieu', 'المكان'], 'required maxlength="160"') +
    input(lang, 'weeks', ['Nombre de semaines (répétition)', 'عدد الأسابيع'], 'type="number" min="1" max="52" value="1" required') +
    reference(lang, 'plan'), ['Planifier', 'برمجة']) : '';
  const advancedPlan = manage && data.advancedPlanning ? `<details><summary>${t(lang, ['Planification avancée · Pro','الجدولة المتقدمة · المحترف'])}</summary>` +
    `<p>${t(lang, ['Toute la série est refusée en cas de chevauchement du groupe, du lieu (nom exact) ou d’un encadrant affecté.',
      'ترفض السلسلة كاملة عند تداخل الفوج أو المكان (الاسم المطابق) أو أحد المؤطرين المعينين.'])}</p>` +
    command(lang, 'session.plan-advanced', back, hidden('groupId', String(data.group.id)) +
      input(lang, 'startsAt', ['Début de la première séance', 'بداية الحصة الأولى'], 'type="datetime-local" required id="advanced-start"') +
      input(lang, 'endsAt', ['Fin de la première séance', 'نهاية الحصة الأولى'], 'type="datetime-local" required id="advanced-end"') +
      input(lang, 'place', ['Lieu', 'المكان'], 'required maxlength="160" id="advanced-place"') +
      input(lang, 'occurrences', ['Nombre de séances', 'عدد الحصص'], 'type="number" min="1" max="52" value="1" required id="advanced-count"') +
      input(lang, 'intervalDays', ['Intervalle en jours', 'الفاصل بالأيام'], 'type="number" min="1" max="90" value="7" required id="advanced-interval"') +
      '<fieldset><legend>' + t(lang, ['Jours de la semaine (remplacent l’intervalle)', 'أيام الأسبوع (تعوض الفاصل)']) + '</legend>' +
      weekdayNames.map((name, day) => `<label class="check"><input type="checkbox" name="weekday_${day}" value="yes"> ${t(lang, name)}</label>`).join('') +
      '</fieldset><label>' + t(lang, ['Dates exclues (AAAA-MM-JJ, une par ligne)', 'تواريخ مستثناة (سطر لكل تاريخ)']) +
      '<textarea name="skip" rows="3"></textarea></label>' +
      reference(lang, 'advanced-plan'), ['Planifier et contrôler les conflits', 'البرمجة والتحقق من التعارض']) +
    '<p>' + link(lang, '/activities/resources', t(lang, ['Ressources, indisponibilités et créneaux libres',
      'الموارد وفترات عدم التوفر والأوقات الشاغرة'])) + '</p></details>' :
    manage && data.edition === 'essentiel' ? `<details><summary>🔒 Pro · ${t(lang,['Planification avancée','الجدولة المتقدمة'])}</summary>
      <p>${t(lang,['Vérifiez les chevauchements des séances avant de créer une série. La répétition hebdomadaire reste disponible gratuitement.',
        'تحققوا من تداخل الحصص قبل إنشاء سلسلة. يظل التكرار الأسبوعي متاحاً مجاناً.'])}</p></details>` : '';
  const archive = manage ? `<details><summary>${t(lang, ['Archiver le groupe', 'أرشفة الفوج'])}</summary>` +
    command(lang, 'group.archive', back, hidden('groupId', String(data.group.id)) + reference(lang, 'archive'),
      ['Confirmer l’archivage', 'تأكيد الأرشفة']) + '</details>' : '';
  const tasks = task(lang, ['Ajouter une personne au groupe', 'إضافة شخص إلى الفوج'], assignForm) +
    task(lang, ['Planifier des séances', 'برمجة الحصص'], plan + advancedPlan) + task(lang, ['Vérifier une condition d’une personne', 'التحقق من شرط لشخص'], qualifications) +
    criteria + archive;
  return page(lang, [esc(`Groupe ${data.group.label}`), esc(`فوج ${data.group.label}`)], sections(lang, notice(lang, error) +
    '<p>' + link(lang, '/activities', t(lang, ['Retour aux groupes', 'العودة إلى الأفواج'])) + '</p>' +
    '<p>' + esc(`${data.group.section} · ${data.group.season}`) + ' · ' + t(lang, ['effectif', 'العدد']) + ' ' +
    active.filter((item) => item.role === 'member').length + (data.group.capacity === null ? '' : '/' + data.group.capacity) + '</p>' +
    wanted(lang, tasks) + heading(lang, ['Affectations et historique', 'التعيينات والسجل']) + roster +
    heading(lang, ['Planning et présences', 'البرنامج والحضور']) + sessions), recette, back);
}

const pieceCategories: Record<string, [string, string]> = {
  identity: ['Identité', 'الهوية'], medical: ['Médical', 'طبي'], authorization: ['Autorisation', 'ترخيص'], other: ['Autre', 'أخرى'],
};

function offerRows(lang: Language, prefix: 'question' | 'piece', from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, offset) => {
    const row = from + offset;
    const name = prefix === 'question' ? [`Question ${row}`, `السؤال ${row}`] : [`Pièce ${row}`, `الوثيقة ${row}`];
    const kinds: [string, string, string][] = prefix === 'question'
      ? [['text', 'Texte', 'نص'], ['date', 'Date', 'تاريخ'], ['number', 'Nombre', 'عدد']]
      : Object.entries(pieceCategories).map(([id, text]) => [id, text[0], text[1]]);
    return `<fieldset><legend>${t(lang, [name[0]!, name[1]!])}</legend>` +
      input(lang, `${prefix}_fr_${row}`, ['Intitulé en français', 'التسمية بالفرنسية'], `maxlength="160" id="${prefix}-fr-${row}"`) +
      input(lang, `${prefix}_ar_${row}`, ['Intitulé en arabe', 'التسمية بالعربية'], `maxlength="160" dir="rtl" id="${prefix}-ar-${row}"`) +
      select(lang, `${prefix}_${prefix === 'question' ? 'type' : 'category'}_${row}`,
        prefix === 'question' ? ['Réponse attendue', 'نوع الإجابة'] : ['Nature de la pièce', 'طبيعة الوثيقة'],
        kinds.map(([id, fr, ar]) => ({ id, label: t(lang, [fr, ar]) }))) +
      check(lang, `${prefix}_required_${row}`, ['Obligatoire', 'إلزامي']) + '</fieldset>';
  }).join('');
}

export function offersAdminPage(lang: Language, recette: boolean, data: Data<typeof offerAdmin>, error?: string, suggestion = '') {
  const back = '/activities/offers';
  const offers = list(data.offers.map((offer) => {
    const id = String(offer.id);
    const next = offer.state === 'draft' && (data.activityRegistration || offer.kind === 'membership') ? ['offer.publish', 'Publier', 'نشر'] as const
      : offer.state === 'published' ? ['offer.close', 'Fermer', 'غلق'] as const : undefined;
    return `${title(lang, offer)} · ${label(lang, kinds, offer.kind)} · ${label(lang, states, offer.state)} · ` +
      `${dateLine(String(offer.opens_on))} – ${dateLine(String(offer.closes_on))} · ${t(lang, ['dossiers', 'الملفات'])} ${offer.applications}` +
      (offer.audience_kind === 'invited' && offer.state === 'published' && data.activityRegistration
        ? ' · ' + link(lang, '/inscriptions/' + id, t(lang, ['Lien de la campagne à transmettre', 'رابط الحملة للإرسال'])) : '') +
      (data.publisher && offer.state !== 'draft' && offer.kind !== 'membership'
        ? ' · ' + link(lang, '/communication/agenda?source=' + id, t(lang, ['Afficher sur le site', 'إظهار في الموقع'])) : '') +
      (next ? command(lang, next[0], back, hidden('offerId', id) + reference(lang, 'state-' + id), [next[1], next[2]]) : '');
  }), empty(lang));
  const choices = Object.entries(kinds).filter(([kind]) => kind === 'membership' || data.activityRegistration && (data.club || kind !== 'grade-exam'))
    .map(([id, text]) => ({ id, label: t(lang, text) }));
  const create = command(lang, 'offer.create', back,
    select(lang, 'kind', ['Type', 'النوع'], choices) +
    input(lang, 'titleFr', ['Titre en français', 'العنوان بالفرنسية'], 'required maxlength="160"') +
    input(lang, 'titleAr', ['Titre en arabe', 'العنوان بالعربية'], 'required maxlength="160" dir="rtl"') +
    input(lang, 'opensOn', ['Ouverture', 'تاريخ الفتح'], 'type="date" required') +
    input(lang, 'closesOn', ['Clôture', 'تاريخ الغلق'], 'type="date" required') +
    select(lang, 'groupId', ['Groupe rejoint à la confirmation', 'الفوج عند التأكيد'],
      data.activityRegistration ? data.groups.map((group) => ({ id: String(group.id),
        label: `${group.section} · ${group.label} · ${group.season}` })) : [],
      ['Aucun', 'بدون']) +
    number(lang, 'capacity', ['Nombre de places', 'عدد الأماكن']) +
    number(lang, 'minAge', ['Âge minimal', 'السن الأدنى']) + number(lang, 'maxAge', ['Âge maximal', 'السن الأقصى']) +
    check(lang, 'renewal', ['Renouvellement (campagne d’adhésion uniquement)', 'التجديد (لحملات الانخراط فقط)']) +
    check(lang, 'membersOnly', ['Réservé aux adhérents', 'خاص بالمنخرطين']) +
    (data.activityRegistration ? `<details><summary>${t(lang, ['Public de la campagne d’activité', 'جمهور حملة النشاط'])}</summary>` +
      select(lang, 'audienceKind', ['Restriction', 'القيد'], [
        { id: 'external', label: t(lang, ['Personnes extérieures', 'غير المنخرطين']) },
        { id: 'invited', label: t(lang, ['Sur invitation', 'بدعوة']) },
        { id: 'section', label: t(lang, ['Section', 'فرع']) },
        { id: 'group', label: t(lang, ['Groupe', 'فوج']) },
        { id: 'category', label: t(lang, ['Catégorie', 'فئة']) },
      ], ['Aucune autre restriction', 'دون قيد إضافي']) +
      select(lang, 'audienceSection', ['Section admise', 'الفرع المقبول'],
        data.sections.map((section) => ({ id: String(section.id), label: String(section.label) })), ['Aucune', 'بدون']) +
      select(lang, 'audienceGroup', ['Groupe admis', 'الفوج المقبول'],
        data.groups.map((group) => ({ id: String(group.id), label: `${group.section} · ${group.label}` })), ['Aucun', 'بدون']) +
      input(lang, 'audienceCategory', ['Libellé de la catégorie vérifiée', 'تسمية الفئة المتحقق منها'], 'maxlength="80"') +
      input(lang, 'audienceCode', ['Code à partager avec les invités (16 caractères ou plus)', 'رمز لمشاركته مع المدعوين (16 حرفاً على الأقل)'],
        'minlength="16" maxlength="80" autocomplete="off" dir="ltr"') + '</details>' : '') +
    check(lang, 'feeRequired', ['Frais à justifier avant confirmation', 'إثبات دفع الرسوم قبل التأكيد']) +
    `<details><summary>${t(lang, ['Questions à poser au candidat (facultatif)', 'أسئلة تطرح على المترشح (اختياري)'])}</summary>` +
      offerRows(lang, 'question', 1, 8) + '</details>' +
    `<details><summary>${t(lang, ['Pièces à joindre (facultatif, 5 au maximum)', 'وثائق ترفق (اختياري، 5 على الأكثر)'])}</summary>` +
      offerRows(lang, 'piece', 1, 5) + '</details>' +
    reference(lang, 'create'), ['Enregistrer le brouillon', 'حفظ المسودة']);
  return page(lang, ['Campagnes d’inscription', 'حملات التسجيل'], notice(lang, error) +
    menu(lang, true, false, data.club) + '<p>'+link(lang,'/cards/tickets',t(lang,['E-billets','التذاكر الإلكترونية']))+'</p>' +
    steps(lang, [['Préparer le brouillon', 'إعداد المسودة'], ['Publier', 'النشر'], ['Examiner les dossiers', 'دراسة الملفات'], ['Fermer', 'الغلق']]
      .map((name) => name[lang === 'ar' ? 1 : 0]!), 0) +
    wanted(lang, task(lang, ['Préparer une nouvelle campagne', 'إعداد حملة جديدة'], create)) + suggestion + heading(lang, ['Campagnes', 'الحملات']) + offers, recette, back);
}

export function queuePage(lang: Language, recette: boolean, data: Data<typeof applicationQueue>, error?: string) {
  const rules = list(data.rules.map((rule) => label(lang, pieceCategories, rule.category) + ' · ' + Number(rule.days) + ' ' +
    t(lang, ['jours', 'يوما']) + ' · ' + esc(String(rule.reference))),
  t(lang, ['Aucune durée de conservation n’est définie pour cette installation.', 'لم تحدد مدة حفظ لهذا التنصيب.']));
  const setRule = data.manage ? command(lang, 'retention.set', '/activities/applications',
    select(lang, 'category', ['Catégorie de pièce', 'صنف الوثيقة'],
      Object.entries(pieceCategories).map(([id, text]) => ({ id, label: t(lang, text) }))) +
    number(lang, 'days', ['Durée en jours après refus ou retrait (vide : aucune)',
      'المدة بالأيام بعد الرفض أو السحب (فارغ: بدون)']) +
    reference(lang, 'retention'), ['Enregistrer la règle', 'حفظ القاعدة']) : '';
  const retention = heading(lang, ['Conservation des pièces', 'حفظ الوثائق']) + rules + setRule +
    (data.rules.length ? list(data.due.map((file) => link(lang, '/activities/applications/' + file.id,
      esc(String(file.applicant_name))) + ' · ' + label(lang, states, file.state) + ' · ' + local(file.closed_at)), empty(lang)) : '');
  const altered = data.altered ? '<p role="alert">' + t(lang, ['Pièces dont le contenu ne correspond plus à l’empreinte : ',
    'وثائق لم يعد محتواها يطابق البصمة: ']) + data.altered + '</p>' : '';
  const items = list(data.files.map((file) => link(lang, '/activities/applications/' + file.id,
    esc(String(file.applicant_name)) + ' · ' + title(lang, file)) + ' · ' + label(lang, states, file.state) + ' · ' +
    local(file.submitted_at)), empty(lang));
  return page(lang, ['Dossiers reçus', 'الملفات المستلمة'], sections(lang, notice(lang, error) +
    '<p>' + link(lang, '/activities', t(lang, ['Retour aux activités', 'العودة إلى النشاطات'])) + ' · '+link(lang,'/cards/tickets',t(lang,['E-billets','التذاكر الإلكترونية']))+'</p>' + altered + items +
    retention),
  recette, '/activities/applications');
}

export function applicationPage(
  lang: Language, recette: boolean, data: Data<typeof applicationDetail>, error?: string,
  invitation?: { accountId: string; invitation: string },
) {
  const file = data.file;
  const id = String(file.id);
  const back = '/activities/applications/' + id;
  const facts = list([
    t(lang, ['Naissance', 'تاريخ الميلاد']) + ' · ' + dateLine(String(file.birth_date)),
    file.representative_name ? t(lang, ['Représentant déclaré (à vérifier)', 'الممثل المصرح به (يجب التحقق)']) + ' · ' +
      esc(`${file.representative_name} · ${file.representative_relation}`) : '',
    `<bdi dir="ltr">${esc(String(file.email))}</bdi>` + (file.phone ? ` · <bdi dir="ltr">${esc(String(file.phone))}</bdi>` : ''),
    ...data.fields.filter((item) => data.answers[item.code])
      .map((item) => esc(t(lang, [item.fr, item.ar])) + ' : ' + esc(data.answers[item.code]!)),
    file.payment_reference ? t(lang, ['Justificatif de paiement déclaré', 'مرجع الدفع المصرح به']) + ' · ' + esc(String(file.payment_reference)) : '',
  ].filter(Boolean));
  const documents = list(data.documents.map((document) => {
    const piece = data.pieces.find((item) => item.code === document.code);
    const name = esc(piece ? t(lang, [piece.fr, piece.ar]) : String(document.code));
    return (document.purged_at ? name + ' · ' + t(lang, ['Contenu purgé', 'تم حذف المحتوى'])
      : `<a href="/activities/documents/${document.id}">${name}</a>`) + ' · ' +
      `<bdi dir="ltr">${esc(String(document.mime))} · ${Math.ceil(Number(document.size) / 1024)} KiB · ${local(document.uploaded_at)}</bdi>`;
  }), empty(lang));
  const history = list(data.events.map((event) => local(event.occurred_at) + ' · ' + label(lang, states, event.state) +
    (event.message ? ' · ' + esc(String(event.message)) : '')));
  const hiddenId = hidden('applicationId', id);
  const message = (suffix: string) => area(lang, 'message', ['Message au demandeur', 'رسالة إلى صاحب الطلب'],
    `required maxlength="1000" id="message-${suffix}"`);
  const persons = file.person_id || file.renewal ? data.persons : [{ id: 'new', label: t(lang, ['Créer une nouvelle fiche', 'إنشاء بطاقة جديدة']) }, ...data.persons];
  const awaitingDecision = ['submitted', 'needs-info', 'waitlisted'].includes(String(file.state));
  const decisions = data.canProcess && awaitingDecision
    ? heading(lang, ['Accepter', 'قبول']) + command(lang, 'application.accept', back, hiddenId +
      select(lang, 'personId', ['Rattacher à la fiche', 'ربط بالبطاقة'], persons) +
      input(lang, 'distinctReference', ['Vérification d’homonymie (si une fiche semblable existe)',
        'التحقق من تشابه الأسماء (عند وجود بطاقة مشابهة)'], 'maxlength="120"') + reference(lang, 'accept'),
    ['Accepter le dossier', 'قبول الملف']) +
    heading(lang, ['Demander un complément', 'طلب استكمال']) +
    command(lang, 'application.request-info', back, hiddenId + message('info'), ['Envoyer la demande', 'إرسال الطلب']) +
    heading(lang, ['Liste d’attente', 'قائمة الانتظار']) +
    command(lang, 'application.waitlist', back, hiddenId + reference(lang, 'wait'), ['Placer en liste d’attente', 'وضع في قائمة الانتظار'])
    : '';
  const reject = awaitingDecision
    ? heading(lang, ['Refuser', 'رفض']) +
      command(lang, 'application.reject', back, hiddenId + message('reject') + reference(lang, 'reject'), ['Refuser le dossier', 'رفض الملف'])
    : '';
  const release = file.state === 'accepted'
    ? heading(lang, ['Annuler l’acceptation', 'إلغاء القبول']) +
      command(lang, 'application.reject', back, hiddenId + message('release') + reference(lang, 'release'),
        ['Refuser le dossier et libérer la place', 'رفض الملف وتحرير المكان'])
    : '';
  const minor = ageOn(String(file.birth_date), civilToday()) < civilMajority;
  const verification = !data.canProcess || !minor || !['submitted', 'needs-info', 'waitlisted'].includes(String(file.state)) ? ''
    : heading(lang, ['Représentation du mineur', 'تمثيل القاصر']) + (file.representation_verified_at
      ? '<p>' + t(lang, ['Vérifiée', 'تم التحقق']) + ' · ' + local(file.representation_verified_at) + '</p>'
      : command(lang, 'application.verify-representation', back, hiddenId +
        input(lang, 'representationReference', ['Preuve de représentation', 'إثبات التمثيل'], 'required maxlength="120"') +
        input(lang, 'authorizationReference', ['Autorisation parentale ou du représentant', 'ترخيص الولي أو الممثل'],
          'required maxlength="120"'), ['Enregistrer la vérification', 'حفظ التحقق']));
  const claims=data.claims.length?heading(lang,['Demandes de rattachement','طلبات الربط'])+list(data.claims.map(claim=>{
    const pending=claim.state==='pending';
    const claimId=String(claim.id);
    return esc(String(claim.name))+' · '+t(lang,['Demandeur : ','الطالب: '])+esc(String(claim.requester_name))+' · '+label(lang,claimStates,claim.state)+
      (claim.reference?' · '+esc(String(claim.reference)):'')+
      (pending&&data.canProcess&&awaitingDecision&&!file.person_id?
        command(lang,'application.claim.approve',back,hiddenId+hidden('claimId',claimId)+
          input(lang,'distinctReference',['Vérification d’homonymie si nécessaire','التحقق من تشابه الأسماء عند الحاجة'],'maxlength="120"')+
          reference(lang,'claim-'+claimId),['Confirmer la concordance et rattacher','تأكيد المطابقة والربط']):'')+
      (pending?command(lang,'application.claim.reject',back,hiddenId+hidden('claimId',claimId)+reference(lang,'reject-claim-'+claimId),
        ['Refuser le rattachement','رفض الربط']):'');
  })): '';
  const purge = ['rejected', 'withdrawn'].includes(String(file.state)) && data.documents.some((item) => !item.purged_at)
    ? `<details><summary>${t(lang, ['Purger les pièces', 'حذف محتوى الوثائق'])}</summary>` +
      command(lang, 'application.purge-documents', back, hiddenId + select(lang, 'scope', ['Pièces visées', 'الوثائق المعنية'],
        [{ id: 'due', label: t(lang, ['Pièces échues seulement', 'المنتهية مدتها فقط']) },
          { id: 'all', label: t(lang, ['Toutes les pièces et les numéros du dossier', 'كل الوثائق وأرقام الملف']) }]) +
        reference(lang, 'purge'), ['Confirmer la purge définitive', 'تأكيد الحذف النهائي']) + '</details>' : '';
  const numbers = !data.identifiers.length ? '' : heading(lang, ['Numéros d’identification nationaux', 'أرقام التعريف الوطني']) +
    list(data.identifiers.map((item) => t(lang, item.subject === 'applicant' ? ['Demandeur', 'صاحب الطلب']
      : ['Représentant', 'الممثل']) + ' · <bdi>' + (item.masked || '•') + '</bdi>' + (item.holder ? ' · ' +
      t(lang, ['Déjà porté par la fiche : ', 'مسجل في بطاقة: ']) + esc(item.holder) : '')), empty(lang));
  const proof = Boolean(file.fee_required) || file.kind === 'membership' && data.club;
  const confirm = data.canProcess && file.state === 'accepted'
    ? heading(lang, ['Confirmer', 'تأكيد']) +
      (file.kind === 'membership' ? '<p>' + t(lang, ['La confirmation crée l’adhésion : indiquez la décision de l’organe compétent.',
        'التأكيد ينشئ الانخراط: اذكر قرار الجهاز المختص.']) + '</p>' : '') +
      (proof ? '<p>' + t(lang, ['La confirmation exige un montant constaté et entièrement rapproché par les finances.',
        'يشترط التأكيد إثبات المبلغ ومطابقة تسديده كاملا من طرف المالية.']) + '</p>' : '') +
      command(lang, 'application.confirm', back, hiddenId +
        reference(lang, 'confirm'), ['Confirmer l’inscription', 'تأكيد التسجيل'])
    : '';
  const inviteBanner = invitation
    ? `<section class="panel" role="status"><p>${t(lang, [
      'Code d’invitation nominatif (affiché une seule fois, valable 1 heure, ne confère aucune adhésion) : ',
      'رمز الدعوة الاسمي (يعرض مرة واحدة، صالح لساعة واحدة ولا يمنح أي عضوية): '])}<code>${esc(invitation.invitation)}</code></p>` +
      `<p>${link(lang, '/identity/enrol', t(lang, ['Page d’activation du compte', 'صفحة تفعيل الحساب']))}</p></section>`
    : '';
  const participantAccess = file.kind !== 'membership' && file.person_id && ['accepted', 'confirmed'].includes(String(file.state))
    ? heading(lang, ['Accès espace participant', 'دخول فضاء المشارك']) + inviteBanner + (minor
      ? '<p>' + t(lang, [
        'Personne mineure : aucun compte individuel direct n’est ouvert ; l’accès au dossier et au billet passe par le compte du représentant légal habilité.',
        'شخص قاصر: لا يفتح له حساب فردي مباشر؛ يتم الوصول إلى الملف والتذكرة عبر حساب الممثل الشرعي المؤهل.']) + '</p>'
      : data.participantAccount === 'active'
        ? '<p>' + t(lang, ['Compte individuel actif sur la fiche unique.', 'الحساب الفردي نشط على البطاقة الموحدة.']) + '</p>'
        : data.participantAccount === 'unavailable'
        ? '<p>' + t(lang, ['Compte existant non réinvitable depuis ce dossier. Utilisez la procédure d’identité autorisée.', 'الحساب موجود ولا يمكن إعادة دعوته من هذا الملف. استخدموا إجراء الهوية المصرح به.']) + '</p>'
        : data.canProcess && data.canInvite
          ? '<p>' + t(lang, [
            data.participantAccount === 'pending'
              ? 'Une invitation est déjà en attente pour cette fiche. Vous pouvez réémettre un code temporaire.'
              : 'Inviter ce participant à activer un compte individuel sur sa fiche unique, sans créer d’adhésion.',
            data.participantAccount === 'pending'
              ? 'توجد دعوة قيد الانتظار لهذه البطاقة. يمكن إعادة إصدار رمز مؤقت.'
              : 'دعوة هذا المشارك لتفعيل حساب فردي على بطاقته الموحدة دون إنشاء عضوية.']) + '</p>' +
            action(lang, back + '/invite',
              (data.participantAccount === 'none'
                ? field(lang, 'email', ['Adresse courriel du compte', 'البريد الإلكتروني للحساب'],
                  `type="email" required maxlength="254" dir="ltr" value="${esc(String(file.email))}"`)
                : '') +
              reference(lang, 'invite-participant') +
              button(lang, data.participantAccount === 'pending'
                ? ['Réémettre l’invitation', 'إعادة إصدار الدعوة']
                : ['Inviter le participant', 'دعوة المشارك']))
          : '<p>' + t(lang, [
            data.participantAccount === 'pending' ? 'Invitation de compte en attente d’activation.' : 'Aucun compte individuel ouvert.',
            data.participantAccount === 'pending' ? 'دعوة الحساب في انتظار التفعيل.' : 'لا يوجد حساب فردي مفتوح.']) + '</p>')
    : '';
  return page(lang, [esc(String(file.applicant_name)), esc(String(file.applicant_name))], sections(lang, notice(lang, error) +
    '<p>' + link(lang, '/activities/applications', t(lang, ['Retour aux dossiers', 'العودة إلى الملفات'])) + '</p>' +
    `<p>${title(lang, file)} · <strong>${label(lang, states, file.state)}</strong></p>` + facts +
    numbers + heading(lang, ['Pièces', 'الوثائق']) + documents + purge + heading(lang, ['Historique', 'السجل']) + history + verification +
    claims + decisions + reject + confirm + participantAccess + release + (file.kind !== 'membership' ? '<p>' + link(lang, '/activities/attestations/' + file.id,
      t(lang, ['Attestations délivrées', 'الشهادات المسلّمة'])) + '</p>' : '')),
  recette, back);
}

export function gradesPage(lang: Language, recette: boolean, data: Data<typeof gradeAdmin>, error?: string) {
  const back = '/activities/grades';
  const grades = list(data.grades.map((grade) => esc(`${grade.name} · ${grade.discipline} · ${grade.grade} · ${grade.authority}`) +
    ' · ' + dateLine(String(grade.awarded_on)) + (grade.withdrawn_at ? ' · ' + t(lang, ['Retiré', 'مسحوبة'])
      : `<details><summary>${t(lang, ['Retirer', 'سحب'])} · ${esc(String(grade.name))}</summary>` +
        command(lang, 'grade.withdraw', back, hidden('gradeId', String(grade.id)) + reference(lang, 'w-' + grade.id),
          ['Confirmer le retrait', 'تأكيد السحب']) + '</details>')), empty(lang));
  const record = command(lang, 'grade.record', back, select(lang, 'personId', ['Titulaire', 'صاحب الدرجة'], data.persons) +
    input(lang, 'discipline', ['Discipline', 'الاختصاص'], 'required maxlength="80"') +
    input(lang, 'grade', ['Grade', 'الدرجة'], 'required maxlength="80"') +
    input(lang, 'awardedOn', ['Date d’attribution', 'تاريخ المنح'], 'type="date" required') +
    input(lang, 'authority', ['Autorité ayant attribué le grade', 'الجهة المانحة'], 'required maxlength="160"') + ref(lang),
  ['Enregistrer le grade', 'تسجيل الدرجة']);
  return page(lang, ['Grades', 'الدرجات'], notice(lang, error) + menu(lang, true, false, true) +
    '<p>' + link(lang,'/activities/sport/examens',t(lang,['Examens de grade','امتحانات الدرجات'])) + '</p><p>' +
    t(lang, ['Un examen réussi n’attribue pas un grade : enregistrez la décision de l’autorité habilitée.',
      'النجاح في الامتحان لا يمنح الدرجة: سجل قرار الجهة المؤهلة.']) + '</p>' + grades + record, recette, back);
}

export function claimsPage(lang:Language,recette:boolean,data:Data<typeof claimDesk>,error?:string,success=false){
  const path='/activities/claims';
  const form=data.available&&data.people.length?'<p>'+t(lang,
    ['Indiquez la référence et le code de suivi de votre dossier public. La demande sera contrôlée par un responsable indépendant ; elle ne vaut ni acceptation ni adhésion.',
     'أدخل مرجع الملف العام ورمز متابعته. يتحقق مسؤول مستقل من الطلب ولا يعد ذلك قبولا أو انخراطا.'])+'</p>'+
    action(lang,path,select(lang,'personId',['Personne concernée','المعني'],data.people.map(p=>({id:p.id,label:p.name})))+
      input(lang,'applicationId',['Référence du dossier','مرجع الملف'],'required maxlength="36" autocomplete="off" dir="ltr"')+
      input(lang,'token',['Code de suivi','رمز المتابعة'],'required maxlength="22" autocomplete="off" dir="ltr"')+
      button(lang,['Demander le rattachement','طلب الربط'])):
    '<p>'+t(lang,data.available?['Une fiche avec date de naissance vérifiée par la structure est nécessaire.','يلزم وجود بطاقة بتاريخ ميلاد تحقق منه الهيكل.']:
      ['Nouvelles demandes réservées à Pro ; historique conservé.','الطلبات الجديدة مخصصة للنسخة الاحترافية والسجل محفوظ.'])+'</p>';
  const history=list(data.claims.map(c=>esc(data.people.find(p=>p.id===c.person_id)?.name??'')+' · <bdi>'+esc(c.application_id)+'</bdi> · '+label(lang,claimStates,c.state)+' · '+local(c.requested_at)),empty(lang));
  return page(lang,['Rattacher un dossier public','ربط ملف عام'],notice(lang,error)+(success?'<p role="status">'+t(lang,
    ['Demande enregistrée ou dossier déjà rattaché.','تم تسجيل الطلب أو سبق ربط الملف.'])+'</p>':'')+
    '<p>'+link(lang,'/activities/mine',t(lang,['Mes activités','نشاطاتي']))+'</p>'+form+heading(lang,['Mes demandes','طلباتي'])+history,recette,path);
}

export function minePage(lang: Language, recette: boolean, data: Data<typeof myActivities>, error?: string, sport=false) {
  const sessionName=(session:Record<string,unknown>)=>session.title_fr?title(lang,session):esc(String(session.label));
  const cancelled=(value:unknown)=>value?' · '+t(lang,['Annulée','ملغاة']):'';
  const content = data.map((person) => `<section class="panel"><h2>${esc(person.name)}</h2>` +
    list(person.groups.map((group) => esc(`${group.section} · ${group.label} · ${group.season}`) + ' · ' +
      label(lang, states, group.role) + (group.role === 'coach' && person.id === data[0]?.id
      ? ' · ' + link(lang, '/activities/groups/' + group.id, t(lang, ['Faire l’appel', 'تسجيل الحضور'])) : '')), empty(lang)) +
    (person.applications.length?'<h3>'+t(lang,['Mes inscriptions aux activités','تسجيلاتي في النشاطات'])+'</h3>'+
      list(person.applications.map(a=>title(lang,a)+' · '+label(lang,kinds,a.kind)+' · '+label(lang,states,a.state)+
        ' · <bdi>'+esc(String(a.id))+'</bdi>'+
        (a.starts_on&&a.state==='confirmed'?' · '+day(lang,String(a.starts_on))+' – '+day(lang,String(a.ends_on))+
          ' · '+esc(String(a[lang==='ar'?'venue_ar':'venue_fr']))+' · '+esc(String(a[lang==='ar'?'formula_ar':'formula_fr'])): '')+
        cancelled(a.cancelled_at))):'')+
    (person.sessions.length ? '<h3>' + t(lang, ['Prochaines séances (20 au maximum)', 'الحصص القادمة (20 على الأكثر)']) + '</h3>' +
      list(person.sessions.map(session=>local(session.starts_at)+' – '+local(session.ends_at)+' · '+sessionName(session)+' · '+esc(String(session.place))+
        cancelled(session.cancelled_at||session.event_cancelled_at))) : '') +
    (person.recorded ? `<p>${t(lang, ['Présences', 'الحضور'])} · ${person.present}/${person.recorded}</p>` : '') +
    (person.attendance.length?'<h3>'+t(lang,['Derniers pointages (100 au maximum)','آخر سجلات الحضور (100 على الأكثر)'])+'</h3>'+
      list(person.attendance.map(a=>local(a.starts_at)+' · '+sessionName(a)+' · '+esc(String(a.place))+' · '+label(lang,states,a.status)+cancelled(a.cancelled_at||a.event_cancelled_at))):'')+
    (person.entries.length?'<h3>'+t(lang,['Dernières entrées événementielles (100 au maximum)','آخر عمليات الدخول للفعاليات (100 على الأكثر)'])+'</h3>'+
      list(person.entries.map(e=>local(e.entered_at)+' · '+title(lang,e)+cancelled(e.cancelled_at))):'')+
    (person.grades.length ? '<h3>' + t(lang, ['Grades', 'الدرجات']) + '</h3>' + list(person.grades.map((grade) =>
      esc(`${grade.discipline} · ${grade.grade} · ${grade.authority}`) + ' · ' + dateLine(String(grade.awarded_on)))) : '') +
    '</section>').join('');
  return page(lang, ['Mes activités', 'نشاطاتي'], notice(lang, error) +
    '<p>'+t(lang,['Programme et historique personnels, y compris les 200 derniers dossiers d’activités. L’affichage ne vaut pas autorisation d’accès ; le billet, le règlement et les droits sont contrôlés au moment de l’entrée.',
      'البرنامج والسجل الشخصيان، بما في ذلك آخر 200 ملف نشاط. لا يعد العرض إذنا بالدخول؛ يتم التحقق من التذكرة والدفع والحقوق عند الدخول.'])+'</p>'+
    '<p>' + link(lang, '/identity', t(lang, ['Retour à mon dossier', 'العودة إلى ملفي'])) + ' · '+link(lang,'/cards/tickets/mine',t(lang,['Mes billets','تذاكري']))+' · '+link(lang,'/activities/claims',t(lang,['Rattacher un dossier public','ربط ملف عام']))+' · '+
      link(lang,'/finance/mine',t(lang,['Mes reçus','وصولاتي']))+' · '+
      link(lang,'/activities/attestations/mine',t(lang,['Mes attestations','شهاداتي']))+
      (sport?' · '+link(lang,'/activities/sport/dossiers/mine',t(lang,['Mes dossiers sportifs','ملفاتي الرياضية'])):'')+'</p>' + content,
  recette, '/activities/mine');
}
