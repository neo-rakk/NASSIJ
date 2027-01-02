import { sections, emptyState, table } from '../../../../packages/ui/src/kit.ts';
import { esc, field, notice, page, t } from '../view.ts';
import { card } from '../../../../packages/ui/src/kit.ts';
import type { Language, Text } from '../view.ts';
import type { Suspicion } from './civil.ts';
import type { identifierRegister, Identified, myIdentifiers, Policy } from './nin.ts';
import { ninPurposeLabels, ninPurposes } from './processing.ts';
import type { NinPurpose } from './processing.ts';
import type { personalView, reviewQueue } from './families.ts';
import type { DirectoryItem, DirectoryStatus, DuplicateVerdict, MemberDossier } from './directory.ts';

const states: Record<string, Text> = {
  submitted: ['Soumise', 'تم الإرسال'], 'needs-info': ['Complément demandé', 'مطلوب استكمال'],
  approved: ['Approuvée', 'تمت الموافقة'], applied: ['Appliquée', 'تم التنفيذ'], rejected: ['Refusée', 'مرفوضة'],
};
export const button = (lang: Language, label: Text) => '<button>' + t(lang, label) + '</button>';
export const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
export const action = (lang: Language, route: string, content: string) =>
  `<form class="panel" method="post" action="${route}?lang=${lang}">${content}</form>`;
export const dateLine = (value: string) => '<bdi dir="ltr">' + esc(value) + '</bdi>';
export const ref = (lang: Language) => field(lang, 'reference', ['Référence de la preuve (PV, facture, reçu…)', 'مرجع الإثبات (محضر، فاتورة، وصل…)'], 'required maxlength="120"');
const otp = (lang: Language) =>
  field(lang, 'otp', ['Code de l’application d’authentification', 'رمز تطبيق المصادقة'],
    'required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"');
export const select = (
  lang: Language, name: string, label: Text, options: { id: string; label: string }[], blank?: Text, anchor = name,
) => `<div class="field"><label for="${anchor}">${t(lang, label)}</label><select id="${anchor}" name="${name}">
    ${blank ? `<option value="">${t(lang, blank)}</option>` : ''}
    ${options.map((option) => `<option value="${esc(option.id)}">${esc(option.label)}</option>`).join('')}</select></div>`;

export function enrolPage(lang: Language, recette: boolean, code?: string, started?: { invitation: string; setupKey: string }) {
  const route = '/identity/enrol';
  const content = started
    ? `<p>${t(lang, ['Saisissez cette clé dans votre application d’authentification.', 'أدخل هذا المفتاح في تطبيق المصادقة.'])}</p>
       <p><code dir="ltr">${esc(started.setupKey)}</code></p>` +
      action(lang, route + '/complete', hidden('invitation', started.invitation) +
        field(lang, 'password', ['Nouveau mot de passe (15 caractères minimum)', 'كلمة المرور الجديدة (15 حرفًا على الأقل)'],
          'type="password" required minlength="15" maxlength="128" autocomplete="new-password"') + otp(lang) +
        button(lang, ['Activer mon compte', 'تفعيل حسابي']))
    : action(lang, route + '/start',
      field(lang, 'invitation', ['Code d’invitation', 'رمز الدعوة'], 'type="password" required maxlength="43" autocomplete="off"') +
      button(lang, ['Poursuivre', 'متابعة']));
  return page(lang, ['Activation du compte', 'تفعيل الحساب'], notice(lang, code) + content, recette, route);
}

export function memberPage(lang: Language, recette: boolean, data: Awaited<ReturnType<typeof personalView>>,
  permissions: { review: boolean; manage: boolean; archive: boolean; activities: boolean; finance: boolean; site: boolean; messages: boolean }, error?: string) {
  const enrolments = data.memberships.map((item) =>
    `<li>${dateLine(item.effective_from)}${item.ended_at ? ' – ' + dateLine(item.ended_at) : ''}</li>`).join('');
  const represented = data.members.filter((person) => person.canRepresent);
  const household = (members: typeof data.members) =>
    members.map((item) => `<li>${esc(item.name)} · ${esc(item.family)}</li>`).join('');
  const requests = data.requests.map((item) => {
    const details = `<li>${t(lang, states[item.state] ?? ['État inconnu', 'حالة غير معروفة'])} · ${dateLine(item.submitted_at)}`;
    return details + (item.state === 'needs-info' && item.canResubmit
      ? action(lang, '/identity/family', hidden('action', 'resubmit') + hidden('requestId', item.id) +
        ref(lang) + button(lang, ['Soumettre le complément', 'إرسال الاستكمال'])) : '') + '</li>';
  }).join('');
  const links = [
    `<a href="/dashboard?lang=${lang}">${t(lang, ['Tableau de bord', 'لوحة المتابعة'])}</a>`,
    `<a href="/governance?lang=${lang}">${t(lang, ['Gouvernance : mon espace', 'الحوكمة: فضائي'])}</a>`,
    `<a href="/family?lang=${lang}">${t(lang, ['Espace famille', 'فضاء الأسرة'])}</a>`,
    `<a href="/activities/mine?lang=${lang}">${t(lang, ['Mes activités', 'نشاطاتي'])}</a>`,
    `<a href="/finance/mine?lang=${lang}">${t(lang, ['Mes créances', 'ديوني'])}</a>`,
    permissions.finance ? `<a href="/finance?lang=${lang}">${t(lang, ['Finances', 'المالية'])}</a>` : '',
    permissions.activities ? `<a href="/activities?lang=${lang}">${t(lang, ['Activités et inscriptions', 'النشاطات والتسجيلات'])}</a>` : '',
    permissions.activities ? `<a href="/configuration?lang=${lang}">${t(lang, ['Configuration', 'الإعدادات'])}</a>` : '',
    `<a href="/notifications?lang=${lang}">${t(lang, ['Mes messages', 'رسائلي'])}</a>`,
    permissions.messages ? `<a href="/communication/messages?lang=${lang}">${t(lang, ['Messages et contacts', 'الرسائل والاتصالات'])}</a>` : '',
    permissions.site ? `<a href="/communication?lang=${lang}">${t(lang, ['Site public et publications', 'الموقع العمومي والمنشورات'])}</a>` : '',
    permissions.review ? `<a href="/identity/review?lang=${lang}">${t(lang, ['Demandes à examiner', 'طلبات للمراجعة'])}</a>` : '',
    `<a href="/identity/identifiers?lang=${lang}">${t(lang, ['Numéro d’identification national', 'رقم التعريف الوطني'])}</a>`,
    permissions.manage ? `<a href="/identity/management?lang=${lang}">${t(lang, ['Gestion des dossiers', 'إدارة الملفات'])}</a>` : '',
  ].filter(Boolean).map((link) => '<li>' + link + '</li>').join('');
  const choices = data.person ? [{ id: data.person.id, label: data.person.name }, ...represented.map((person) =>
    ({ id: person.id, label: person.name }))] : [];
  const linked = Boolean(data.family || represented.length);
  const form = choices.length && (linked || data.eligible.length)
    ? action(lang, '/identity/family', hidden('action', 'submit') +
      select(lang, 'personId', ['Personne concernée', 'الشخص المعني'], choices) +
      select(lang, 'targetFamilyId', ['Famille demandée', 'الأسرة المطلوبة'], data.eligible,
        linked ? ['Quitter la famille actuelle', 'مغادرة الأسرة الحالية'] : undefined) +
      ref(lang) + button(lang, ['Demander le changement', 'طلب التغيير'])) : '';
  const block = (title: Text, content: string) => content ? card(t(lang, title), content) : '';
  const family = data.family ? '<p>' + t(lang, ['Famille', 'الأسرة']) + ' · ' + esc(data.family.label) + '</p>' : '';
  const consulted = data.members.filter((person) => person.canConsult);
  return page(lang, ['Mon dossier', 'ملفي'], notice(lang, error) +
    (data.person ? '<p><bdi>' + esc(data.person.name) + '</bdi></p>' : '') + '<div class="nj-grid">' +
    block(['Accès', 'الوصول'], links ? '<ul>' + links + '</ul>' : '') +
    block(['Données personnelles', 'البيانات الشخصية'],
      '<p>' + t(lang, ['Téléchargez vos données d’identité et d’adhésion, sans les données des autres personnes.',
        'نزّلوا بيانات هويتكم وعضويتكم دون بيانات الأشخاص الآخرين.']) + '</p>' +
      '<p><a href="/api/v1/identity/me/export">' + t(lang, ['Exporter mon identité (JSON)', 'تصدير بيانات هويتي (JSON)']) + '</a></p>' +
      '<p>' + t(lang, ['Pour les autres données, pièces ou demandes de rectification, contactez votre organisation.',
        'لبقية البيانات أو الوثائق أو طلبات التصحيح، اتصلوا بهيئتكم.']) + '</p>') +
    block(['Adhésions', 'العضويات'], enrolments ? '<ul>' + enrolments + '</ul>' : '') +
    block(['Famille', 'الأسرة'], family + (represented.length ? '<h3>' + t(lang, ['Dossiers représentés', 'الملفات الممثلة']) +
      '</h3><ul>' + household(represented) + '</ul>' : '')) +
    block(['Consultation autorisée', 'الاطلاع المصرح به'], consulted.length ? '<ul>' + household(consulted) + '</ul>' : '') +
    block(['Suivi des demandes', 'متابعة الطلبات'], requests ? '<ol>' + requests + '</ol>' : '') + '</div>' + form +
    (permissions.archive ? action(lang, '/api/v1/identity/archive', button(lang, ['Exporter les archives', 'تصدير الأرشيف'])) : '') +
    action(lang, '/logout', button(lang, ['Se déconnecter', 'تسجيل الخروج'])), recette, '/identity');
}

export function reviewPage(lang: Language, recette: boolean, queue: Awaited<ReturnType<typeof reviewQueue>>, error?: string) {
  const fields = queue.map((item) => {
    const options = [
      item.state === 'submitted' && item.representationValid ? ['approve', t(lang, ['Approuver', 'موافقة'])] : undefined,
      item.state !== 'needs-info' ? ['request-info', t(lang, ['Demander un complément', 'طلب استكمال'])] : undefined,
      item.state === 'approved' && !item.reviewRequired ? ['apply', t(lang, ['Appliquer', 'تنفيذ'])] : undefined,
      ['reject', t(lang, ['Refuser', 'رفض'])],
    ].filter((item): item is string[] => !!item);
    return `<li><h2>${esc(item.name)}</h2><p>${t(lang, states[item.state] ?? ['État inconnu', 'حالة غير معروفة'])}
      · ${esc(item.from_name ?? '∅')} → ${esc(item.to_name ?? '∅')} · ${dateLine(item.submitted_at)}</p>
      <p>${t(lang, ['Référence de la demande', 'مرجع الطلب'])} · ${esc(item.reason_ref)}</p>
      ${item.reviewRequired ? '<p>' + t(lang, ['La décision doit être réexaminée.', 'القرار يحتاج إلى إعادة دراسة.']) + '</p>' : ''}
      ${!item.representationValid ? '<p>' + t(lang, ['Les habilitations du demandeur ne permettent plus de traiter la demande.', 'لم تعد صلاحيات مقدم الطلب تسمح بمعالجته.']) + '</p>' : ''}
      ${item.effective_at ? '<p>' + dateLine(item.effective_at) + ' UTC</p>' : ''}
      ${action(lang, '/identity/review', hidden('requestId', item.id) +
        select(lang, 'decision-' + item.id, ['Décision', 'القرار'], options.map(([id, label]) => ({ id: id!, label: label! }))) +
        (item.state === 'submitted' ? field(lang, 'effectiveAt', ['Date d’effet UTC pour une approbation', 'وقت سريان الموافقة بالتوقيت العالمي'],
          'type="datetime-local"') : '') + ref(lang) + button(lang, ['Enregistrer', 'حفظ']))}</li>`;
  }).join('');
  const back = `<p><a href="/identity?lang=${lang}">${t(lang, ['Mon dossier', 'ملفي'])}</a></p>`;
  return page(lang, ['Demandes à examiner', 'طلبات للمراجعة'], back + notice(lang, error) +
    (fields ? '<ol>' + fields + '</ol>' : '<p>' + t(lang, ['Aucune demande dans votre périmètre.', 'لا توجد طلبات ضمن نطاق صلاحياتك.']) + '</p>'),
  recette, '/identity/review');
}

// Two records that may be one person: a manager who is concerned by neither decides. Nothing is merged.
function duplicates(lang: Language, suspected: Suspicion[]) {
  if (!suspected.length) return '';
  const born = (value: string | null) => value ? dateLine(value)
    : t(lang, ['naissance inconnue', 'تاريخ الميلاد غير معروف']);
  const forms = suspected.map((pair, index) => action(lang, '/identity/management', hidden('action', 'identity.match') +
    hidden('personId', pair.first.id) + hidden('otherPersonId', pair.second.id) +
    `<p>${esc(pair.first.name)} · ${born(pair.first.birthDate)}<br>${esc(pair.second.name)} · ${born(pair.second.birthDate)}</p>` +
    select(lang, 'verdict', ['Conclusion', 'الخلاصة'], [
      { id: 'distinct', label: t(lang, ['Deux personnes différentes', 'شخصان مختلفان']) },
      { id: 'same', label: t(lang, ['La même personne', 'الشخص نفسه']) },
    ], undefined, 'verdict-' + index) +
    ref(lang).replace('name="reference"', `name="reference" id="match-${index}"`) +
    button(lang, ['Enregistrer la conclusion', 'حفظ الخلاصة']))).join('');
  return '<h2>' + t(lang, ['Doublons possibles', 'بطاقات قد تكون مكررة']) + '</h2>' + forms;
}

export type RegisterLine = { name: string; effective_from: string; ended_at: string | null; total: number };
export type DirectoryPageData = {
  canOpenDossier: boolean;
  items: DirectoryItem[];
  total: number;
  page: number;
  pageSize: number;
  q: string;
  status: DirectoryStatus;
};

const membershipStatusLabel: Record<DirectoryItem['membershipStatus'], Text> = {
  active: ['Actif', 'نشط'],
  ended: ['Clôturée', 'منتهية'],
  none: ['Sans adhésion', 'دون عضوية'],
};

function memberRegister(lang: Language, lines: RegisterLine[], directory?: DirectoryPageData) {
  const filterForm = directory
    ? `<form class="panel" method="get" action="/identity/management">` +
      hidden('lang', lang) +
      field(lang, 'q', ['Rechercher un nom', 'البحث عن اسم'], `maxlength="100" value="${esc(directory.q)}"`) +
      select(lang, 'status', ['Statut d’adhésion', 'حالة العضوية'], [
        { id: 'all', label: t(lang, ['Tous les statuts', 'كل الحالات']) },
        { id: 'active', label: t(lang, ['Adhésion active', 'عضوية نشطة']) },
        { id: 'ended', label: t(lang, ['Adhésion clôturée', 'عضوية منتهية']) },
        { id: 'non-member', label: t(lang, ['Sans adhésion', 'دون عضوية']) },
      ], undefined, 'dir-status').replace(`value="${directory.status}"`, `value="${directory.status}" selected`) +
      button(lang, ['Filtrer', 'تصفية']) + '</form>'
    : '';
  if (directory) {
    const pages = Math.max(1, Math.ceil(directory.total / directory.pageSize));
    const nav = pages > 1
      ? '<p>' +
        (directory.page > 1
          ? `<a href="/identity/management?lang=${lang}&q=${encodeURIComponent(directory.q)}&status=${directory.status}&page=${directory.page - 1}">${t(lang, ['Page précédente', 'الصفحة السابقة'])}</a> · `
          : '') +
        `${directory.page} / ${pages}` +
        (directory.page < pages
          ? ` · <a href="/identity/management?lang=${lang}&q=${encodeURIComponent(directory.q)}&status=${directory.status}&page=${directory.page + 1}">${t(lang, ['Page suivante', 'الصفحة التالية'])}</a>`
          : '') + '</p>'
      : '';
    return '<h2>' + t(lang, ['Registre des adhésions et dossiers', 'سجل العضويات والملفات']) + '</h2>' + filterForm + (directory.items.length
      ? table(t(lang, ['Dossiers', 'الملفات']),
        [
          t(lang, ['Personne', 'الشخص']),
          t(lang, ['Statut', 'الحالة']),
          t(lang, ['Depuis le', 'منذ']),
          t(lang, ['Terminée le', 'انتهت في']),
          t(lang, ['Pièces', 'الوثائق']),
          t(lang, ['Dossier', 'الملف']),
        ],
        directory.items.map((item) => [
          '<bdi>' + esc(item.name) + '</bdi>',
          t(lang, membershipStatusLabel[item.membershipStatus]),
          item.effectiveFrom ? dateLine(item.effectiveFrom) : '—',
          item.endedAt ? dateLine(item.endedAt) : '—',
          item.documentsCount === null ? '—' : String(item.documentsCount),
          directory.canOpenDossier ? `<a href="/identity/member/${encodeURIComponent(item.id)}?lang=${lang}">${t(lang, ['Consulter', 'عرض'])}</a>` : '—',
        ])) + nav
      : emptyState(t(lang, ['Aucun dossier ne correspond à ces critères.', 'لا يوجد ملف يطابق هذه المعايير.'])));
  }
  const total = Number(lines[0]?.total ?? 0);
  return '<h2>' + t(lang, ['Registre des adhésions', 'سجل العضويات']) + '</h2>' + (lines.length
    ? table(t(lang, ['Adhésions', 'العضويات']),
      [t(lang, ['Personne', 'الشخص']), t(lang, ['Depuis le', 'منذ']), t(lang, ['Terminée le', 'انتهت في'])],
      lines.map((item) => ['<bdi>' + esc(item.name) + '</bdi>', dateLine(String(item.effective_from).slice(0, 10)),
        item.ended_at ? dateLine(String(item.ended_at).slice(0, 10)) : '—'])) +
      (total > lines.length ? '<p>' + t(lang, [`${lines.length} affichées sur ${total}.`, `يظهر ${lines.length} من ${total}.`]) + '</p>' : '')
    : emptyState(t(lang, ['Aucune adhésion enregistrée.', 'لا توجد عضويات مسجلة.'])));
}

function verdictsBlock(lang: Language, verdicts: DuplicateVerdict[]) {
  if (!verdicts.length) return '';
  return '<h2>' + t(lang, ['Vérifications de doublons enregistrées', 'قرارات التحقق من التكرار المسجلة']) + '</h2>' +
    table(t(lang, ['Verdicts d’homonymie', 'قرارات التشابه']),
      [
        t(lang, ['Fiche A', 'البطاقة أ']),
        t(lang, ['Fiche B', 'البطاقة ب']),
        t(lang, ['Conclusion', 'الخلاصة']),
        t(lang, ['Preuve', 'الإثبات']),
        t(lang, ['Date', 'التاريخ']),
      ],
      verdicts.map((v) => [
        '<bdi>' + esc(v.personAName) + '</bdi>',
        '<bdi>' + esc(v.personBName) + '</bdi>',
        t(lang, v.verdict === 'same' ? ['Même personne', 'الشخص نفسه'] : ['Personnes distinctes', 'شخصان مختلفان']),
        esc(v.reference),
        dateLine(v.decidedAt),
      ]));
}

export function managementPage(lang: Language, recette: boolean, people: { id: string; name: string }[],
  permission: { people: boolean; membership: boolean; family: boolean }, suspected: Suspicion[], error?: string,
  invite?: string, register?: RegisterLine[], directory?: DirectoryPageData, verdicts: DuplicateVerdict[] = []) {
  const selection = people.map((person) => ({ id: person.id, label: person.name }));
  const body = `<p><a href="/identity?lang=${lang}">${t(lang, ['Mon dossier', 'ملفي'])}</a></p>` + notice(lang, error) +
    (invite ? `<p>${t(lang, ['Invitation à transmettre par un canal privé.', 'أرسل الدعوة عبر قناة خاصة.'])} <code dir="ltr">${esc(invite)}</code></p>` : '') +
    (register || directory ? memberRegister(lang, register ?? [], directory) : '') +
    (permission.people ? '<h2>' + t(lang, ['Nouveau dossier', 'ملف جديد']) + '</h2>' + action(lang, '/identity/management', hidden('action', 'person.create') +
      field(lang, 'name', ['Nom du dossier', 'اسم الملف'], 'required maxlength="120"') +
      field(lang, 'distinctReference', ['Vérification d’homonymie (si une fiche porte déjà ce nom)',
        'التحقق من تشابه الأسماء (إذا وجدت بطاقة بالاسم نفسه)'], 'maxlength="120" id="create-distinct"') +
      ref(lang) + button(lang, ['Créer le dossier', 'إنشاء الملف'])) : '') +
    (permission.people && selection.length ? '<h2>' + t(lang, ['Inviter à créer un compte', 'دعوة لإنشاء حساب']) + '</h2>' + action(lang, '/identity/management', hidden('action', 'account.invite') +
      select(lang, 'invite-personId', ['Personne à inviter', 'الشخص المدعو'], selection) +
      field(lang, 'email', ['Adresse électronique', 'البريد الإلكتروني'], 'type="email" required') +
      ref(lang) + button(lang, ['Créer l’invitation', 'إنشاء دعوة'])) : '') +
    (permission.membership && selection.length ? '<h2>' + t(lang, ['Adhésions', 'العضويات']) + '</h2>' + action(lang, '/identity/management',
      select(lang, 'action', ['Opération d’adhésion', 'عملية العضوية'], [
        { id: 'membership.admit', label: t(lang, ['Enregistrer une adhésion', 'تسجيل عضوية']) },
        { id: 'membership.end', label: t(lang, ['Clore une adhésion', 'إنهاء عضوية']) },
      ]) + select(lang, 'membership-personId', ['Personne adhérente', 'الشخص العضو'], selection) +
      ref(lang) + button(lang, ['Enregistrer', 'حفظ'])) : '') +
    (permission.family ? '<h2>' + t(lang, ['Espace familial', 'مساحة الأسرة']) + '</h2>' + action(lang, '/identity/management', hidden('action', 'family.create') +
      field(lang, 'name', ['Nom de la famille', 'اسم الأسرة'], 'required maxlength="120"') +
      ref(lang) + button(lang, ['Créer l’espace familial', 'إنشاء مساحة الأسرة'])) : '') +
    duplicates(lang, suspected) +
    verdictsBlock(lang, verdicts);
  return page(lang, ['Gestion des dossiers', 'إدارة الملفات'], sections(lang, body), recette, '/identity/management');
}

export function memberDossierPage(lang: Language, recette: boolean, dossier: MemberDossier) {
  const backLink = `<p><a href="/identity/management?lang=${lang}">${t(lang, ['Retour au registre des dossiers', 'العودة إلى سجل الملفات'])}</a></p>`;
  const summary = card(
    esc(dossier.person.name),
    `<p>${t(lang, ['Compte individuel :', 'الحساب الفردي:'])} ${t(lang, dossier.person.hasAccount
      ? (dossier.person.accountDisabled ? ['Désactivé', 'معطل'] : ['Actif', 'نشط'])
      : ['Aucun compte', 'دون حساب'])}` +
    (dossier.person.birthDate ? ` · ${t(lang, ['Né(e) le', 'تاريخ الميلاد'])} ${dateLine(dossier.person.birthDate)}` : '') + '</p>',
  );
  const memberships = '<h2>' + t(lang, ['Historique des adhésions', 'سجل العضويات']) + '</h2>' + (dossier.memberships.length
    ? table(t(lang, ['Adhésions', 'العضويات']),
      [t(lang, ['Depuis le', 'منذ']), t(lang, ['Terminée le', 'انتهت في']), t(lang, ['Référence', 'المرجع'])],
      dossier.memberships.map((m) => [dateLine(m.effectiveFrom), m.endedAt ? dateLine(m.endedAt) : '—', esc(m.reference)]))
    : emptyState(t(lang, ['Aucune adhésion enregistrée.', 'لا توجد عضويات مسجلة.'])));
  const applications = '<h2>' + t(lang, ['Dossiers d’inscription', 'ملفات التسجيل']) + '</h2>' + (dossier.applications.length
    ? table(t(lang, ['Inscriptions', 'التسجيلات']),
      [t(lang, ['Offre', 'العرض']), t(lang, ['Statut', 'الحالة']), t(lang, ['Déposé le', 'تاريخ الإيداع']), t(lang, ['Référence', 'المرجع'])],
      dossier.applications.map((a) => [esc(a.offerTitle), esc(a.state), dateLine(a.submittedAt), esc(a.decisionReference ?? '—')]))
    : emptyState(t(lang, ['Aucun dossier d’inscription rattaché.', 'لا يوجد ملف تسجيل مرتبط.'])));
  const docs = '<h2>' + t(lang, ['Pièces justificatives rattachées', 'الوثائق الثبوتية المرتبطة']) + '</h2>' + (dossier.documents.length
    ? table(t(lang, ['Pièces', 'الوثائق']),
      [t(lang, ['Code', 'الرمز']), t(lang, ['Format', 'الصيغة']), t(lang, ['Déposée le', 'تاريخ الإيداع']), t(lang, ['État', 'الحالة'])],
      dossier.documents.map((d) => [
        esc(d.code),
        `<code dir="ltr">${esc(d.mime)}</code>`,
        dateLine(d.uploadedAt),
        d.purgedAt ? t(lang, ['Purgée le ', 'تم حذفها في ']) + dateLine(d.purgedAt) : t(lang, ['Conservée', 'محفوظة']),
      ]))
    : emptyState(t(lang, ['Aucune pièce rattachée à ce dossier.', 'لا توجد وثيقة مرتبطة بهذا الملف.'])));
  const dupSection = '<h2>' + t(lang, ['Homonymies et doublons', 'تشابه الأسماء والتكرار']) + '</h2>' +
    (dossier.verdicts.length
      ? table(t(lang, ['Décisions enregistrées', 'القرارات المسجلة']),
        [t(lang, ['Autre fiche', 'البطاقة الأخرى']), t(lang, ['Conclusion', 'الخلاصة']), t(lang, ['Référence', 'المرجع']), t(lang, ['Date', 'التاريخ'])],
        dossier.verdicts.map((v) => [
          '<bdi>' + esc(v.otherName) + '</bdi>',
          t(lang, v.verdict === 'same' ? ['Même personne', 'الشخص نفسه'] : ['Personnes distinctes', 'شخصان مختلفان']),
          esc(v.reference),
          dateLine(v.decidedAt),
        ]))
      : emptyState(t(lang, ['Aucune vérification d’homonymie enregistrée.', 'لا يوجد قرار تحقق من التشابه.']))) +
    (dossier.suspected.length
      ? '<p>' + t(lang, ['Doublons possibles en attente de vérification :', 'تكرارات محتملة قيد التحقق:']) + ' ' +
        dossier.suspected.map((s) => esc(s.otherName)).join(', ') + '</p>'
      : '');
  return page(lang, ['Dossier de la personne', 'ملف الشخص'],
    sections(lang, backLink + summary + memberships + (dossier.canReadRegistration ? applications + docs : '') + dupSection),
    recette, `/identity/member/${dossier.person.id}`);
}

const ninStates: Record<Identified['state'], Text> = {
  absent: ['Identification provisoire : aucun numéro', 'تعريف مؤقت: دون رقم'], declared: ['Déclaré', 'مصرح به'],
  checking: ['En cours de vérification', 'قيد التحقق'], verified: ['Vérifié sur pièce', 'تم التحقق من الوثيقة'],
  contested: ['Contesté', 'محل نزاع'],
};
const ninRoute = '/identity/identifiers';
const back = (lang: Language) => `<p><a href="/identity?lang=${lang}">${t(lang, ['Mon dossier', 'ملفي'])}</a></p>`;
const anchored = (lang: Language, name: string, text: Text, anchor: string, attrs: string) =>
  field(lang, name, text, attrs + ` id="${anchor}"`);
const proofField = (lang: Language, anchor: string) =>
  anchored(lang, 'reference', ['Référence de la preuve', 'مرجع الإثبات'], 'ref-' + anchor, 'required maxlength="120"');
const numberField = (lang: Language, anchor: string) => anchored(lang, 'nin', ['18 chiffres', '18 رقما'], 'nin-' + anchor,
  'required inputmode="numeric" maxlength="24" autocomplete="off" dir="ltr"');
const line = (lang: Language, person: Identified) => `<h2>${esc(person.name)}</h2><p>${t(lang, ninStates[person.state])}` +
  (person.masked ? ' · <bdi dir="ltr">' + esc(person.masked) + '</bdi>' : '') + '</p>';
const run = (lang: Language, name: string, person: string, content: string, text: Text) =>
  action(lang, ninRoute, hidden('action', name) + hidden('personId', person) + content + button(lang, text));

// Recording is offered only under a recorded policy; consent, when it is the basis, is a separate unticked act.
function declaration(lang: Language, policy: Policy, person: Identified) {
  if (person.state === 'verified') return '';
  return run(lang, 'nin.record', person.id, hidden('policyVersion', String(policy.version)) + numberField(lang, person.id) +
    (policy.basis === 'consent' ? `<p><label class="check"><input type="checkbox" name="consent" value="yes" required>
      ${esc(lang === 'ar' ? policy.purpose_ar : policy.purpose_fr)} (${t(lang, ['version', 'النسخة'])} ${Number(policy.version)})</label></p>`
      : '<p>' + esc(lang === 'ar' ? policy.purpose_ar : policy.purpose_fr) + '</p>') +
    proofField(lang, person.id), ['Enregistrer le numéro', 'تسجيل الرقم']);
}
const purposeText = (lang: Language, policy: Policy) => '<p>' + esc(lang === 'ar' ? policy.purpose_ar : policy.purpose_fr) +
  '</p><ul>' + policy.purposes.split(',').map((entry) => '<li>' + t(lang, ninPurposeLabels[entry as NinPurpose]) + '</li>').join('') +
  '</ul>';
// Asked again only after a change of substance, or when the person comes of age.
const agreement = (lang: Language, policy: Policy | undefined, person: Identified) =>
  policy?.basis !== 'consent' || !person.renew && !person.confirm ? '' : run(lang, 'nin.consent', person.id,
    hidden('policyVersion', String(policy.version)) + purposeText(lang, policy) +
    `<p><label class="check"><input type="checkbox" name="consent" value="yes" required> ${t(lang,
      ['J’accepte ce traitement dans sa version ', 'أوافق على هذه المعالجة في نسختها '])}${Number(policy.version)}</label></p>` +
    proofField(lang, 'a-' + person.id), ['Confirmer l’accord', 'تأكيد الموافقة']);
// Each agreement can be withdrawn on its own, whatever the purpose in force.
const withdrawal = (lang: Language, person: Identified) => person.consents.map((consent) =>
  `<details><summary>${t(lang, ['Retirer l’accord', 'سحب الموافقة'])} · ${t(lang, ['version', 'النسخة'])} ${consent.version} · ` +
  `${dateLine(consent.givenAt.slice(0, 10))}</summary>` + run(lang, 'nin.withdraw', person.id,
    hidden('consentId', consent.id) + proofField(lang, 'w-' + consent.id), ['Confirmer le retrait', 'تأكيد السحب']) +
  '</details>').join('');

export function identifiersPage(lang: Language, recette: boolean, mine: Awaited<ReturnType<typeof myIdentifiers>>,
  register: Awaited<ReturnType<typeof identifierRegister>> | undefined, error?: string) {
  const own = mine.people.map((person) => line(lang, person) +
    (mine.policy ? declaration(lang, mine.policy, person) : '') + agreement(lang, mine.policy, person) +
    withdrawal(lang, person)).join('');
  const notes = mine.policy ? '' : '<p>' + t(lang, ['Aucune collecte n’est autorisée sur cette installation : le dossier reste provisoire.',
    'لا يؤذن بأي جمع في هذا التنصيب: يبقى الملف مؤقتاً.']) + '</p>';
  return page(lang, ['Numéro d’identification national', 'رقم التعريف الوطني'], back(lang) + notice(lang, error) + notes +
    own + (register ? registerSection(lang, register) : ''), recette, ninRoute);
}

function registerSection(lang: Language, data: Awaited<ReturnType<typeof identifierRegister>>) {
  const policy = data.policy
    ? '<p>' + t(lang, ['Version', 'النسخة']) + ' ' + Number(data.policy.version) + ' · ' +
      t(lang, ['qualification juridique non enregistrée', 'التأهيل القانوني غير مسجل']) + '</p>' + purposeText(lang, data.policy) +
      action(lang, ninRoute, hidden('action', 'nin.policy.retire') + proofField(lang, 'retire') +
        button(lang, ['Arrêter la collecte', 'إيقاف الجمع']))
    : '';
  const purposeForm = data.keys ? action(lang, ninRoute, hidden('action', 'nin.policy') +
    select(lang, 'basis', ['Base de la collecte', 'أساس الجمع'], [
      { id: 'consent', label: t(lang, ['Consentement', 'الموافقة']) },
      { id: 'legal', label: t(lang, ['Obligation prévue par un texte', 'التزام ينص عليه نص']) },
    ]) + field(lang, 'purposeFr', ['Finalité en français', 'الغاية بالفرنسية'], 'required minlength="10" maxlength="600"') +
    field(lang, 'purposeAr', ['Finalité en arabe', 'الغاية بالعربية'], 'required minlength="10" maxlength="600" dir="rtl"') +
    ninPurposes.map((entry) => `<p><label class="check"><input type="checkbox" name="purpose_${entry}" value="yes">
      ${t(lang, ninPurposeLabels[entry])}</label></p>`).join('') +
    select(lang, 'change', ['Nature du changement', 'طبيعة التغيير'], [
      { id: 'substantial', label: t(lang, ['Substantiel : les accords sont redemandés', 'جوهري: تطلب الموافقة من جديد']) },
      { id: 'editorial', label: t(lang, ['Rédactionnel seulement', 'تحريري فقط']) },
    ]) + proofField(lang, 'policy') + button(lang, ['Enregistrer la finalité', 'حفظ الغاية']))
    : '<p>' + t(lang, ['Aucune clé locale n’est configurée.', 'لا يوجد مفتاح محلي مهيأ.']) + '</p>';
  const people = data.people.map((person) => {
    const majority = person.adult && !person.account
      ? '<p>' + t(lang, ['Personne majeure sans compte : réexaminer la représentation et proposer un accès individuel.',
        'شخص راشد دون حساب: أعد فحص التمثيل واقترح ولوجاً فردياً.']) + '</p>' : '';
    const verify = person.state === 'declared' || person.state === 'checking'
      ? run(lang, 'nin.verify', person.id, numberField(lang, 'v-' + person.id) + proofField(lang, 'v-' + person.id),
        ['Confirmer d’après la pièce', 'تأكيد حسب الوثيقة']) : '';
    const check = person.state === 'declared' ? run(lang, 'nin.check', person.id, proofField(lang, 'c-' + person.id),
      ['Mettre en vérification', 'وضع قيد التحقق']) : '';
    const contest = person.state !== 'absent' && person.state !== 'contested'
      ? run(lang, 'nin.contest', person.id, proofField(lang, 'x-' + person.id), ['Contester', 'الاعتراض']) : '';
    const record = data.policy?.basis === 'legal' ? declaration(lang, data.policy, person) : '';
    const pending = (person.renew ? '<p>' + t(lang, ['Accord à renouveler.', 'يجب تجديد الموافقة.']) + '</p>' : '') +
      (person.confirm ? '<p>' + t(lang, ['Accord donné par un représentant : à confirmer par la personne majeure.',
        'موافقة أعطاها ممثل: يؤكدها الشخص الراشد.']) + '</p>' : '');
    return line(lang, person) + majority + pending + `<details><summary>${t(lang, ['Actions', 'العمليات'])} · ${esc(person.name)}</summary>` +
      verify + check + contest + record + withdrawal(lang, person) + '</details>';
  }).join('');
  return '<h2>' + t(lang, ['Registre des identifications', 'سجل التعريف']) + '</h2>' + policy + purposeForm + people;
}
