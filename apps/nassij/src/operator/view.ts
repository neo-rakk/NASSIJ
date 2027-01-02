import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { action, button, hidden, ref, select } from '../identity/view.ts';
import { permission } from '../identity/access.ts';
import { permissionNames } from '../identity/permission-names.ts';
import type { countersignQueue, operatorWorkspace } from './requests.ts';

const kinds: Record<string, Text> = {
  framework: ['Statuts applicables', 'القانون الأساسي الساري'], mandate: ['Premier mandat ou désignation', 'أول عهدة أو تعيين'],
  takeover: ['Habilitations d’un mandat repris et vérifié', 'صلاحيات عهدة مستلمة ومتحقق منها'],
  withdrawal: ['Retrait des accès d’un ancien responsable', 'سحب صلاحيات مسؤول سابق'],
};
const states: Record<string, Text> = {
  proposed: ['En attente de validation', 'في انتظار المصادقة'], applying: ['Application en cours', 'قيد التنفيذ'],
  applied: ['Appliquée', 'تم التنفيذ'], rejected: ['Refusée', 'مرفوضة'],
};
const secretField = (lang: Language) => field(lang, 'secret', ['Secret d’installation du serveur', 'سر تثبيت الخادم'],
  'type="password" required maxlength="256" autocomplete="off"');
const dateField = (lang: Language, name: string, label: Text) => field(lang, name, label, 'type="date" required');

export function operatorPage(lang: Language, recette: boolean,
  data: Awaited<ReturnType<typeof operatorWorkspace>>, error?: string, invitation?: string) {
  const invited = data.persons.filter((person) => person.invited).map((person) => ({ id: person.id, label: person.name }));
  const verifier = select(lang, 'verifierPersonId', ['Personne chargée de vérifier', 'الشخص المكلف بالتحقق'], invited);
  // A proposal that carries a file is sent as a multipart form.
  const propose = (kind: string, content: string, upload = false) => {
    const form = action(lang, '/operator/propose', hidden('kind', kind) + content +
      ref(lang).replace('name="reference"', 'name="evidence"') + verifier + secretField(lang) + button(lang, ['Proposer', 'اقتراح']));
    return `<details><summary>${t(lang, kinds[kind]!)}</summary>` +
      (upload ? form.replace('<form ', '<form enctype="multipart/form-data" ') : form) + '</details>';
  };
  const everyone = data.persons.map((person) => ({ id: person.id, label: person.name }));
  const content = notice(lang, error) +
    `<p>${t(lang, ['Ces actes restaient réservés à une commande sur le serveur. Ici, vous les proposez avec le secret d’installation ; ils ne prennent effet qu’après validation par la personne désignée, qui ne peut pas en être bénéficiaire.',
      'كانت هذه الأعمال محصورة في أمر على الخادم. هنا تقترحونها بسر التثبيت، ولا تسري إلا بعد مصادقة الشخص المعين، الذي لا يمكن أن يكون مستفيدا منها.'])}</p>` +
    `<p>${t(lang, ['La personne désignée ouvre cette page après s’être connectée', 'يفتح الشخص المعين هذه الصفحة بعد تسجيل دخوله'])} : <code dir="ltr">/countersign</code></p>` +
    (invitation ? `<p role="status">${t(lang, ['Invitation à transmettre par un canal privé.', 'أرسل الدعوة عبر قناة خاصة.'])} <code dir="ltr">${esc(invitation)}</code></p>` : '') +
    `<details><summary>${t(lang, ['Inviter une personne', 'دعوة شخص'])}</summary>` +
    action(lang, '/operator/invite', field(lang, 'name', ['Nom complet', 'الاسم الكامل'], 'required maxlength="120"') +
      field(lang, 'email', ['Adresse électronique', 'البريد الإلكتروني'], 'required type="email" maxlength="254"') +
      ref(lang).replace('name="reference"', 'name="evidence"') + secretField(lang) +
      button(lang, ['Créer l’invitation', 'إنشاء دعوة'])) + '</details>' +
    (invited.length ? `<p><a href="/operator/framework?lang=${lang}">${t(lang, ['Préparer le référentiel à partir des statuts', 'إعداد المرجع انطلاقاً من القانون الأساسي'])}</a></p>` +
      propose('framework', dateField(lang, 'effectiveFrom', ['Date d’effet', 'تاريخ السريان']) +
      `<div class="field"><label for="framework-file">${t(lang, ['Ou joindre un fichier déjà préparé (facultatif)', 'أو إرفاق ملف جاهز (اختياري)'])}</label><input id="framework-file" type="file" name="rules" accept="application/json,.json" required></div>`, true) +
      propose('mandate', select(lang, 'personId', ['Bénéficiaire', 'المستفيد'], everyone) +
        field(lang, 'functionLabel', ['Fonction', 'الوظيفة'], 'required maxlength="100"') +
        select(lang, 'permission', ['Habilitation', 'الصلاحية'], permission.options.map((id) => ({ id, label: t(lang, permissionNames[id]) }))) +
        dateField(lang, 'startsOn', ['Début', 'البداية']) + dateField(lang, 'endsOn', ['Fin', 'النهاية'])) +
      propose('withdrawal', '<p>' + t(lang, ['Ses habilitations, et celles qu’il avait déléguées, prennent fin après validation. Son compte, son adhésion et les registres ne sont pas modifiés.',
        'تنتهي صلاحياته والصلاحيات التي فوضها بعد المصادقة. ولا يتغير حسابه ولا عضويته ولا السجلات.']) + '</p>' +
        select(lang, 'personId', ['Ancien responsable', 'المسؤول السابق'], everyone)) +
      (data.records.length ? propose('takeover', select(lang, 'recordId', ['Mandat vérifié', 'العهدة المتحقق منها'], data.records) +
        select(lang, 'permissions', ['Habilitation demandée', 'الصلاحية المطلوبة'], permission.options.map((id) => ({ id, label: t(lang, permissionNames[id]) })))) : '')
      : `<p>${t(lang, ['Invitez d’abord la personne chargée de vérifier.', 'ادعوا أولا الشخص المكلف بالتحقق.'])}</p>`) +
    `<h2>${t(lang, ['Propositions', 'الاقتراحات'])}</h2><ul>${data.requests.map((request) =>
      `<li>${t(lang, kinds[request.kind]!)} · ${esc(request.verifier)} · ${t(lang, states[request.state]!)}</li>`).join('')}</ul>` +
    `<p><a href="/private?lang=${lang}">${t(lang, ['Console technique', 'لوحة التحكم التقنية'])}</a></p>`;
  return page(lang, ['Actes de l’opérateur', 'أعمال المشغل'], content, recette, '/operator');
}

type Pending = Awaited<ReturnType<typeof countersignQueue>>[number];

function summary(lang: Language, request: Pending) {
  const command = request.command;
  const line = (label: Text, value: string) => `<dt>${t(lang, label)}</dt><dd><bdi>${esc(value)}</bdi></dd>`;
  const rights = (ids: unknown) => (Array.isArray(ids) ? ids : [ids]).flatMap((id) => {
    const name = permissionNames[id as keyof typeof permissionNames];
    return name ? [name[lang === 'ar' ? 1 : 0]] : [];
  }).join(lang === 'ar' ? '، ' : ', ') || (lang === 'ar' ? 'لا شيء' : 'Aucune');
  const day = (value: unknown) => String(value ?? '').slice(0, 10);
  if (request.framework) {
    return '<dl>' + line(['Date d’effet', 'تاريخ السريان'], day(command.effectiveFrom)) + '</dl>' +
      request.framework.organs.map((organ) => `<h3>${esc(organ.label[lang])}</h3><ul>${organ.functions.map((entry) =>
        `<li>${esc(entry.label[lang])} — ${esc(rights(entry.permissions.map((right) => right.permission)))}</li>`).join('')}</ul>`).join('') +
      `<p>${t(lang, ['Textes cités', 'النصوص المذكورة'])} : ${request.framework.sources.map((source) => esc(source.citation)).join(' · ')}</p>`;
  }
  if (request.kind === 'mandate') {
    return '<dl>' + line(['Bénéficiaire', 'المستفيد'], request.person ?? '') +
      line(['Fonction', 'الوظيفة'], String(command.functionLabel)) + line(['Habilitation', 'الصلاحية'], rights(command.permission)) +
      line(['Début', 'البداية'], day(command.startsAt)) + line(['Fin', 'النهاية'], day(command.endsAt)) + '</dl>';
  }
  if (request.kind === 'withdrawal') {
    return '<dl>' + line(['Ancien responsable', 'المسؤول السابق'], request.person ?? '') + '</dl><p>' +
      t(lang, ['Toutes ses habilitations et celles qu’il avait déléguées prendront fin.', 'ستنتهي كل صلاحياته والصلاحيات التي فوضها.']) + '</p>';
  }
  return '<dl>' + (request.mandate ? line(['Titulaire déclaré', 'صاحب العهدة المصرح به'], request.mandate.person) +
    line(['Fonction', 'الوظيفة'], request.mandate.function) : '') +
    line(['Habilitations', 'الصلاحيات'], rights(command.permissions)) + '</dl>';
}

export function countersignPage(lang: Language, recette: boolean,
  requests: Awaited<ReturnType<typeof countersignQueue>>, error?: string) {
  const content = notice(lang, error) + (requests.length ? requests.map((request) =>
    `<section class="nj-card"><h2>${t(lang, kinds[request.kind]!)}</h2>
     <p>${t(lang, ['Référence de la preuve', 'مرجع الإثبات'])} : <bdi>${esc(request.evidence)}</bdi></p>
     ${summary(lang, request)}` +
    action(lang, '/countersign', hidden('id', request.id) + hidden('verdict', 'apply') +
      `<label><input type="checkbox" name="checked" value="yes" required>${t(lang, ['J’ai comparé cette proposition à la pièce citée.',
        'قارنت هذا الاقتراح بالوثيقة المذكورة.'])}</label>` + button(lang, ['Valider et appliquer', 'المصادقة والتنفيذ'])) +
    action(lang, '/countersign', hidden('id', request.id) + hidden('verdict', 'reject') + button(lang, ['Refuser', 'رفض'])) +
    '</section>').join('') : `<p>${t(lang, ['Rien ne vous est demandé.', 'لا يوجد ما يطلب منكم.'])}</p>`);
  return page(lang, ['Validations demandées', 'المصادقات المطلوبة'], content, recette, '/countersign');
}
