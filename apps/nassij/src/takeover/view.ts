import { badge, table } from '../../../../packages/ui/src/kit.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { takeoverDomains } from './domains.ts';
import { domainStates, provenances } from './records.ts';
import type { takeoverRegister, DomainRow } from './queries.ts';

type Data = Awaited<ReturnType<typeof takeoverRegister>>;
const stateNames: Record<string, Text> = {
  todo: ['À reprendre', 'في انتظار الاستلام'], 'in-progress': ['En cours', 'قيد الاستلام'],
  complete: ['Vérifié et clos', 'تم التحقق والإقفال'], 'not-applicable': ['Sans objet', 'لا ينطبق'],
};
const statusNames: Record<string, Text> = {
  declared: ['Déclaré', 'مصرح به'], verified: ['Vérifié', 'متحقق منه'],
  disputed: ['Contesté', 'محل نزاع'], rejected: ['Écarté', 'مرفوض'],
};
const provenanceNames: Record<(typeof provenances)[number], Text> = {
  original: ['Pièce originale', 'وثيقة أصلية'], 'certified-copy': ['Copie certifiée', 'نسخة مطابقة للأصل'],
  copy: ['Copie', 'نسخة'], register: ['Registre de l’organisation', 'سجل المنظمة'],
  declaration: ['Déclaration sans pièce', 'تصريح دون وثيقة'],
};

const governanceKinds: [string, Text][] = [
  ['meeting', ['Assemblée ou réunion passée', 'جمعية أو اجتماع سابق']], ['minutes', ['Procès-verbal', 'محضر']],
  ['decision', ['Décision prise', 'قرار متخذ']], ['delegation', ['Délégation en cours', 'تفويض ساري']],
  ['vacancy', ['Vacance de siège', 'شغور مقعد']], ['item', ['Autre élément', 'عنصر آخر']],
];
const natures: [string, Text][] = [
  ['elected', ['Élection', 'انتخاب']], ['designated', ['Désignation', 'تعيين']], ['interim', ['Intérim', 'إنابة']],
  ['replacement', ['Remplacement', 'استخلاف']],
];
const choose = (lang: Language, name: string, label: Text, entries: [string, Text][], id: string) =>
  `<div class="field"><label for="${id}">${t(lang, label)}</label><select id="${id}" name="${name}" required>` +
  entries.map(([value, text]) => `<option value="${value}">${t(lang, text)}</option>`).join('') + '</select></div>';
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
const form = (lang: Language, back: string, content: string, submit: Text) =>
  `<form class="panel" action="/takeover/command?lang=${lang}" method="post">${hidden('returnTo', back)}${content}` +
  `<button>${t(lang, submit)}</button></form>`;
const proof = (lang: Language, id: string) => field(lang, 'reference', ['Référence de la pièce ou de la décision', 'مرجع الوثيقة أو القرار'],
  `required maxlength="120" id="${id}"`);

const holderFields = (lang: Language, prefix: string, offices: Data['offices']) => offices.length
  ? choose(lang, 'office', ['Fonction concernée', 'الوظيفة المعنية'],
    offices.map((office) => [office.value, [esc(office.fr), esc(office.ar)]]), prefix + '-office')
  : field(lang, 'organ', ['Code de l’organe dans le référentiel', 'رمز الجهاز في المرجع'], `required maxlength="40" dir="ltr" id="${prefix}-organ"`) +
  field(lang, 'function', ['Code de la fonction', 'رمز الوظيفة'], `required maxlength="40" dir="ltr" id="${prefix}-function"`);
const proofFields = (lang: Language, prefix: string) =>
  choose(lang, 'provenance', ['Provenance', 'المصدر'], provenances.map((value) => [value, provenanceNames[value]]), prefix + '-provenance') +
  field(lang, 'evidence', ['Référence de la preuve', 'مرجع الإثبات'], `required maxlength="120" id="${prefix}-evidence"`);

const mandateForm = (lang: Language, back: string, offices: Data['offices']) =>
  `<details><summary>${t(lang, ['Déclarer un mandat en cours', 'التصريح بعهدة جارية'])}</summary>` +
  form(lang, back, hidden('action', 'takeover.mandate') +
    field(lang, 'person', ['Titulaire', 'صاحب العهدة'], 'required maxlength="120" id="mandate-person"') + holderFields(lang, 'mandate', offices) +
    choose(lang, 'nature', ['Origine du mandat', 'أصل العهدة'], natures, 'mandate-nature') +
    field(lang, 'electedOn', ['Date de l’élection ou de la désignation, si établie', 'تاريخ الانتخاب أو التعيين إن كان ثابتا'], 'type="date" id="mandate-elected"') +
    field(lang, 'startsOn', ['Début réel du mandat', 'البداية الفعلية للعهدة'], 'type="date" required id="mandate-start"') +
    field(lang, 'endsOn', ['Fin du mandat', 'نهاية العهدة'], 'type="date" required id="mandate-end"') +
    proofFields(lang, 'mandate'), ['Enregistrer la déclaration', 'حفظ التصريح']) + '</details>';

const obligationForm = (lang: Language, back: string, offices: Data['offices']) =>
  `<details><summary>${t(lang, ['Reprendre une obligation ou une décision non exécutée', 'استلام التزام أو قرار غير منفذ'])}</summary>` +
  form(lang, back, hidden('action', 'takeover.obligation') +
    field(lang, 'title', ['Ce qui reste à faire', 'ما بقي إنجازه'], 'required maxlength="200" id="obligation-title"') +
    holderFields(lang, 'obligation', offices) +
    field(lang, 'originDate', ['Date d’origine, si établie', 'تاريخ المنشأ إن كان ثابتا'], 'type="date" id="obligation-origin"') +
    field(lang, 'dueOn', ['Échéance d’origine, même dépassée', 'الأجل الأصلي ولو انقضى'], 'type="date" required id="obligation-due"') +
    proofFields(lang, 'obligation'), ['Enregistrer', 'حفظ']) + '</details>';

function dates(lang: Language, data: Data) {
  const { takeover } = data;
  const date = (value: string | null) => value ? `<bdi dir="ltr">${esc(value)}</bdi>` : t(lang, ['Non renseignée', 'غير مذكور']);
  const facts = takeover.mode === 'existing' ? '<dl class="nj-facts">' +
    `<dt>${t(lang, ['Constitution de l’organisation', 'تأسيس المنظمة'])}</dt><dd>${date(takeover.foundedOn)}</dd>` +
    `<dt>${t(lang, ['Agrément', 'الاعتماد'])}</dt><dd>${date(takeover.approvedOn)}</dd>` +
    `<dt>${t(lang, ['Mise en exploitation de NASSIJ', 'بدء استغلال نسيج'])}</dt><dd>${date(takeover.operatingFrom)}</dd></dl>`
    : `<p>${t(lang, ['Cette installation a été ouverte pour une organisation nouvelle.', 'فتح هذا التثبيت لمنظمة جديدة.'])}</p>`;
  if (!data.declare) return facts;
  return facts + `<details><summary>${t(lang, ['Déclarer ou corriger les dates', 'التصريح بالتواريخ أو تصحيحها'])}</summary>` +
    form(lang, '/takeover',
      hidden('action', 'takeover.declare') +
      field(lang, 'foundedOn', ['Date réelle de constitution', 'التاريخ الحقيقي للتأسيس'], `type="date" value="${esc(takeover.foundedOn ?? '')}"`) +
      field(lang, 'approvedOn', ['Date de l’agrément', 'تاريخ الاعتماد'], `type="date" value="${esc(takeover.approvedOn ?? '')}"`) +
      field(lang, 'operatingFrom', ['Date de mise en exploitation', 'تاريخ بدء الاستغلال'], `type="date" required value="${esc(takeover.operatingFrom)}"`) +
      proof(lang, 'dates-reference'), ['Enregistrer', 'حفظ']) + '</details>';
}

function overview(lang: Language, data: Data) {
  const name = (row: DomainRow) => {
    const label = esc(t(lang, takeoverDomains[row.code].label));
    return row.record || row.verify ? `<a href="/takeover?lang=${lang}&domain=${row.code}">${label}</a>` : label;
  };
  return table(t(lang, ['Domaines à reprendre', 'المجالات الواجب استلامها']), [
    t(lang, ['Domaine', 'المجال']), t(lang, ['État', 'الحالة']), t(lang, ['Déclarés', 'المصرح بها']),
    t(lang, ['Vérifiés', 'المتحقق منها']), t(lang, ['Contestés', 'محل نزاع']),
  ], data.domains.map((row) => [name(row), badge(t(lang, stateNames[row.state]!), row.state === 'complete' ? 'ok' : 'neutral'),
    String(row.declared), String(row.verified), String(row.disputed)]));
}

function detail(lang: Language, data: Data, row: DomainRow) {
  const back = '/takeover?domain=' + row.code;
  const records = data.records.map((record) => {
    const origin = record.origin_date ? `<bdi dir="ltr">${esc(record.origin_date)}</bdi>` : t(lang, ['inconnue', 'غير معروف']);
    const verify = row.verify && record.status !== 'rejected' ? `<details><summary>${t(lang, ['Vérifier', 'تحقق'])}</summary>` +
      form(lang, back, hidden('action', 'takeover.verify') + hidden('recordId', record.id) +
        choose(lang, 'verdict', ['Résultat du contrôle', 'نتيجة المراقبة'],
          (['verified', 'disputed', 'rejected'] as const).filter((value) => value !== record.status)
            .map((value) => [value, statusNames[value]!]), 'verdict-' + record.id) +
        proof(lang, 'verify-' + record.id), ['Enregistrer le contrôle', 'حفظ المراقبة']) + '</details>' : '';
    return `<li><strong dir="auto">${esc(record.label)}</strong> ${badge(t(lang, statusNames[record.status]!),
      record.status === 'verified' ? 'ok' : record.status === 'disputed' ? 'warn' : 'neutral')}` +
      `<br>${t(lang, ['Date d’origine', 'تاريخ المنشأ'])} : ${origin} · ${t(lang, ['Enregistré le', 'سجل في'])} <bdi dir="ltr">${esc(record.recorded_at.slice(0, 10))}</bdi>` +
      `<br>${t(lang, provenanceNames[record.provenance])} · <bdi>${esc(record.evidence)}</bdi>${verify}</li>`;
  }).join('');
  const extra = !row.record ? '' : row.code === 'governance' ? mandateForm(lang, back, data.offices)
    : row.code === 'obligations' ? obligationForm(lang, back, data.offices) : '';
  const add = row.record ? `<details><summary>${t(lang, ['Ajouter un élément existant', 'إضافة عنصر موجود'])}</summary>` +
    form(lang, back, hidden('action', 'takeover.record') + hidden('domain', row.code) + (row.code === 'governance' ? choose(lang, 'subjectType', ['Nature', 'الطبيعة'], governanceKinds, 'record-kind')
      : hidden('subjectType', 'item')) +
      field(lang, 'label', ['Désignation', 'التسمية'], 'required maxlength="200" id="record-label"') +
      field(lang, 'originDate', ['Date d’origine, si elle est établie', 'تاريخ المنشأ إن كان ثابتا'], 'type="date" id="record-date"') +
      choose(lang, 'provenance', ['Provenance', 'المصدر'], provenances.map((value) => [value, provenanceNames[value]]), 'record-provenance') +
      field(lang, 'evidence', ['Référence de la preuve', 'مرجع الإثبات'], 'required maxlength="120" id="record-evidence"'),
      ['Enregistrer la déclaration', 'حفظ التصريح']) + '</details>' : '';
  const close = row.verify ? `<details><summary>${t(lang, ['Changer l’état du domaine', 'تغيير حالة المجال'])}</summary>` +
    form(lang, back, hidden('action', 'takeover.domain') + hidden('domain', row.code) +
      choose(lang, 'state', ['Nouvel état', 'الحالة الجديدة'], domainStates.map((value) => [value, stateNames[value]!]), 'domain-state') +
      proof(lang, 'domain-reference'), ['Enregistrer', 'حفظ']) + '</details>' : '';
  return `<h2>${t(lang, takeoverDomains[row.code].label)}</h2>` + extra + add + close +
    (records ? `<ul>${records}</ul>` : `<p>${t(lang, ['Aucun élément déclaré.', 'لا يوجد أي عنصر مصرح به.'])}</p>`);
}

export function takeoverPage(lang: Language, recette: boolean, data: Data, error?: string) {
  const body = notice(lang, error) +
    `<p>${t(lang, ['L’installation de NASSIJ ne crée ni l’organisation ni ses mandats. Reprenez ce qui existe, avec ses vraies dates et ses preuves ; ce qui n’est pas établi reste à vérifier.',
      'تثبيت نسيج لا ينشئ المنظمة ولا العهدات. استلموا ما هو موجود بتواريخه الحقيقية وأدلته؛ وما لم يثبت يبقى في انتظار التحقق.'])}</p>` +
    dates(lang, data) + overview(lang, data) + (data.selected ? detail(lang, data, data.selected) : '');
  return page(lang, ['Reprise de l’existant', 'استلام الوضع القائم'], body, recette, '/takeover');
}
