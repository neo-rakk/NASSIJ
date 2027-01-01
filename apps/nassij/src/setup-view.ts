// The first-run assistant: one form, shown step by step when scripts run. The server checks everything again.
import { badge, steps } from '../../../packages/ui/src/kit.ts';
import type { AssociationConfig } from './config.ts';
import { purposes, territories } from './profile.ts';
import type { listProfiles } from './profile.ts';
import { displayLabel, esc, field, notice, options, page, t } from './view.ts';
import type { Language, Text } from './view.ts';

const stepNames: Text[] = [
  ['Prérequis', 'المتطلبات'], ['Licence', 'الرخصة'], ['Profil', 'الملف'], ['Organisation', 'المنظمة'],
  ['Périodes et apparence', 'الفترات والمظهر'], ['Administrateur', 'المسؤول'], ['Finalisation', 'الإنهاء'],
];

// Where each refusal is corrected.
const errorStep: Record<string, number> = {
  SETUP_ACCESS_DENIED: 1, LICENCE_INVALID: 1, LICENCE_EDITION_INCOMPATIBLE: 2, PROFILE_UNQUALIFIED: 2,
  PROFILE_INCONSISTENT: 2, PROFILE_FEATURE_FORBIDDEN: 4, PROFILE_FEATURE_REQUIRED: 4, INVALID_DATE_RANGE: 3,
  LICENCE_KEY_DENIED: 1, LICENCE_SERVER_UNAVAILABLE: 1, PUBLIC_DOMAIN_REQUIRED: 1,
  DOMAIN_NOT_PROVED: 1, CHALLENGE_EXPIRED: 1, ACTIVATION_IN_USE: 1, RELEASE_PENDING: 1,
  TITLE_EXPIRED: 1, TITLE_SUSPENDED: 1, TITLE_REVOKED: 1, OFFER_NOT_ELIGIBLE: 1,
};

const group = (lang: Language, step: number, content: string) =>
  `<fieldset><legend>${t(lang, stepNames[step]!)}</legend>${content}</fieldset>`;
const grid = (content: string) => `<div class="grid">${content}</div>`;
const help = (lang: Language, text: Text) => `<p>${t(lang, text)}</p>`;

// Only what the running server has actually established or read from its configuration.
function prerequisites(lang: Language, config: AssociationConfig) {
  const check = (ok: boolean, text: Text) => '<li>' +
    badge(t(lang, ok ? ['Vérifié', 'تم التحقق'] : ['À prévoir', 'يجب توفيره']), ok ? 'ok' : 'warn') +
    `<span>${t(lang, text)}</span></li>`;
  return '<ul class="nj-checks">' +
    check(true, ['Base de données jointe et migrations appliquées.', 'قاعدة البيانات متصلة والترحيلات مطبقة.']) +
    check(true, ['Espace privé des fichiers séparé de l’application.', 'مساحة الملفات الخاصة منفصلة عن التطبيق.']) +
    check(config.origin.startsWith('https:'), config.origin.startsWith('https:')
      ? ['Adresse publique en HTTPS.', 'العنوان العمومي يستعمل HTTPS.']
      : ['Adresse sans HTTPS : réservée à la recette.', 'العنوان دون HTTPS: للاختبار فقط.']) +
    check(Boolean(config.identityKey), config.identityKey
      ? ['Clé des codes d’authentification configurée.', 'مفتاح رموز المصادقة مهيأ.']
      : ['Sans clé des codes d’authentification, les comptes nominatifs des membres ne peuvent pas être activés.',
        'دون مفتاح رموز المصادقة لا يمكن تفعيل الحسابات الشخصية للأعضاء.']) +
    check(Boolean(config.mail), config.mail
      ? ['Envoi des courriels configuré.', 'إرسال البريد مهيأ.']
      : ['Aucun envoi de courriels : les messages se lisent après connexion.', 'لا يوجد إرسال بريد: تقرأ الرسائل بعد تسجيل الدخول.']) +
    '</ul>';
}

export function setupPage(
  lang: Language, profiles: Awaited<ReturnType<typeof listProfiles>>, config: AssociationConfig,
  refused: { code?: string; licence?: string } = {}, route = '/',
) {
  const profileOptions = profiles.map((p) => `<option value="${esc(p.code)}" ${p.available ? '' : 'disabled'}>${displayLabel(lang, p.code)}${
    p.available ? '' : ' · ' + t(lang, ['Qualification en attente', 'التأهيل قيد الانتظار'])}</option>`).join('');
  const failed = refused.code ? errorStep[refused.code] : undefined;
  const select = (name: string, label: Text, content: string) =>
    `<div class="field"><label for="${name}">${t(lang, label)}</label><select id="${name}" name="${name}" required>${content}</select></div>`;
  const licence = config.licenceServer
    ? field(lang, 'licenceKey', ['Clé de licence', 'مفتاح الرخصة'],
      'type="password" required minlength="43" maxlength="43" autocomplete="off" spellcheck="false" dir="ltr"') +
      help(lang, ['Copiez la clé depuis Mes licences. À la finalisation, NASSIJ vérifiera le domaine et activera cette installation.',
        'انسخوا المفتاح من رخصي. عند الإنهاء يتحقق نسيج من النطاق ويفعّل هذا التثبيت.'])
    : `<p>${t(lang, ['Identifiant de cette installation, à fournir à l’éditeur', 'معرّف هذا التثبيت، يقدم إلى الناشر'])} <code dir="ltr">${esc(config.installationId)}</code></p>
    <label>${t(lang, ['Licence signée', 'الرخصة الموقعة'])}<textarea name="licence" required maxlength="6000" dir="ltr">${esc(refused.licence ?? '')}</textarea></label>`;
  const guidedMfa = Boolean(config.guidedSetup && config.identityKey);
  const body = notice(lang, refused.code) + (refused.code ? help(lang, [
    'Ressaisissez le secret d’installation, la clé de licence et le mot de passe si l’assistant les demande.',
    'أعيدوا إدخال سر التثبيت ومفتاح الرخصة وكلمة المرور إذا طلبها المساعد.']) : '') +
  `<p id="setup-resumed" class="notice" hidden>${t(lang, ['Saisie reprise depuis ce navigateur.', 'تم استرجاع ما أدخلتم من هذا المتصفح.'])}
<button type="button" class="nj-btn is-secondary" id="setup-restart">${t(lang, ['Recommencer', 'البدء من جديد'])}</button></p>` +
  `<div id="setup-steps">${steps(lang, stepNames.map((name) => t(lang, name)), 0)}</div>
<form id="setup-wizard" action="/setup?lang=${lang}" method="post" data-installation="${esc(config.installationId)}"${
    failed === undefined ? '' : ` data-step="${failed}"`}>` +
  group(lang, 0, prerequisites(lang, config) +
    help(lang, ['La langue se choisit en haut de page. Après une interruption, la saisie reprend pendant 24 heures sur ce navigateur, sans le secret, la licence ni le mot de passe.',
      'تختار اللغة من أعلى الصفحة. بعد أي انقطاع يستأنف الإدخال خلال 24 ساعة على هذا المتصفح، دون السر والرخصة وكلمة المرور.'])) +
  group(lang, 1,
    help(lang, ['La licence donne les droits d’usage. Elle ne choisit pas le profil juridique de l’organisation.',
      'تمنح الرخصة حقوق الاستخدام، ولا تحدد الملف القانوني للمنظمة.']) +
    field(lang, 'setupSecret', ['Secret d’installation', 'سر التثبيت'], 'type="password" required maxlength="256" autocomplete="off"') +
    help(lang, config.guidedSetup ? ['Saisissez le même code que pour la préparation de la base.',
      'أدخلوا الرمز نفسه المستخدم عند إعداد قاعدة البيانات.'] :
      ['Il se trouve dans le fichier de configuration du serveur (NASSIJ_SETUP_SECRET).',
        'يوجد في ملف إعدادات الخادم (NASSIJ_SETUP_SECRET).']) + licence) +
  group(lang, 2, grid(
    select('profile', ['Profil réglementaire', 'الملف التنظيمي'], '<option value=""></option>' + profileOptions) +
    select('territory', ['Portée', 'النطاق'], options(lang, territories.options)) +
    select('purpose', ['Domaine', 'المجال'], options(lang, purposes.options)) +
    `<label>${t(lang, ['Disciplines, une par ligne si applicable', 'التخصصات، واحد في كل سطر عند الاقتضاء'])}<textarea name="disciplines" maxlength="2430"></textarea></label>`)) +
  group(lang, 3,
    select('installationMode', ['Situation de l’organisation', 'وضعية المنظمة'],
      '<option value=""></option>' +
      `<option value="existing">${t(lang, ['Organisation existante : reprise de son fonctionnement', 'منظمة قائمة: استلام سيرها الحالي'])}</option>` +
      `<option value="new">${t(lang, ['Nouvelle organisation', 'منظمة جديدة'])}</option>` +
      `<option value="preparing">${t(lang, ['Organisation en constitution : pièces pas encore obtenues', 'منظمة قيد التأسيس: الوثائق لم تستخرج بعد'])}</option>`) +
    help(lang, ['En constitution, aucune référence n’est demandée et l’activité reste fermée jusqu’à leur enregistrement.',
      'أثناء التأسيس لا تطلب أي مراجع ويبقى النشاط مغلقا إلى غاية تسجيلها.']) +
    help(lang, ['Installer NASSIJ ne constitue pas l’organisation, ne tient pas d’assemblée et n’élit personne. Une organisation existante garde ses vraies dates ; les mandats, adhérents et comptes se reprennent ensuite, au centre de reprise.',
      'تثبيت نسيج لا يؤسس المنظمة ولا يعقد جمعية ولا ينتخب أحدا. تحتفظ المنظمة القائمة بتواريخها الحقيقية؛ ثم تستلم العهدات والمنخرطون والحسابات من مركز الاستلام.']) +
    '<div id="setup-existing">' + grid(
      field(lang, 'foundedOn', ['Date réelle de constitution (organisation existante)', 'التاريخ الحقيقي للتأسيس (منظمة قائمة)'], 'type="date"') +
      field(lang, 'approvedOn', ['Date de l’agrément, si établie', 'تاريخ الاعتماد إن كان ثابتا'], 'type="date"') +
      field(lang, 'operatingFrom', ['Date de mise en exploitation de NASSIJ', 'تاريخ بدء استغلال نسيج'], 'type="date"')) +
    '</div>' + grid(
    field(lang, 'legalName', ['Dénomination', 'التسمية'], 'required maxlength="160"') +
    field(lang, 'statutoryObject', ['Objet statutaire', 'الغرض النظامي'], 'required maxlength="300"') +
    field(lang, 'seat', ['Siège', 'المقر'], 'required maxlength="240"')) + '<div id="setup-proofs">' + grid(
    field(lang, 'registration', ['Référence d’enregistrement', 'مرجع التسجيل'], 'maxlength="100"') +
    field(lang, 'approval', ['Référence d’agrément si applicable', 'مرجع الاعتماد عند الاقتضاء'], 'maxlength="100"') +
    field(lang, 'statutes', ['Référence des statuts', 'مرجع القانون الأساسي'], 'maxlength="100"') +
    field(lang, 'statutesDate', ['Date d’effet des statuts', 'تاريخ سريان القانون الأساسي'], 'type="date"')) + '</div>') +
  group(lang, 4,
    help(lang, ['Selon le profil, la saison et l’exercice sont obligatoires, facultatifs ou refusés.', 'حسب الملف، يكون الموسم والسنة المالية إلزاميين أو اختياريين أو غير مقبولين.']) + grid(
    field(lang, 'seasonStart', ['Début de saison', 'بداية الموسم'], 'type="date"') +
    field(lang, 'seasonEnd', ['Fin de saison', 'نهاية الموسم'], 'type="date"') +
    field(lang, 'fiscalStart', ['Début d’exercice', 'بداية السنة المالية'], 'type="date"') +
    field(lang, 'fiscalEnd', ['Fin d’exercice', 'نهاية السنة المالية'], 'type="date"') +
    field(lang, 'accent', ['Couleur d’accent', 'اللون المميز'], 'type="color" value="#14645c"'))) +
  group(lang, 5,
    help(lang, ['Ce compte administre la technique. Les comptes des membres et des responsables se créent ensuite.',
      'هذا الحساب للإدارة التقنية. تنشأ حسابات الأعضاء والمسؤولين لاحقا.']) + grid(
    field(lang, 'administrator', ['Nom', 'الاسم'], 'required maxlength="120" autocomplete="name"') +
    field(lang, 'email', ['Adresse électronique', 'البريد الإلكتروني'], 'required type="email" maxlength="254" autocomplete="username"') +
    (guidedMfa ? help(lang, ['Vous choisirez le mot de passe et configurerez la double authentification à l’étape suivante.',
      'ستختارون كلمة المرور وتضبطون المصادقة الثنائية في الخطوة التالية.']) :
      field(lang, 'password', ['Mot de passe (15 caractères minimum)', 'كلمة المرور (15 حرفًا على الأقل)'],
        'required type="password" minlength="15" maxlength="128" autocomplete="new-password"')))) +
  `<div id="setup-confirm"><h2>${t(lang, stepNames[6]!)}</h2><dl id="setup-summary" class="nj-facts"></dl>` +
  help(lang, ['La finalisation vérifie la cohérence du profil, des références et des droits d’usage, puis ferme définitivement cet assistant.',
    'عند الإنهاء يتم التحقق من توافق الملف والمراجع وحقوق الاستخدام، ثم يغلق هذا المساعد نهائيا.']) +
  help(lang, ['Les sections, les groupes et la gouvernance se configurent ensuite, depuis l’application.',
    'تضبط الأقسام والأفواج والحوكمة لاحقا من داخل التطبيق.']) +
  `<button>${t(lang, ['Vérifier et finaliser', 'التحقق والإنهاء'])}</button></div></form><script defer src="/wizard.js"></script>`;
  return page(lang, ['Installer NASSIJ', 'تثبيت نسيج'], `<div class="nj-setup">${body}</div>`, config.mode === 'recette', route);
}

// The draft never holds a password, the installation secret or the licence.
export const wizardScript = `
const form = document.querySelector('#setup-wizard');
if (form) {
  const stages = [...form.querySelectorAll('fieldset'), form.querySelector('#setup-confirm')];
  const marks = [...document.querySelectorAll('#setup-steps li')];
  const summary = form.querySelector('#setup-summary');
  const key = 'nassij-setup:' + form.dataset.installation;
  const kept = [...form.querySelectorAll('input,select,textarea')]
    .filter((control) => control.type !== 'password' && control.name !== 'licence');
  const navigation = document.createElement('div');
  navigation.className = 'wizard-nav';
  const previous = document.createElement('button');
  const next = document.createElement('button');
  const arabic = document.documentElement.lang === 'ar';
  previous.type = next.type = 'button';
  previous.textContent = arabic ? 'السابق' : 'Précédent';
  next.textContent = arabic ? 'التالي' : 'Suivant';
  navigation.append(previous, next);
  form.append(navigation);
  let position = 0;

  function save() {
    const values = Object.fromEntries(kept.map((control) => [control.name, control.value]));
    try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), position, values })); } catch {}
  }
  function restore() {
    let draft;
    try { draft = JSON.parse(sessionStorage.getItem(key) ?? localStorage.getItem(key)); } catch {}
    if (!draft || Date.now() - draft.at > 86400000) return;
    for (const control of kept) {
      if (typeof draft.values[control.name] === 'string') control.value = draft.values[control.name];
    }
    // The secret is typed again, so a resumed entry never starts beyond the licence step.
    position = Math.min(draft.position, 1);
    if (kept.some((control) => control.type !== 'color' && control.value && control.tagName !== 'SELECT')) {
      document.querySelector('#setup-resumed').hidden = false;
    }
  }

  function summarise() {
    summary.replaceChildren();
    for (const control of kept) {
      const value = control.tagName === 'SELECT' ? control.selectedOptions[0].textContent.trim() : control.value.trim();
      if (!value || control.type === 'color') continue;
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = control.labels[0].firstChild.textContent;
      detail.textContent = value;
      detail.dir = 'auto';
      summary.append(term, detail);
    }
  }

  function showStage(focus) {
    stages.forEach((stage, index) => { stage.hidden = index !== position; });
    marks.forEach((mark, index) => {
      mark.classList.toggle('is-done', index < position);
      if (index === position) mark.setAttribute('aria-current', 'step');
      else mark.removeAttribute('aria-current');
    });
    previous.hidden = position === 0;
    next.hidden = position === stages.length - 1;
    if (position === stages.length - 1) summarise();
    if (focus) {
      const heading = stages[position].querySelector('legend, h2');
      heading.tabIndex = -1;
      heading.focus();
    }
  }
  function go(to) {
    position = to;
    showStage(true);
    save();
  }

  // The dates of an existing organisation are only asked for, and then required, when one is taken over.
  const mode = form.querySelector('[name="installationMode"]');
  function applyMode() {
    const existing = mode.value === 'existing';
    form.querySelector('#setup-existing').hidden = !existing;
    for (const name of ['foundedOn', 'operatingFrom']) form.querySelector('[name="' + name + '"]').required = existing;
    const preparing = mode.value === 'preparing';
    form.querySelector('#setup-proofs').hidden = preparing;
    for (const name of ['registration', 'statutes', 'statutesDate']) {
      form.querySelector('[name="' + name + '"]').required = !preparing;
    }
  }
  mode.addEventListener('change', applyMode);
  previous.addEventListener('click', () => go(position - 1));
  function advance() {
    const invalid = [...stages[position].querySelectorAll('input,select,textarea')]
      .find((control) => !control.checkValidity());
    if (invalid) {
      invalid.reportValidity();
      return;
    }
    go(position + 1);
  }
  next.addEventListener('click', advance);
  form.addEventListener('input', save);
  form.addEventListener('submit', (event) => {
    if (position < stages.length - 1) {
      event.preventDefault();
      advance();
      return;
    }
    // Once sent, the draft only lives as long as this tab: nothing stays behind a finished installation,
    // and a refused one is still restored here.
    save();
    try {
      sessionStorage.setItem(key, localStorage.getItem(key));
      localStorage.removeItem(key);
    } catch {}
  });
  form.addEventListener('invalid', (event) => {
    const stage = stages.findIndex((section) => section.contains(event.target));
    if (stage !== -1 && stage !== position) {
      position = stage;
      showStage(false);
    }
  }, true);
  document.querySelector('#setup-restart').addEventListener('click', () => {
    try { localStorage.removeItem(key); sessionStorage.removeItem(key); } catch {}
    form.reset();
    applyMode();
    document.querySelector('#setup-resumed').hidden = true;
    go(0);
  });
  restore();
  applyMode();
  if (form.dataset.step) position = Number(form.dataset.step);
  showStage(false);
}
`;
