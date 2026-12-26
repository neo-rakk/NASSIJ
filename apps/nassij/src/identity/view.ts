import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { Suspicion } from './civil.ts';
import type { personalView, reviewQueue } from './families.ts';

const states: Record<string, Text> = {
  submitted: ['Soumise', 'تم الإرسال'], 'needs-info': ['Complément demandé', 'مطلوب استكمال'],
  approved: ['Approuvée', 'تمت الموافقة'], applied: ['Appliquée', 'تم التنفيذ'], rejected: ['Refusée', 'مرفوضة'],
};
export const button = (lang: Language, label: Text) => '<button>' + t(lang, label) + '</button>';
export const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
export const action = (lang: Language, route: string, content: string) =>
  `<form class="panel" method="post" action="${route}?lang=${lang}">${content}</form>`;
export const dateLine = (value: string) => '<bdi dir="ltr">' + esc(value) + '</bdi>';
export const ref = (lang: Language) => field(lang, 'reference', ['Référence de la preuve', 'مرجع الإثبات'], 'required maxlength="120"');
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
  permissions: { review: boolean; manage: boolean; archive: boolean; activities: boolean; finance: boolean }, error?: string) {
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
    `<a href="/governance?lang=${lang}">${t(lang, ['Gouvernance : mon espace', 'الحوكمة: فضائي'])}</a>`,
    `<a href="/activities/mine?lang=${lang}">${t(lang, ['Mes activités', 'نشاطاتي'])}</a>`,
    `<a href="/finance/mine?lang=${lang}">${t(lang, ['Mes créances', 'ديوني'])}</a>`,
    permissions.finance ? `<a href="/finance?lang=${lang}">${t(lang, ['Finances', 'المالية'])}</a>` : '',
    permissions.activities ? `<a href="/activities?lang=${lang}">${t(lang, ['Activités et inscriptions', 'النشاطات والتسجيلات'])}</a>` : '',
    permissions.activities ? `<a href="/configuration?lang=${lang}">${t(lang, ['Configuration', 'الإعدادات'])}</a>` : '',
    permissions.review ? `<a href="/identity/review?lang=${lang}">${t(lang, ['Demandes à examiner', 'طلبات للمراجعة'])}</a>` : '',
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
  return page(lang, ['Mon dossier', 'ملفي'], notice(lang, error) +
    (data.person ? '<p>' + esc(data.person.name) + '</p>' : '') + (links ? '<ul>' + links + '</ul>' : '') +
    (enrolments ? '<h2>' + t(lang, ['Adhésions', 'العضويات']) + '</h2><ul>' + enrolments + '</ul>' : '') +
    (data.family ? '<p>' + t(lang, ['Famille', 'الأسرة']) + ' · ' + esc(data.family.label) + '</p>' : '') +
    (represented.length ? '<h2>' + t(lang, ['Dossiers représentés', 'الملفات الممثلة']) +
      '</h2><ul>' + household(represented) + '</ul>' : '') +
    (data.members.some((person) => person.canConsult) ? '<h2>' + t(lang, ['Consultation autorisée', 'الاطلاع المصرح به']) +
      '</h2><ul>' + household(data.members.filter((person) => person.canConsult)) + '</ul>' : '') +
    (requests ? '<h2>' + t(lang, ['Suivi des demandes', 'متابعة الطلبات']) + '</h2><ol>' + requests + '</ol>' : '') + form +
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

export function managementPage(lang: Language, recette: boolean, people: { id: string; name: string }[],
  permission: { people: boolean; membership: boolean; family: boolean }, suspected: Suspicion[], error?: string,
  invite?: string) {
  const selection = people.map((person) => ({ id: person.id, label: person.name }));
  const body = `<p><a href="/identity?lang=${lang}">${t(lang, ['Mon dossier', 'ملفي'])}</a></p>` + notice(lang, error) +
    (invite ? `<p>${t(lang, ['Invitation à transmettre par un canal privé.', 'أرسل الدعوة عبر قناة خاصة.'])} <code dir="ltr">${esc(invite)}</code></p>` : '') +
    (permission.people ? action(lang, '/identity/management', hidden('action', 'person.create') +
      field(lang, 'name', ['Nom du dossier', 'اسم الملف'], 'required maxlength="120"') +
      field(lang, 'distinctReference', ['Vérification d’homonymie (si une fiche porte déjà ce nom)',
        'التحقق من تشابه الأسماء (إذا وجدت بطاقة بالاسم نفسه)'], 'maxlength="120" id="create-distinct"') +
      ref(lang) + button(lang, ['Créer le dossier', 'إنشاء الملف'])) : '') +
    (permission.people && selection.length ? action(lang, '/identity/management', hidden('action', 'account.invite') +
      select(lang, 'invite-personId', ['Personne à inviter', 'الشخص المدعو'], selection) +
      field(lang, 'email', ['Adresse électronique', 'البريد الإلكتروني'], 'type="email" required') +
      ref(lang) + button(lang, ['Créer l’invitation', 'إنشاء دعوة'])) : '') +
    (permission.membership && selection.length ? action(lang, '/identity/management',
      select(lang, 'action', ['Opération d’adhésion', 'عملية العضوية'], [
        { id: 'membership.admit', label: t(lang, ['Enregistrer une adhésion', 'تسجيل عضوية']) },
        { id: 'membership.end', label: t(lang, ['Clore une adhésion', 'إنهاء عضوية']) },
      ]) + select(lang, 'membership-personId', ['Personne adhérente', 'الشخص العضو'], selection) +
      field(lang, 'distinctReference', ['Vérification d’homonymie (si une fiche semblable est déjà adhérente)',
        'التحقق من تشابه الأسماء (إذا كانت بطاقة مشابهة منخرطة)'], 'maxlength="120"') +
      ref(lang) + button(lang, ['Enregistrer', 'حفظ'])) : '') +
    (permission.family ? action(lang, '/identity/management', hidden('action', 'family.create') +
      field(lang, 'name', ['Nom de la famille', 'اسم الأسرة'], 'required maxlength="120"') +
      ref(lang) + button(lang, ['Créer l’espace familial', 'إنشاء مساحة الأسرة'])) : '') +
    duplicates(lang, suspected);
  return page(lang, ['Gestion des dossiers', 'إدارة الملفات'], body, recette, '/identity/management');
}
