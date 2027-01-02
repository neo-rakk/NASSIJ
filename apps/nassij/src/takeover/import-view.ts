import { card, emptyState, stats, table } from '../../../../packages/ui/src/kit.ts';
import { dinars } from '../finance/money.ts';
import { esc, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { Issue, IssueCode } from './import-check.ts';
import type { Domain } from './import-domains.ts';
import type { Mapping } from './import-mapping.ts';
import type { Preview } from './import-preview.ts';
import { provenances } from './records.ts';
import { maxRows } from './import-sheet.ts';

export const messages: Record<IssueCode, Text> = {
  MISSING: ['Valeur obligatoire absente.', 'قيمة إلزامية ناقصة.'],
  TOO_LONG: ['Texte trop long.', 'النص طويل جدا.'],
  BAD_DATE: ['Date illisible : écrivez jour/mois/année.', 'تاريخ غير مقروء: اكتبوا يوم/شهر/سنة.'],
  FUTURE_DATE: ['Cette date ne peut pas être à venir.', 'لا يمكن أن يكون هذا التاريخ في المستقبل.'],
  BAD_AMOUNT: ['Montant illisible ou nul : écrivez par exemple 1500,00.', 'مبلغ غير مقروء أو منعدم: اكتبوا مثلا 1500,00.'],
  DUPLICATE_IN_FILE: ['Ligne en double dans le fichier.', 'سطر مكرر في الملف.'],
  ALREADY_PRESENT: ['Déjà enregistré dans NASSIJ.', 'مسجل من قبل في نسيج.'],
  SIMILAR_PERSON: ['Une fiche porte déjà ce nom : la reprise lui sera rattachée. Vérifiez que c’est la même personne.',
    'توجد بطاقة بهذا الاسم: سيربط بها الاسترجاع. تأكدوا أنه نفس الشخص.'],
  OWN_RECORD: ['Cette ligne vous concerne ou concerne un proche : une autre personne doit la reprendre.',
    'هذا السطر يخصكم أو يخص قريبا: يجب أن يسترجعه شخص آخر.'],
  UNKNOWN_PERSON: ['Aucune fiche à ce nom : reprenez d’abord les adhérents.', 'لا توجد بطاقة بهذا الاسم: استرجعوا المنخرطين أولا.'],
  AMBIGUOUS_PERSON: ['Plusieurs fiches à ce nom : ajoutez la date de naissance ou départagez-les.',
    'توجد عدة بطاقات بهذا الاسم: أضيفوا تاريخ الميلاد أو افصلوا بينها.'],
  UNKNOWN_ACCOUNT: ['Compte absent du plan de comptes.', 'الحساب غير موجود في مخطط الحسابات.'],
  ACCOUNT_KIND: ['La nature de ce compte ne convient pas à cette reprise.', 'طبيعة هذا الحساب لا تناسب هذا الاسترجاع.'],
  ONE_SIDE: ['Indiquez un débit ou un crédit, et un seul.', 'أدخلوا مدينا أو دائنا، واحدا فقط.'],
  REPRESENTATIVE_REQUIRED: ['Personne mineure sans représentant légal indiqué.', 'قاصر دون ذكر الممثل الشرعي.'],
  GROUP_SEASON: ['Un groupe et sa saison vont ensemble.', 'يذكر الفوج مع موسمه.'],
  UNKNOWN_SECTION: ['Section inconnue : reprenez d’abord les sections.', 'فرع غير معروف: استرجعوا الفروع أولا.'],
  UNKNOWN_GROUP: ['Groupe ou saison inconnu dans cette section : reprenez d’abord les sections et groupes.', 'فوج أو موسم غير معروف في هذا الفرع: استرجعوا الفروع والأفواج أولا.'],
  BAD_TIME: ['Horaire invalide : indiquez HH:MM avec une heure de fin postérieure au début.', 'توقيت غير صالح: أدخلوا HH:MM مع وقت نهاية بعد البداية.'],
  UNKNOWN_STATE: ['Indiquez bon, usé, dégradé ou non constaté.', 'اذكروا: جيدة، مستعمل، متضرر أو غير معاين.'],
  BAD_QUANTITY: ['La quantité est un nombre entier d’au moins 1.', 'الكمية عدد صحيح لا يقل عن 1.'],
  UNKNOWN_KIND: ['Nature non reconnue : voyez la liste dans le titre de la colonne.', 'طبيعة غير معروفة: انظروا القائمة في عنوان العمود.'],
  EXPIRED: ['Cette qualification n’est plus valable : elle n’est pas reprise.', 'انتهت صلاحية هذا المؤهل: لا يسترجع.'],
};
const severity = (lang: Language, issue: Issue) =>
  t(lang, issue.severity === 'error' ? ['À corriger', 'للتصحيح'] : ['À vérifier', 'للتحقق']);

function uploadForm(lang: Language, domain: Domain, mappings:Mapping[]=[], selected?:string) {
  return `<form method="post" enctype="multipart/form-data" action="/takeover/import/${domain.code}?lang=${lang}">
<label>${t(lang, ['Fichier CSV ou Excel (.xlsx)', 'ملف CSV أو Excel (.xlsx)'])}<input type="file" name="file" required accept=".csv,.xlsx"></label>
${mappings.length?`<label>${t(lang,['Correspondance de colonnes','مطابقة الأعمدة'])}<select name="mappingId"><option value="">${t(lang,['Modèle standard','النموذج القياسي'])}</option>${mappings.map(m=>`<option value="${esc(m.id)}"${m.id===selected?' selected':''}>${esc(m.label)}</option>`).join('')}</select></label>`:''}
<button>${t(lang, ['Vérifier le fichier', 'فحص الملف'])}</button>
<button class="nj-btn is-secondary" name="output" value="csv">${t(lang, ['Télécharger le rapport', 'تنزيل التقرير'])}</button></form>`;
}

const provenanceLabels: Record<(typeof provenances)[number], Text> = {
  original: ['Original', 'الأصل'], 'certified-copy': ['Copie certifiée', 'نسخة مصادق عليها'], copy: ['Copie', 'نسخة'],
  register: ['Registre tenu par l’organisation', 'سجل يمسكه التنظيم'], declaration: ['Déclaration', 'تصريح'],
};

function choice(lang: Language, name: string, label: Text, values: [string, string][]) {
  return `<label>${t(lang, label)}<select name="${name}" required><option value="">—</option>` +
    values.map(([value, text]) => `<option value="${esc(value)}">${esc(text)}</option>`).join('') + '</select></label>';
}

// Recording asks for the same file again: nothing of it was kept, and only what was checked is accepted.
function recordForm(lang: Language, report: Preview) {
  if (report.refused || !report.rows.length || report.missing.length) return '';
  if (!report.declared) {
    return `<p class="notice">${t(lang, ['Pour enregistrer, déclarez d’abord la reprise de l’existant.', 'للتسجيل، صرحوا أولا باسترجاع الموجود.'])}
<a href="/takeover?lang=${lang}">${t(lang, ['Reprise de l’existant', 'استرجاع الموجود'])}</a></p>`;
  }
  const side = lang === 'ar' ? 1 : 0;
  const account = (name: string, label: Text, kind: string) => choice(lang, name, label,
    report.accounts.filter((entry) => entry.kind === kind).map((entry) => [entry.id, entry.code + ' · ' + entry.label]));
  const accounts = report.domain.code === 'receivables'
    ? account('receivableAccountId', ['Compte des créances', 'حساب المستحقات'], 'receivable') +
      account('openingAccountId', ['Compte de contrepartie d’ouverture', 'الحساب المقابل للافتتاح'], 'other') : '';
  const agree = report.issues.length ? `<label><input type="checkbox" name="agree" value="yes" required> ${t(lang, ['J’ai vérifié les points « à vérifier ».', 'تحققت من النقاط «للتحقق».'])}</label>` : '';
  return card(['Enregistrer la reprise', 'تسجيل الاسترجاع'][side]!,
    `<p>${t(lang, ['Tout le fichier est enregistré, ou rien. Chaque ligne reste « déclarée » jusqu’à sa vérification par une autre personne.',
      'يسجل الملف كله أو لا شيء. يبقى كل سطر «مصرحا به» إلى أن يتحقق منه شخص آخر.'])}</p>
<form method="post" enctype="multipart/form-data" action="/takeover/import/${report.domain.code}/record?lang=${lang}">
<input type="hidden" name="digest" value="${report.digest}">${report.mapping?`<input type="hidden" name="mappingId" value="${esc(report.mapping.id)}">`:``}
<label>${t(lang, ['Même fichier', 'نفس الملف'])}<input type="file" name="file" required accept=".csv,.xlsx"></label>` +
    choice(lang, 'provenance', ['Provenance des informations', 'مصدر المعلومات'],
      provenances.map((value) => [value, provenanceLabels[value][side]!])) + accounts + agree +
    `<button data-confirm="${esc(['Enregistrer ces données reprises ?', 'تسجيل هذه البيانات المسترجعة؟'][side]!)}">${t(lang, ['Enregistrer', 'تسجيل'])}</button></form>`);
}

export function donePage(lang: Language, recette: boolean, recorded: number) {
  return page(lang, ['Reprise enregistrée', 'تم تسجيل الاسترجاع'], `<p role="status">${t(lang, ['Éléments enregistrés : ', 'العناصر المسجلة: '])}<bdi dir="ltr">${recorded}</bdi></p>
<p class="notice">${t(lang, ['Ils restent à vérifier par une autre personne habilitée. Les écritures de soldes et les budgets attendent aussi leur approbation dans les finances.',
  'يجب أن يتحقق منها شخص مؤهل آخر. قيود الأرصدة والميزانيات تنتظر أيضا المصادقة في المالية.'])}</p>
<p><a href="/takeover?lang=${lang}">${t(lang, ['Reprise de l’existant', 'استرجاع الموجود'])}</a> · <a href="/takeover/import?lang=${lang}">${t(lang, ['Retour aux imports', 'العودة إلى الاستيراد'])}</a></p>`,
  recette, '/takeover/import');
}

const notes = (lang: Language) => `<p class="notice">${t(lang, ['La vérification n’enregistre rien. Elle compare le fichier avec ce que NASSIJ connaît déjà. Une valeur absente reste inconnue : n’en inventez pas.',
  'الفحص لا يسجل أي شيء. يقارن الملف بما هو مسجل في نسيج. القيمة الغائبة تبقى مجهولة: لا تختلقوها.'])}</p>`;

export function importPage(lang: Language, recette: boolean, domains: Domain[], code?: string, maps:Record<string,Mapping[]>={}, advanced=false) {
  const list = domains.map((domain) => card(domain.label[lang === 'ar' ? 1 : 0],
    `<p><a href="/takeover/import/${domain.code}/template.csv?lang=${lang}">${t(lang, ['Télécharger le modèle', 'تنزيل النموذج'])}</a></p>` +
    (advanced?`<p><a href="/takeover/import/${domain.code}/mappings?lang=${lang}">${t(lang,['Correspondances enregistrées · Pro','المطابقات المسجلة · Pro'])}</a></p>`:`<p>🔒 ${t(lang,['Pro : correspondances enregistrées','Pro: المطابقات المسجلة'])}</p>`)+
    uploadForm(lang, domain, maps[domain.code]??[]))).join('');
  return page(lang, ['Importer l’existant', 'استيراد الموجود'], notice(lang, code) + notes(lang) +
    `<p>${t(lang, [`Au plus ${maxRows} lignes et 2 Mo par fichier. Dans un classeur, seule la première feuille est lue.`,
      `${maxRows} سطر و2 ميغابايت على الأكثر لكل ملف. في المصنف تقرأ الورقة الأولى فقط.`])}</p>` +
    (list || emptyState(t(lang, ['Aucune reprise ne relève de vos fonctions.', 'لا يدخل أي استرجاع ضمن مهامكم.']))),
  recette, '/takeover/import');
}

export function reportPage(lang: Language, recette: boolean, report: Preview) {
  const of = (text: Text) => text[lang === 'ar' ? 1 : 0];
  const summary = stats([
    { label: of(['Lignes lues', 'الأسطر المقروءة']), value: report.rows.length },
    { label: of(['Lignes sans erreur', 'الأسطر دون خطأ']), value: report.ready, tone: 'ok' },
    { label: of(['Lignes à corriger', 'الأسطر للتصحيح']), value: report.refused, tone: report.refused ? 'danger' : 'neutral' },
  ]);
  const missing = report.missing.length ? `<p class="error" role="alert">${t(lang, ['Colonnes obligatoires absentes : ', 'أعمدة إلزامية ناقصة: '])}${report.missing.map((column) => esc(of(column.label))).join('، ')}</p>` : '';
  const ignored = report.ignored.length ? `<p class="notice">${t(lang, ['Colonnes non reconnues, ignorées : ', 'أعمدة غير معروفة، تم تجاهلها: '])}<bdi>${esc(report.ignored.join(', '))}</bdi></p>` : '';
  const amount = (value: number) => `<bdi dir="ltr">${esc(dinars(value))}</bdi>`;
  const balance = report.totals ? `<p class="${report.totals.debit === report.totals.credit ? 'notice' : 'error'}">${t(lang, ['Total des débits', 'مجموع المدين'])} : ${amount(report.totals.debit)} · ${t(lang, ['Total des crédits', 'مجموع الدائن'])} : ${amount(report.totals.credit)}</p>` : '';
  const shown = report.issues.slice(0, 500);
  const issues = shown.length ? table(of(['Points relevés', 'الملاحظات']),
    [of(['Ligne', 'السطر']), of(['Colonne', 'العمود']), of(['Gravité', 'الدرجة']), of(['Motif', 'السبب'])],
    shown.map((issue) => [String(issue.line), issue.column ? esc(of(issue.column.label)) : '—', severity(lang, issue),
      t(lang, messages[issue.code])])) : '';
  const rest = report.issues.length > shown.length ? `<p>${t(lang, ['La liste complète est dans le rapport téléchargeable.', 'القائمة الكاملة في التقرير القابل للتنزيل.'])}</p>` : '';
  return page(lang, ['Vérification du fichier', 'فحص الملف'], `<p><bdi>${esc(of(report.domain.label))}</bdi></p>` +
    notes(lang) + (report.mapping?`<p>${t(lang,['Correspondance utilisée','المطابقة المستخدمة'])}: <bdi>${esc(report.mapping.label)}</bdi></p>`:'') + missing + ignored + summary + balance + issues + rest + recordForm(lang, report) +
    card(of(['Vérifier à nouveau', 'إعادة الفحص']), uploadForm(lang, report.domain,report.mapping?[report.mapping]:[],report.mapping?.id)) +
    `<p><a href="/takeover/import?lang=${lang}">${t(lang, ['Retour aux imports', 'العودة إلى الاستيراد'])}</a></p>`,
  recette, '/takeover/import');
}

export function mappingPage(lang:Language,recette:boolean,domain:Domain,data:{available:boolean;mappings:Mapping[];more?:boolean;page?:number},error?:string){
  const current=data.page??1;
  const turn=(to:number,fr:string,ar:string)=>`<a href="/takeover/import/${domain.code}/mappings?lang=${lang}&page=${to}">${t(lang,[fr,ar])}</a>`;
  const pages=[current>1?turn(current-1,'Page précédente','الصفحة السابقة'):'',
    data.more?turn(current+1,'Page suivante','الصفحة التالية'):''].filter(Boolean).join(' · ');
  const side=lang==='ar'?1:0;
  const base='/takeover/import/'+domain.code+'/mappings?lang='+lang;
  const form=data.available?`<form class="panel" method="post" action="${base}">
    <input type="hidden" name="action" value="mapping.create">
    <label>${t(lang,['Nom de la correspondance','اسم المطابقة'])}<input name="label" maxlength="80" required></label>
    <p>${t(lang,['Saisissez le titre exact de la colonne dans votre fichier. Les champs obligatoires doivent être associés. Aucune ligne de données ne sera conservée.','أدخلوا عنوان العمود كما في ملفكم. يجب ربط الحقول الإلزامية. لا تحفظ أي أسطر بيانات.'])}</p>
    ${domain.columns.map(c=>`<label>${esc(c.label[side])}${c.required?' *':''}<input name="source.${esc(c.key)}" maxlength="100"${c.required?' required':''}></label>`).join('')}
    <label>${t(lang,['Référence','المرجع'])}<input name="reference" maxlength="120" required></label>
    <button>${t(lang,['Enregistrer la correspondance','حفظ المطابقة'])}</button></form>`: `<p>🔒 Pro · ${t(lang,['Correspondances réutilisables','مطابقات قابلة لإعادة الاستخدام'])}</p>`;
  const list=data.mappings.map(m=>`<li><strong><bdi>${esc(m.label)}</bdi></strong> · ${m.archivedAt?t(lang,['Archivée','مؤرشفة']):t(lang,['Active','نشطة'])}
    <ul>${domain.columns.filter(c=>m.columns[c.key]).map(c=>`<li>${esc(c.label[side])} : <bdi>${esc(m.columns[c.key]!)}</bdi></li>`).join('')}</ul>
    ${!m.archivedAt?`<form method="post" action="${base}"><input type="hidden" name="action" value="mapping.archive">
      <input type="hidden" name="mappingId" value="${esc(m.id)}"><label>${t(lang,['Référence','المرجع'])}<input name="reference" maxlength="120" required></label>
      <button>${t(lang,['Archiver','أرشفة'])}</button></form>`:''}</li>`).join('');
  return page(lang,['Correspondances de colonnes','مطابقات الأعمدة'],notice(lang,error)+
    `<h2>${esc(domain.label[side])}</h2>${form}<section><h2>${t(lang,['Correspondances conservées','المطابقات المحفوظة'])}</h2>
    ${list?`<ul>${list}</ul>`:''}${pages?`<p>${pages}</p>`:''}</section>
    <p><a href="/takeover/import?lang=${lang}">${t(lang,['Retour aux imports','العودة إلى الاستيراد'])}</a></p>` ,recette,'/takeover/import');
}
