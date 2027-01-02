// The register, and one declaration form per beneficiary following the association model annexed to décret 26-163.
import { sections, table } from '../../../../packages/ui/src/kit.ts';
import { action, button, dateLine, hidden, ref, select } from '../identity/view.ts';
import { mask } from '../identity/nin-vault.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { activeEntries, confirmationDue } from './beneficiaries.ts';
import type { BeneficialRegister, Criterion, Declaration, Entry } from './beneficiaries.ts';

const route = '/governance/beneficiaries';
const criterionText: Record<Criterion, Text> = {
  holding: ['Détient au moins 20 % du capital ou des droits de vote',
    'يملك 20 % على الأقل من رأس المال أو من حقوق التصويت'],
  control: ['Exerce un contrôle effectif sur les organes ou le fonctionnement',
    'يمارس رقابة فعلية على الأجهزة أو على سير الشخص المعنوي'],
  representative: ['Représentant légal, faute de personne identifiée par les deux critères précédents',
    'الممثل القانوني، عند تعذر تحديد أي شخص بالمعيارين السابقين'],
};
const kindText: Record<Declaration['kind'], Text> = {
  initial: ['Déclaration après enregistrement ou agrément', 'تصريح بعد التسجيل أو الاعتماد'],
  change: ['Déclaration de modification', 'تصريح بالتعديل'],
  confirmation: ['Confirmation annuelle', 'التأكيد السنوي'],
};
const entryText: Record<Entry['kind'], Text> = {
  identified: ['Identification', 'تحديد'], updated: ['Correction ou mise à jour', 'تصحيح أو تحيين'],
  ceased: ['Fin de la qualité', 'زوال الصفة'],
};

const nameOf = (data: BeneficialRegister, personId: string) =>
  data.persons.find((person) => person.id === personId)?.name ?? '';
const dayField = (lang: Language, name: string, label: Text) => field(lang, name, label, 'type="date" required');
const area = (lang: Language, name: string, label: Text, attrs: string) =>
  `<label>${t(lang, label)}<textarea name="${name}" rows="3" ${attrs}></textarea></label>`;
const command = (lang: Language, name: string, content: string) =>
  action(lang, route + '/command', hidden('action', name) + content);
const filing = (lang: Language) => dayField(lang, 'filedOn', ['Date de votre dépôt', 'تاريخ إيداعكم']) +
  field(lang, 'filingRef', ['Référence de l’accusé ou de la preuve de dépôt', 'مرجع وصل أو إثبات الإيداع'],
    'required maxlength="120"');

function todo(lang: Language, data: BeneficialRegister) {
  const year = Number(data.today.slice(0, 4));
  const state = (day: string) => day < data.today
    ? ' — <strong class="error">' + t(lang, ['En retard', 'متأخر']) + '</strong>' : '';
  const pending = data.declarations.filter((item) => !item.filedOn).map((item) =>
    `<li><p>${t(lang, kindText[item.kind])} · ${t(lang, ['à déposer au plus tard le', 'تودع في أجل أقصاه'])} ` +
    `${dateLine(item.dueOn)}${state(item.dueOn)}</p>` +
    `<p><a href="${route}/dossier?lang=${lang}&declaration=${item.id}">${t(lang, ['Préparer le dossier à déposer', 'تحضير ملف التصريح'])}</a></p>` +
    command(lang, 'beneficial.filed', hidden('declarationId', item.id) + filing(lang) +
      button(lang, ['Enregistrer la preuve du dépôt', 'تسجيل إثبات الإيداع'])) + '</li>').join('');
  const confirmed = data.declarations.some((item) => item.kind === 'confirmation' && item.year === year);
  const confirmation = !data.entries.length || confirmed ? '' :
    `<li><p>${t(lang, kindText.confirmation)} ${year} · ${t(lang, ['avant le 31 décembre, soit au plus tard le', 'قبل 31 ديسمبر، أي في أجل أقصاه'])} ` +
    `${dateLine(confirmationDue(year))}${state(confirmationDue(year))}</p>` +
    command(lang, 'beneficial.confirm', hidden('year', String(year)) + filing(lang) +
      button(lang, ['Enregistrer la confirmation faite au CNRC', 'تسجيل التأكيد المقدم للمركز'])) + '</li>';
  const filed = data.declarations.filter((item) => item.filedOn).map((item) =>
    `<li>${t(lang, kindText[item.kind])}${item.year ? ' ' + item.year : ''} · ${dateLine(item.filedOn!)} · ` +
    `${esc(item.filingRef ?? '')} · <a href="${route}/dossier?lang=${lang}&declaration=${item.id}">` +
    `${t(lang, ['Dossier déposé', 'الملف المودع'])}</a></li>`).join('');
  return `<h2>${t(lang, ['Ce qui reste à déclarer', 'ما يجب التصريح به'])}</h2>` +
    (pending || confirmation ? `<ul>${pending}${confirmation}</ul>`
      : `<p>${t(lang, ['Rien n’est en attente.', 'لا يوجد شيء معلق.'])}</p>`) +
    (filed ? `<h3>${t(lang, ['Dépôts enregistrés', 'الإيداعات المسجلة'])}</h3><ul>${filed}</ul>` : '');
}

function current(lang: Language, data: BeneficialRegister) {
  const items = activeEntries(data.entries).map((entry) => {
    const stale = entry.criterion === 'representative' &&
      !data.officers.some((officer) => officer.personId === entry.personId);
    const pieces = data.pieces.filter((piece) => data.entries
      .some((other) => other.id === piece.entryId && other.personId === entry.personId))
      .map((piece) => `<li><a href="/archives/files/${piece.fileId}">${esc(piece.label)}</a></li>`).join('');
    const identity = entry.particulars;
    return `<li><h3>${esc(nameOf(data, entry.personId))}</h3><p>${t(lang, criterionText[entry.criterion])}` +
      `${entry.sharePercent === null ? '' : ' (' + entry.sharePercent + ' %)'} · ${t(lang, ['depuis le', 'منذ'])} ` +
      `${dateLine(entry.becameOn)}</p><p>${esc(entry.controlDetail)}</p>` +
      `<p>${t(lang, ['Motif de la décision', 'سبب القرار'])} : ${esc(entry.reason)}</p>` +
      (identity.nin ? `<p>${t(lang, ['Numéro d’identification national', 'رقم التعريف الوطني'])} : ` +
        `<bdi dir="ltr">${esc(mask(identity.nin))}</bdi></p>` : '') +
      (stale ? `<p class="notice">${t(lang, ['Cette personne n’exerce plus aucun mandat actif : réexaminez sa désignation.', 'لم يعد هذا الشخص يمارس أي عهدة سارية: أعيدوا فحص تعيينه.'])}</p>` : '') +
      (pieces ? `<p>${t(lang, ['Pièces justificatives privées', 'الوثائق الثبوتية الخاصة'])}</p><ul>${pieces}</ul>` : '') +
      `<details><summary>${t(lang, ['Joindre une pièce justificative', 'إرفاق وثيقة ثبوتية'])}</summary>` +
      `<form class="panel" method="post" enctype="multipart/form-data" action="${route}/pieces/${entry.id}?lang=${lang}">` +
      field(lang, 'label', ['Nature de la pièce (carte d’identité, statuts…)', 'طبيعة الوثيقة (بطاقة التعريف، القانون الأساسي…)'], 'required maxlength="160"') +
      field(lang, 'file', ['Fichier PDF ou image', 'ملف PDF أو صورة'], 'type="file" required accept=".pdf,image/*"') +
      button(lang, ['Joindre la pièce', 'إرفاق الوثيقة']) + '</form></details>' +
      `<details><summary>${t(lang, ['Cette personne n’est plus bénéficiaire effectif', 'لم يعد هذا الشخص مستفيدا حقيقيا'])}</summary>` +
      command(lang, 'beneficial.cease', hidden('personId', entry.personId) +
        dayField(lang, 'ceasedOn', ['Date du changement', 'تاريخ التغيير']) +
        area(lang, 'reason', ['Pourquoi ? (10 caractères au moins)', 'لماذا؟ (10 أحرف على الأقل)'], 'required minlength="10" maxlength="1000"') +
        ref(lang) + button(lang, ['Enregistrer la fin', 'تسجيل زوال الصفة'])) + '</details></li>';
  }).join('');
  return `<h2>${t(lang, ['Registre en vigueur', 'السجل الساري'])}</h2>` + (items ? `<ul>${items}</ul>`
    : `<p>${t(lang, ['Aucun bénéficiaire effectif n’est encore désigné.', 'لم يحدد أي مستفيد حقيقي بعد.'])}</p>`);
}

function designate(lang: Language, data: BeneficialRegister) {
  const officers = data.officers.map((officer) =>
    `<li>${esc(nameOf(data, officer.personId))} · ${esc(officer.organ)}</li>`).join('');
  const group = (title: Text, content: string) => `<fieldset><legend>${t(lang, title)}</legend>${content}</fieldset>`;
  const form = command(lang, 'beneficial.record',
    group(['1. La personne et le critère retenu', '1. الشخص والمعيار المعتمد'],
      select(lang, 'personId', ['Personne (un dossier doit déjà exister)', 'الشخص (يجب أن يكون له ملف)'],
        data.persons.map((person) => ({ id: person.id, label: person.name })), ['Choisir', 'اختاروا']) +
      select(lang, 'criterion', ['Critère légal', 'المعيار القانوني'], (['holding', 'control', 'representative'] as const)
        .map((id) => ({ id, label: criterionText[id][lang === 'ar' ? 1 : 0] })), ['Choisir', 'اختاروا']) +
      field(lang, 'sharePercent', ['Pourcentage détenu (premier critère seulement)', 'النسبة المملوكة (المعيار الأول فقط)'], 'type="number" min="20" max="100" step="0.01"') +
      area(lang, 'controlDetail', ['Comment le contrôle s’exerce', 'كيف تمارس الرقابة'], 'required maxlength="600"') +
      dayField(lang, 'becameOn', ['Bénéficiaire effectif depuis le', 'مستفيد حقيقي منذ']) +
      area(lang, 'reason', ['Motif de votre décision (10 caractères au moins)', 'سبب قراركم (10 أحرف على الأقل)'], 'required minlength="10" maxlength="1000"')) +
    group(['2. Son identité, telle qu’elle figure sur la pièce', '2. هويته كما هي في الوثيقة'],
      field(lang, 'surname', ['Nom', 'اللقب']) + field(lang, 'givenName', ['Prénom', 'الاسم']) +
      dayField(lang, 'birthDate', ['Date de naissance', 'تاريخ الميلاد']) +
      field(lang, 'birthPlace', ['Lieu de naissance', 'مكان الميلاد']) +
      field(lang, 'nationality', ['Nationalité', 'الجنسية']) +
      field(lang, 'address', ['Adresse ou lieu de résidence', 'العنوان أو مكان الإقامة']) +
      select(lang, 'idKind', ['Pièce d’identité', 'وثيقة الهوية'], [
        { id: 'nic', label: t(lang, ['Carte nationale d’identité (Algérien)', 'بطاقة التعريف الوطنية (جزائري)']) },
        { id: 'passport', label: t(lang, ['Passeport (étranger)', 'جواز السفر (أجنبي)']) }]) +
      field(lang, 'nin', ['Numéro d’identification national (18 chiffres, Algérien)', 'رقم التعريف الوطني (18 رقما، للجزائري)'], 'inputmode="numeric" maxlength="30" autocomplete="off"') +
      field(lang, 'idNumber', ['Numéro de la pièce', 'رقم الوثيقة']) +
      dayField(lang, 'idIssuedOn', ['Date de délivrance', 'تاريخ الإصدار']) +
      field(lang, 'idIssuedAt', ['Lieu de délivrance', 'مكان الإصدار']) +
      dayField(lang, 'idExpiresOn', ['Date d’expiration', 'تاريخ انتهاء الصلاحية'])) +
    group(['3. Le délai de déclaration', '3. أجل التصريح'],
      select(lang, 'trigger', ['Ce qui déclenche la déclaration', 'سبب التصريح'], [
        { id: 'initial', label: t(lang, ['Enregistrement ou agrément de l’association', 'تسجيل الجمعية أو اعتمادها']) },
        { id: 'change', label: t(lang, ['Une modification', 'تعديل']) }]) +
      dayField(lang, 'triggerOn', ['Date de cet évènement (le délai est de 30 jours)', 'تاريخ هذا الحدث (الأجل 30 يوما)']) +
      ref(lang)) +
    button(lang, ['Inscrire au registre', 'التسجيل في السجل']));
  return `<h2>${t(lang, ['Désigner ou corriger un bénéficiaire', 'تحديد أو تصحيح مستفيد'])}</h2>` +
    `<p>${t(lang, ['Appliquez les critères dans cet ordre. Le titre de président ne suffit pas : il ne compte qu’à défaut des deux premiers.', 'طبقوا المعايير بهذا الترتيب. صفة الرئيس لا تكفي: لا يعتد بها إلا عند تعذر المعيارين الأولين.'])}</p>` +
    `<ol>${(['holding', 'control', 'representative'] as const).map((id) => `<li>${t(lang, criterionText[id])}</li>`).join('')}</ol>` +
    (officers ? `<details><summary>${t(lang, ['Titulaires actuels des mandats, pour vous aider', 'أصحاب العهدات الحاليين للمساعدة'])}</summary><ul>${officers}</ul></details>` : '') +
    form;
}

function history(lang: Language, data: BeneficialRegister) {
  if (!data.entries.length) return '';
  return `<h2>${t(lang, ['Historique du registre', 'سجل التغييرات'])}</h2>` +
    `<p>${t(lang, ['Rien n’est modifié ni effacé. Le registre se conserve au moins cinq ans après la dissolution.', 'لا يعدل ولا يمحى أي شيء. يحفظ السجل خمس سنوات على الأقل بعد الحل.'])}</p>` +
    table(t(lang, ['Versions successives', 'النسخ المتتالية']),
      [t(lang, ['N°', 'الرقم']), t(lang, ['Inscription', 'القيد']), t(lang, ['Personne', 'الشخص']),
        t(lang, ['Évènement', 'الحدث']), t(lang, ['Motif', 'السبب'])],
      data.entries.map((entry) => [String(entry.sequence), dateLine(entry.recordedAt.slice(0, 10)),
        esc(nameOf(data, entry.personId)), t(lang, entryText[entry.kind]), esc(entry.reason)]));
}

export function beneficiariesPage(lang: Language, recette: boolean, data: BeneficialRegister, error?: string) {
  const body = `<p>${t(lang, ['L’association tient ce registre et le déclare elle-même au Centre national du registre de commerce (CNRC). NASSIJ prépare le dossier et suit les délais ; rien n’est envoyé automatiquement.', 'تمسك الجمعية هذا السجل وتصرح به بنفسها لدى المركز الوطني للسجل التجاري. نسيج يحضر الملف ويتابع الآجال؛ لا يرسل أي شيء آليا.'])}</p>` +
    todo(lang, data) + current(lang, data) + designate(lang, data) +
    `<h2>${t(lang, ['Un changement concernant l’association', 'تغيير يخص الجمعية'])}</h2>` +
    `<p>${t(lang, ['Siège, dénomination ou autre information déclarée : la modification se déclare aussi sous 30 jours.', 'المقر أو التسمية أو أي معلومة مصرح بها: يصرح بالتعديل كذلك خلال 30 يوما.'])}</p>` +
    command(lang, 'beneficial.change', dayField(lang, 'triggerOn', ['Date du changement', 'تاريخ التغيير']) + ref(lang) +
      button(lang, ['Ouvrir la déclaration à faire', 'فتح التصريح المطلوب'])) +
    history(lang, data);
  return page(lang, ['Bénéficiaires effectifs', 'المستفيدون الحقيقيون'], notice(lang, error) + sections(lang, body),
    recette, route);
}

export function declarationDossierPage(
  lang: Language, recette: boolean, data: BeneficialRegister, declaration: Declaration | undefined,
) {
  const upTo = declaration?.upToSequence ?? undefined;
  const beneficiaries = activeEntries(data.entries, upTo);
  const blank = '<span dir="ltr">……………………</span>';
  const line = (label: Text, value?: string) =>
    `<p>${t(lang, label)} : ${value ? '<bdi>' + esc(value) + '</bdi>' : blank}</p>`;
  const identity = data.identity;
  const sheets = beneficiaries.map((entry) => {
    const person = entry.particulars;
    const passport = person.idKind === 'passport';
    const tick = (criterion: Criterion) => (entry.criterion === criterion ? '☒ ' : '☐ ') + t(lang, criterionText[criterion]);
    return '<section class="nj-sheet">' +
      `<h2>${t(lang, ['Déclaration du bénéficiaire effectif — associations et organisations à but non lucratif', 'التصريح بالمستفيد الحقيقي — الجمعيات والمنظمات غير الهادفة للربح'])}</h2>` +
      `<p>${t(lang, ['Centre national du registre de commerce — Antenne locale de la wilaya de', 'المركز الوطني للسجل التجاري — الملحقة المحلية لولاية'])} : ${blank}</p>` +
      `<p>${declaration?.kind === 'change' ? '☒' : '☐'} ${t(lang, ['Modification', 'تعديل'])} · ` +
      `${declaration?.kind === 'initial' ? '☒' : '☐'} ${t(lang, ['Enregistrement ou accréditation', 'التسجيل أو الاعتماد'])}</p>` +
      `<h3>${t(lang, ['Informations relatives à l’organisation', 'معلومات حول المنظمة'])}</h3>` +
      line(['Dénomination complète', 'التسمية الكاملة'], identity.legalName) +
      line(['Numéro d’enregistrement ou d’agrément', 'رقم التسجيل أو الاعتماد'], identity.approvalRef ?? identity.registrationRef) +
      line(['Type', 'النوع'], t(lang, identity.profile.startsWith('csa-') ? ['Club sportif amateur', 'ناد رياضي هاو'] : ['Association', 'جمعية'])) +
      line(['Typologie', 'التصنيف']) + line(['Adresse du siège', 'عنوان المقر'], identity.seat) +
      `<h3>${t(lang, ['Informations du déclarant (à remplir par le représentant légal ou la personne habilitée)', 'معلومات المصرح (يملؤها الممثل القانوني أو المؤهل لذلك)'])}</h3>` +
      ([['Nom', 'اللقب'], ['Prénom', 'الاسم'], ['Téléphone et courriel', 'الهاتف والبريد الإلكتروني'],
        ['Nationalité', 'الجنسية'], ['Adresse ou lieu de résidence', 'العنوان أو مكان الإقامة'],
        ['Numéro d’identification national', 'رقم التعريف الوطني'],
        ['Carte nationale d’identité : numéro, date et lieu de délivrance, expiration', 'بطاقة التعريف: الرقم، تاريخ ومكان الإصدار، انتهاء الصلاحية'],
        ['Passeport pour les étrangers : numéro, dates', 'جواز السفر للأجانب: الرقم والتواريخ'],
        ['Qualité du déclarant', 'صفة المصرح']] as const).map((label) => line(label)).join('') +
      `<h3>${t(lang, ['Informations du bénéficiaire effectif', 'معلومات المستفيد الحقيقي'])}</h3>` +
      line(['Nom', 'اللقب'], person.surname) + line(['Prénom', 'الاسم'], person.givenName) +
      line(['Nationalité', 'الجنسية'], person.nationality) +
      line(['Date et lieu de naissance', 'تاريخ ومكان الميلاد'], person.birthDate + ' — ' + person.birthPlace) +
      line(['Adresse ou lieu de résidence', 'العنوان أو مكان الإقامة'], person.address) +
      line(['Numéro d’identification national', 'رقم التعريف الوطني'], person.nin ?? '—') +
      line(passport ? ['Numéro du passeport', 'رقم جواز السفر'] : ['Numéro de la carte nationale d’identité', 'رقم بطاقة التعريف الوطنية'], person.idNumber) +
      line(['Date et lieu de délivrance', 'تاريخ ومكان الإصدار'], person.idIssuedOn + ' — ' + person.idIssuedAt) +
      line(['Date d’expiration', 'تاريخ انتهاء الصلاحية'], person.idExpiresOn) +
      `<h3>${t(lang, ['Critères par lesquels le contrôle s’exerce', 'معايير ممارسة الرقابة'])}</h3>` +
      `<p>${tick('holding')}${entry.sharePercent === null ? '' : ' : ' + entry.sharePercent + ' %'}</p>` +
      `<p>${tick('control')}</p><p>${tick('representative')}</p><p>${esc(entry.controlDetail)}</p>` +
      line(['Date à laquelle la personne est devenue bénéficiaire effectif', 'تاريخ اكتساب صفة المستفيد الحقيقي'], entry.becameOn) +
      line(['Documents présentés', 'الوثائق المقدمة'], data.pieces.filter((piece) => data.entries
        .some((other) => other.id === piece.entryId && other.personId === entry.personId))
        .map((piece) => piece.label).join(', ')) +
      line(['Y a-t-il un autre bénéficiaire effectif ?', 'هل يوجد مستفيد حقيقي آخر؟'],
        t(lang, beneficiaries.length > 1 ? ['Oui : un exemplaire par bénéficiaire', 'نعم: نسخة لكل مستفيد'] : ['Non', 'لا'])) +
      `<p>${t(lang, ['Je soussigné reconnais l’exactitude des informations ci-dessus, assume les responsabilités légales résultant de ma déclaration et m’engage à les mettre à jour dans les délais fixés.', 'أنا الموقع أدناه أقر بصحة المعلومات أعلاه، وأتحمل المسؤوليات القانونية المترتبة عن تصريحي، وألتزم بتحيينها في الآجال المحددة.'])}</p>` +
      line(['Date de la déclaration', 'تاريخ التصريح']) + line(['Signature du déclarant', 'توقيع المصرح']) +
      `<p>${t(lang, ['Toute déclaration incomplète ou fausse est punie conformément à la législation, notamment la loi n° 05-01.', 'كل تصريح ناقص أو كاذب يعاقب عليه وفقا للتشريع، لا سيما القانون رقم 05-01.'])}</p></section>`;
  }).join('');
  const organs = data.officers.map((officer) =>
    `<li>${esc(nameOf(data, officer.personId))} · ${esc(officer.organ)}</li>`).join('');
  const annex = '<section class="nj-sheet">' +
    `<h2>${t(lang, ['Éléments à joindre (article 8)', 'عناصر ترفق بالتصريح (المادة 8)'])}</h2>` +
    line(['Objet de l’association', 'هدف الجمعية'], identity.object) +
    `<p>${t(lang, ['Titulaires des mandats d’administration et de gestion', 'أصحاب عهدات الإدارة والتسيير'])}</p>` +
    (organs ? `<ul>${organs}</ul>` : `<p>${blank}</p>`) +
    `<p>${t(lang, ['À joindre : les statuts, la preuve d’enregistrement ou d’agrément, les pièces de chaque bénéficiaire et la description des modalités de décision et de représentation.', 'يرفق: القانون الأساسي، وثيقة التسجيل أو الاعتماد، وثائق كل مستفيد، ووصف كيفيات اتخاذ القرار والتمثيل.'])}</p></section>`;
  const body = `<p class="notice">${t(lang, ['Dossier préparé à partir du registre, d’après le modèle annexé au décret 26-163. Vérifiez-le, signez-le et déposez-le vous-même : NASSIJ ne transmet rien au CNRC.', 'ملف محضر من السجل حسب النموذج الملحق بالمرسوم 26-163. راجعوه ووقعوه وأودعوه بأنفسكم: نسيج لا يرسل أي شيء إلى المركز.'])}</p>` +
    (lang === 'ar' ? '<p>ترجمة عمل: يرجع إلى النموذج الرسمي المنشور في الجريدة الرسمية.</p>' : '') +
    (sheets ? sheets + annex : `<p>${t(lang, ['Désignez d’abord un bénéficiaire effectif.', 'حددوا أولا مستفيدا حقيقيا.'])}</p>`) +
    `<p><a href="${route}?lang=${lang}">${t(lang, ['Retour au registre', 'العودة إلى السجل'])}</a></p>`;
  return page(lang, ['Dossier de déclaration', 'ملف التصريح'], body, recette, route + '/dossier');
}
