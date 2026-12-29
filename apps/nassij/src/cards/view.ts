import { action, button, hidden } from '../identity/view.ts';
import { esc, notice, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { defaultTemplate } from './template.ts';
import type { CardTemplate } from './template.ts';
import { cardState } from './service.ts';
import type { Card, cardDesk, cardPeople, cardPerson } from './service.ts';

export const title: Text = ['Cartes d’adhérent', 'بطاقات المنخرطين'];
const field = (lang: Language, name: string, label: Text, attrs: string) =>
  `<label>${t(lang, label)}<input name="${name}" ${attrs}></label>`;
const states: Record<string, Text> = {
  scheduled: ['À venir','قادمة'], active: ['Active', 'سارية'], expired: ['Expirée', 'منتهية'], replaced: ['Remplacée', 'مستبدلة'],
  lost: ['Perdue', 'مفقودة'], revoked: ['Révoquée', 'ملغاة'],
  'membership-ended': ['Adhésion inactive', 'الانخراط غير سارٍ'], invalid: ['Carte non reconnue', 'البطاقة غير معروفة'],
  pending: ['Photo à examiner', 'صورة قيد المراجعة'], approved: ['Photo approuvée', 'صورة معتمدة'],
  rejected: ['Photo refusée', 'صورة مرفوضة'], resubmit: ['Nouvelle photo demandée', 'مطلوب صورة جديدة'],
  removed: ['Photo retirée', 'أزيلت الصورة'],
};
const date = (s: string) => '<bdi dir="ltr">' + esc(s.slice(0,10)) + '</bdi>';
const path = (id: string) => '/cards/member/' + id;
const label = (lang: Language, state: string) => t(lang, states[state] ?? states.invalid!);
const link = (lang: Language, href: string, text: string) => `<a href="${href}?lang=${lang}">${text}</a>`;

export function verificationPanel(lang: Language, route: string, result?: { state: string; name?: string; expiresOn?: string; kind?:string }, options?: { fields?: string; heading?: Text; focus?: boolean }) {
  const verified = result ? `<p role="status" data-scan-verdict="${result.state === 'active' ? 'ok' : 'denied'}"><strong>${result.kind==='ticket'?t(lang,['E-billet · identification','تذكرة إلكترونية · تحقق'])+' · ':''}${label(lang, result.state)}</strong>
    ${result.name ? ' · <bdi>' + esc(result.name) + '</bdi>' : ''} ${result.expiresOn ? ' · ' + date(result.expiresOn) : ''}</p>` : '';
  return `<section><h2>${t(lang, options?.heading ?? ['Vérifier un titre', 'التحقق من بطاقة أو تذكرة'])}</h2>
    <p>${t(lang, ['Comparez le résultat avec la personne présente. Une copie du QR peut être présentée par un tiers.',
      'قارنوا النتيجة بالشخص الحاضر. يمكن لشخص آخر تقديم نسخة من الرمز.'])}</p>${verified}
    <p>${t(lang, ['Lecteur USB ou Bluetooth en mode clavier : placez le curseur dans le champ Code lu, puis scannez. Entrée valide le formulaire.', 'قارئ USB أو بلوتوث في وضع لوحة المفاتيح: ضعوا المؤشر في حقل الرمز المقروء ثم امسحوا الرمز. يؤكد مفتاح الإدخال النموذج.'])}</p>
    <div data-camera="scan"><video playsinline muted hidden></video>
    <button type="button" data-camera-start>${t(lang, ['Ouvrir la caméra', 'تشغيل الكاميرا'])}</button>
    <button type="button" data-camera-stop hidden>${t(lang, ['Arrêter la caméra', 'إيقاف الكاميرا'])}</button>
    <label>${t(lang, ['Lire une image QR', 'قراءة صورة الرمز'])}<input type="file" accept="image/*" data-qr-file></label><p data-camera-status role="status"></p>
    ${action(lang, route, (options?.fields ?? '') + field(lang, 'code', ['Code lu', 'الرمز المقروء'],
      'required maxlength="100" autocomplete="off" dir="ltr"' + (result || options?.focus ? ' autofocus' : '')) + button(lang, ['Vérifier', 'تحقق']))}</div></section>`;
}

export function deskPage(lang: Language, desk: Awaited<ReturnType<typeof cardDesk>>,
  people: Awaited<ReturnType<typeof cardPeople>>, result?: { state: string; name?: string; expiresOn?: string; kind?:string }, advanced = false) {
  const entries = people.map((person) => `<li>${link(lang, path(person.id), esc(person.name))}
    ${person.pending ? ' · ' + label(lang, 'pending') : ''}</li>`).join('');
  const verify = desk.verify ? verificationPanel(lang, '/cards/verify', result) : '';
  const batch = desk.manage ? action(lang, '/cards/print',
    field(lang, 'ids', ['Identifiants de cartes à imprimer sur A4 (séparés par un espace)',
      'معرفات البطاقات لطباعة A4 (تفصل بمسافة)'], 'required maxlength="900" dir="ltr"') +
    button(lang, ['Préparer la planche A4', 'تحضير صفحة A4'])) : '';
  const operations = advanced ? '<p>' + link(lang, '/cards/pro', t(lang,['Pointage et accès','الحضور والدخول'])) + '</p>' : '';
  const scannerAdmin = desk.scanAdmin ? '<p>' + link(lang, '/cards/scanners', t(lang,['Comptes de scan','حسابات المسح'])) + '</p>' : '';
  const templates = desk.manage ? '<p>'+link(lang,'/cards/template',t(lang,['Modèle de carte','نموذج البطاقة']))+'</p>' : '';
  const retention = desk.manage ? '<p>'+link(lang,'/cards/retention',t(lang,['Conservation des cartes','حفظ البطاقات']))+'</p>' : '';
  return operations + templates + retention + scannerAdmin + verify + batch + `<section><h2>${t(lang, ['Dossiers', 'الملفات'])}</h2><ul>${entries}</ul></section>`;
}

export function memberCardPage(lang: Language, person: string, data: Awaited<ReturnType<typeof cardPerson>>,
  manage: boolean, photosEnabled: boolean, error?: string) {
  const list = data.cards.map((card) => `<li>${link(lang, '/cards/show/' + card.id, date(card.expires_on))}
     · ${label(lang, cardState(card))}${manage ? ' · <bdi>' + card.id + '</bdi>' : ''}${manage && card.state === 'issued' ? `<details><summary>${t(lang, ['Signaler ou retirer', 'إبلاغ أو سحب'])}</summary>
     ${action(lang, '/cards/command', hidden('person', person) + hidden('card', card.id) +
       field(lang, 'reason', ['Motif', 'السبب'], 'required maxlength="120"') +
       `<button name="action" value="lost">${t(lang, ['Déclarer perdue', 'إبلاغ عن فقدان'])}</button>
        <button name="action" value="revoke">${t(lang, ['Révoquer', 'إلغاء'])}</button>`)}</details>` : ''}</li>`).join('');
  const issue = manage && data.active ? action(lang, '/cards/command', hidden('action','issue') + hidden('person', person) +
    field(lang, 'end', ['Dernier jour de validité', 'آخر يوم للصلاحية'], 'type="date" required') +
    '<p>' + t(lang, ['La nouvelle carte remplace la carte précédente.', 'تحل البطاقة الجديدة محل البطاقة السابقة.']) + '</p>' +
    button(lang, ['Émettre ou renouveler la carte', 'إصدار البطاقة أو تجديدها'])) : '';
  const review = data.photo?.pending && manage ? `<img class="card-portrait" src="/cards/photo/${person}/pending" alt="${t(lang,
    ['Photo soumise', 'الصورة المقدمة'])}">
    ${action(lang, '/cards/command', hidden('action','photo-decision') + hidden('person',person) +
    hidden('version', data.photo.version_id!) + field(lang, 'reason', ['Motif du refus ou de la demande', 'سبب الرفض أو الطلب'], 'maxlength="300"') +
    `<button name="decision" value="approved">${t(lang, ['Approuver', 'اعتماد'])}</button>
       <button name="decision" value="rejected">${t(lang, ['Refuser', 'رفض'])}</button>
       <button name="decision" value="resubmit">${t(lang, ['Demander une autre photo', 'طلب صورة أخرى'])}</button>`)}` : '';
  const upload = data.submit && photosEnabled ? `<div data-camera="photo"><video playsinline muted hidden></video>
    <button type="button" data-camera-start>${t(lang, ['Ouvrir la caméra', 'تشغيل الكاميرا'])}</button>
    <button type="button" data-camera-take hidden>${t(lang, ['Prendre la photo', 'التقاط الصورة'])}</button>
    <button type="button" data-camera-stop hidden>${t(lang, ['Arrêter la caméra', 'إيقاف الكاميرا'])}</button>
    <p data-camera-status role="status"></p>
    <form class="panel" method="post" enctype="multipart/form-data" action="${path(person)}/photo?lang=${lang}">
      <label>${t(lang, ['Sélectionner une photo (4 Mio maximum)', 'اختيار صورة (4 ميبيبايت كحد أقصى)'])}
      <input required type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>
      <canvas width="160" height="160" hidden></canvas>
      <label>${t(lang, ['Recadrage horizontal', 'الاقتصاص الأفقي'])}<input name="x" type="range" min="0" max="100" value="50"></label>
      <label>${t(lang, ['Recadrage vertical', 'الاقتصاص العمودي'])}<input name="y" type="range" min="0" max="100" value="50"></label>
      ${button(lang, ['Proposer la photo', 'اقتراح الصورة'])}
    </form></div>` : '';
  const remove = manage && (data.photo?.pending || data.photo?.approved) ? action(lang, '/cards/command',
    hidden('action','photo-remove') + hidden('person',person) +
    field(lang, 'reason', ['Motif de suppression de la photo', 'سبب حذف الصورة'], 'required maxlength="120"') +
    button(lang, ['Supprimer les photos du dossier', 'حذف صور الملف'])) : '';
  return notice(lang, error) + `<p>${link(lang, '/cards', t(lang,title))}</p>
    <section><h2>${t(lang, ['Cartes émises', 'البطاقات الصادرة'])}</h2><ul>${list}</ul>${issue}</section>
    <section><h2>${t(lang, ['Photographie', 'الصورة'])}</h2>
    ${data.photo ? '<p>' + label(lang, data.photo.decision) + (data.photo.reason ? ' · ' + esc(data.photo.reason) : '') + '</p>' : ''}
    ${data.photo?.approved ? `<img class="card-portrait" src="/cards/photo/${person}" alt="${t(lang,['Photo actuelle','الصورة الحالية'])}">` : ''}
    ${upload}${review}${remove}</section>`;
}

export function printCards(lang: Language, rows: readonly Card[], organisation: string, logo: boolean, a4: boolean, model:CardTemplate=defaultTemplate, preview=false) {
  const cards = rows.map((card) => {
    const active = preview || cardState(card) === 'active';
    const subtitle = lang==='ar' ? model.subtitle_ar : model.subtitle_fr;
    const picture = model.show_photo && active && (card.has_photo || preview) ? preview ? `<div class="print-photo photo-placeholder">${t(lang,['Photo','صورة'])}</div>` : `<img class="print-photo" src="/cards/photo/${card.person_id}" alt="">` : '';
    return `<article class="member-card ${model.layout === 'compact' ? 'card-compact' : 'card-classic'}${subtitle ? ' card-has-subtitle' : ''}"><header>${logo && model.show_logo ? `<img src="/cards/logo?lang=${lang}" alt="">` : ''}
    <div><strong>${esc(organisation)}</strong><br>${t(lang, ['Carte d’adhérent', 'بطاقة منخرط'])}${subtitle ? '<br><span class="card-subtitle">'+esc(subtitle)+'</span>' : ''}</div></header>
    <div class="card-body">${picture}<div><bdi class="member-name">${esc(card.name)}</bdi>
    <div>${t(lang, ['Adhérent', 'المنخرط'])} · <bdi>${esc(card.person_id.slice(0, 13).toUpperCase())}</bdi></div>
    <div>${t(lang, ['Carte', 'البطاقة'])} · <bdi>${esc(card.id.slice(0, 12).toUpperCase())}</bdi></div>
    <div>${date(card.issued_at)} – ${date(card.expires_on)}</div>
    ${preview ? '<strong class="preview-warning">'+t(lang,['APERÇU NON VALABLE','معاينة غير صالحة'])+'</strong>' : !active ? '<strong>' + label(lang,cardState(card)) + '</strong>' : ''}</div>
    ${active ? `<img class="print-qr" src="${preview ? '/cards/template/preview-qr.png' : '/cards/show/'+card.id+'/qr.png'}" alt="${t(lang,preview?['QR synthétique','رمز اصطناعي']:['QR de la carte','رمز البطاقة'])}">` : ''}</div></article>`;
  }).join('');
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"><title>${t(lang,title)}</title>
  <link rel="stylesheet" href="/cards/cards.css?print=1${a4 ? '&amp;paper=a4' : ''}"></head><body class="card-print">
  <main><h1>${t(lang,title)}</h1><p>${t(lang,preview?['Aperçu fictif non valable pour un contrôle.','معاينة افتراضية غير صالحة للتحقق.']:['Imprimez à 100 % ou choisissez Enregistrer en PDF.','اطبعوا بنسبة 100٪ أو اختاروا الحفظ بصيغة PDF.'])}</p>${preview ? `<a href="/cards/template?lang=${lang}">${t(lang,['Retour au modèle','العودة إلى النموذج'])}</a>` : `<button type="button" data-print>${t(lang,['Imprimer','طباعة'])}</button>`}
  <section class="print-cards" aria-label="${t(lang,title)}">${cards}</section></main><script src="/cards/camera.js" defer></script></body></html>`;
}

export const style = (a4: boolean, colour = '#28523e') => `
.card-print{font:16px system-ui,sans-serif;margin:1rem;color:#193727}.card-portrait{max-width:8rem;border-radius:.4rem}
video,canvas{max-width:100%;display:block} [hidden]{display:none!important}
.print-cards{display:grid;grid-template-columns:repeat(auto-fit,85.6mm);gap:${a4 ? '4mm' : '0'};max-width:${a4 ? '190mm' : '85.6mm'}}
.member-card{width:85.6mm;height:53.98mm;box-sizing:border-box;padding:3mm;display:grid;grid-template-rows:14mm auto;
  border:1px solid ${colour};border-radius:3mm;font-size:9pt;break-inside:avoid;background:#fff;color:#182d26}
.member-card header{display:flex;align-items:center;gap:2mm;border-bottom:1px solid ${colour};min-width:0}
.member-card header div,.member-name{overflow-wrap:anywhere}.member-name{display:block;font-size:10pt;font-weight:bold}
.member-card header img{width:12mm;height:10mm;object-fit:contain}.card-body{display:flex;align-items:center;gap:2mm;line-height:1.25}
.card-body div{min-width:0}.print-photo{width:15mm;height:19mm;object-fit:cover;border-radius:2mm}
.print-qr{width:19mm;height:19mm;margin-inline-start:auto;flex:none}
.card-subtitle{font-size:8pt}.card-compact{grid-template-rows:16mm auto}.card-compact .print-photo{width:12mm;height:15mm}.card-has-subtitle{grid-template-rows:17mm auto}
.photo-placeholder{display:grid;place-items:center;background:#e5e7eb;color:#374151;border:1px solid #6b7280}
.preview-warning{display:block;color:#991b1b;font-size:7pt}

[data-scan-desk] [data-scan-verdict]{border:2px solid currentColor;border-radius:.5rem;padding:.75rem;font-weight:600;overflow-wrap:anywhere}
[data-scan-desk] [data-scan-verdict="ok"]{color:#14532d;background:#f0fdf4}
[data-scan-desk] [data-scan-verdict="denied"]{color:#991b1b;background:#fef2f2}
[data-scan-desk] [data-scan-verdict="repeat"]{color:#374151;background:#f3f4f6}
[data-scan-tools]{display:flex;flex-wrap:wrap;align-items:center;gap:.75rem;padding:.5rem 0}
[data-scan-tools][hidden]{display:none}
[data-scan-desk]:fullscreen{background:#fff;color:#18212b;overflow:auto;padding:1rem}
[data-scan-desk] input,[data-scan-desk] select{max-width:100%;min-width:0}

@page{size:${a4 ? 'A4' : '85.6mm 53.98mm'};margin:${a4 ? '10mm' : '0'}}
@media print{.card-print{margin:0}.card-print h1,.card-print main>p,.card-print main>button{display:none}.print-cards{grid-template-columns:${a4 ? 'repeat(2,85.6mm)' : '85.6mm'}}}
`;

type Choice = { id: string; label: string };

export function proScanOutcome(lang: Language, result?: Awaited<ReturnType<typeof import('./pro.ts').operateProCard>>) {
  const messages: Record<string,Text> = {
    allowed: ['Autorisé','مسموح'], 'already-entered': ['Entrée déjà enregistrée','الدخول مسجل مسبقاً'],
    'point-closed': ['Poste fermé','نقطة الدخول مغلقة'], 'invalid-card': ['Carte inactive ou inconnue','البطاقة غير سارية أو مجهولة'],
    'outside-hours': ['Hors créneau','خارج الوقت المحدد'], 'not-eligible': ['Conditions non remplies','الشروط غير مستوفاة'],
  };
  return !result ? '' : 'secret' in result ? `<p role="status">${t(lang, ['Jeton du terminal à copier maintenant.',
    'انسخوا رمز الجهاز الآن.'])} <code dir="ltr">${esc(typeof result.secret === 'string' ? result.secret : '')}</code></p>` :
    'reason' in result && result.reason ? `<p role="status" data-scan-verdict="${'allowed' in result && result.allowed ? 'ok' : 'denied'}">${t(lang,messages[result.reason] ?? messages['invalid-card']!)}</p>` :
    `<p role="status" data-scan-verdict="${'alreadyRecorded' in result && result.alreadyRecorded ? 'repeat' : 'ok'}">${'provisional' in result && result.provisional
      ? t(lang,['Arrivée en attente de pointage statutaire.','الوصول قيد تثبيت الحضور القانوني.'])
      : 'alreadyRecorded' in result && result.alreadyRecorded ? t(lang,['Déjà enregistré.','مسجل مسبقاً.']) :
        t(lang,['Enregistré.','تم التسجيل.'])}</p>`;

}

export function proPage(lang: Language, data: Awaited<ReturnType<typeof import('./pro.ts').proCardDesk>>,
  result?: Awaited<ReturnType<typeof import('./pro.ts').operateProCard>>, error?: string,
  selection?: { action: string; target: string }) {
  const select = (name: string, text: Text, items: readonly Choice[], optional = false, selected?: string) =>
    `<label>${t(lang,text)}<select name="${name}"${optional ? '' : ' required'}>
    <option value="">${t(lang,['Choisir','اختيار'])}</option>${items.map((item) =>
      `<option value="${esc(item.id)}"${item.id === selected ? ' selected' : ''}>${esc(item.label)}</option>`).join('')}</select></label>`;
  const form = (kind: string, body: string, text: Text) =>
    action(lang, '/cards/pro', hidden('action',kind) + body + button(lang,text));
  const points = data.points.filter((point) => !point.disabled_at)
    .map((point) => ({ id: point.id, label: point.zone + ' · ' + point.label }));
  const scanner = (kind: string, fieldName: string, text: Text, choices: readonly Choice[]) => {
    const selected = selection?.action === kind && choices.some((choice) => choice.id === selection.target)
      ? selection.target : undefined;
    return choices.length ? `<details${selected ? ' open' : ''}><summary>${t(lang,text)}</summary><div data-camera="scan">
      <video playsinline muted hidden></video>
      <button type="button" data-camera-start>${t(lang,['Ouvrir la caméra','تشغيل الكاميرا'])}</button>
      <button type="button" data-camera-stop hidden>${t(lang,['Arrêter la caméra','إيقاف الكاميرا'])}</button>
      <label>${t(lang,['Lire une image QR','قراءة صورة الرمز'])}<input type="file" accept="image/*" data-qr-file></label>
      <p data-camera-status role="status"></p>
      ${form(kind, select(fieldName,text,choices,false,selected) + field(lang,'code',['Code lu','الرمز المقروء'],
        'required maxlength="100" autocomplete="off" dir="ltr"' + (selected ? ' autofocus' : '')), ['Valider le scan','تأكيد المسح'])}</div></details>` : '';
  };
  const outcome = proScanOutcome(lang,result);
  const arrivals = data.arrivals.map((item) => {
    const meeting = data.openMeetings.find((candidate) => candidate.id === item.meeting_id);
    return `<li><bdi>${esc(item.name)}</bdi> · ${esc(item.minute)} · ${esc(meeting?.label ?? '')}</li>`;
  }).join('');
  const readerHint = (data.sessions.length || data.openMeetings.length || (data.admissions && data.events.length) || (data.check && points.length)) ? '<p>' + t(lang, ['Lecteur USB ou Bluetooth en mode clavier : sélectionnez le poste ou la séance, placez le curseur dans le champ Code lu et scannez ; Entrée valide le formulaire.', 'قارئ USB أو بلوتوث في وضع لوحة المفاتيح: اختاروا نقطة الدخول أو الحصة، ضعوا المؤشر في حقل الرمز المقروء ثم امسحوا الرمز؛ يؤكد مفتاح الإدخال النموذج.']) + '</p>' : '';
  const ordinary = readerHint + scanner('scan-session','target',['Pointer une séance de groupe','تسجيل حضور حصة الفوج'],data.sessions) +
    scanner('scan-meeting','target',['Relever les arrivées en réunion','تسجيل الوصول إلى اجتماع'],data.openMeetings) +
    (arrivals ? `<details><summary>${t(lang,['Arrivées à vérifier pour le pointage statutaire','وصول ينتظر تحقق الحضور القانوني'])}</summary>
    <ul>${arrivals}</ul></details>` : '') +
    (data.admissions ? scanner('admit-event','target',['Contrôler une entrée à l’événement','التحقق من دخول الفعالية'],data.events) : '') +
    (data.check ? scanner('access.scan','point',['Contrôler l’accès à un poste','التحقق من الدخول عبر نقطة'],points) : '');
  const manual = data.check && points.length ? form('access.manual',
    select('point',['Poste','نقطة الدخول'],points) + select('person',['Adhérent vérifié','منخرط تم التحقق منه'],data.people) +
    field(lang,'reference',['Motif et preuve du contrôle manuel','سبب وإثبات التحقق اليدوي'],'required maxlength="120"'),
    ['Vérifier manuellement','تحقق يدوياً']) : '';
  const administration = data.manage ? `<section><h2>${t(lang,['Zones et terminaux','المناطق والأجهزة'])}</h2>
    ${form('point.add', field(lang,'label',['Nom du poste','اسم نقطة الدخول'],'required maxlength="120"') +
      field(lang,'zone',['Zone','المنطقة'],'required maxlength="120"') +
      field(lang,'starts',['Début, heure d’Algérie','البداية بتوقيت الجزائر'],'type="time" required') +
      field(lang,'ends',['Fin, heure d’Algérie','النهاية بتوقيت الجزائر'],'type="time" required') +
      select('scope',['Personnes autorisées','الأشخاص المصرح لهم'],[
        { id:'members', label:t(lang,['Adhérents actifs','المنخرطون النشطون']) },
        { id:'person', label:t(lang,['Personne précise','شخص محدد']) },
        { id:'group', label:t(lang,['Groupe','فوج']) },
        { id:'offer', label:t(lang,['Participants inscrits','المشاركون المسجلون']) },
      ]) + select('scope_person',['Personne','الشخص'],data.people,true) +
      select('scope_group',['Groupe','الفوج'],data.groups,true) +
      select('scope_offer',['Campagne','الحملة'],data.events,true), ['Créer le poste','إنشاء نقطة الدخول'])}
    ${points.length ? form('point.close', select('point',['Poste','نقطة الدخول'],points), ['Fermer le poste','إغلاق النقطة']) : ''}
    ${points.length ? form('terminal.add', select('point',['Poste','نقطة الدخول'],points) +
      field(lang,'label',['Nom du terminal','اسم الجهاز'],'required maxlength="120"'), ['Autoriser un terminal','ترخيص جهاز']) : ''}
    ${data.terminals.some((x) => !x.revoked_at) ? form('terminal.revoke', select('terminal',['Terminal','الجهاز'],
      data.terminals.filter((x) => !x.revoked_at).map((x) => ({ id:x.id,label:x.point+' · '+x.label }))),
      ['Révoquer le terminal','إلغاء ترخيص الجهاز']) : ''}
    <p>${link(lang, '/cards/equipment', t(lang,['Catalogue et équipements de lecture','دليل وأجهزة القراءة']))}</p>
    <p>${link(lang, '/cards/pro/statistics', t(lang,['Rapport de fréquentation filtrable','تقرير وتيرة الدخول قابل للتصفية']))}</p>
    </section>` : '';
  return notice(lang,error) + outcome + ordinary + manual + administration;
}

export function statisticsPage(lang: Language, data: Awaited<ReturnType<typeof import('./statistics.ts').accessStatistics>>) {
  const reasons: Record<string, Text> = {
    'point-closed': ['Poste fermé','نقطة الدخول مغلقة'],
    'invalid-card': ['Carte inactive ou inconnue','بطاقة غير سارية أو مجهولة'],
    'outside-hours': ['Hors créneau','خارج الوقت المحدد'],
    'not-eligible': ['Conditions non remplies','الشروط غير مستوفاة'],
    other: ['Autre motif','سبب آخر'],
  };
  const counts = (rows: readonly { label: string; allowed: number; refused: number }[], heading: Text) =>
    `<table><caption>${t(lang,heading)}</caption><thead><tr><th scope="col">${t(lang,heading)}</th>
    <th scope="col">${t(lang,['Autorisations','السماح'])}</th><th scope="col">${t(lang,['Refus','الرفض'])}</th></tr></thead>
    <tbody>${rows.map((row) => `<tr><th scope="row"><bdi>${esc(row.label)}</bdi></th><td>${row.allowed}</td><td>${row.refused}</td></tr>`).join('')}</tbody></table>`;
  const points = data.points.map((point) => `<option value="${esc(point.id)}"${point.id === data.point ? ' selected' : ''}>
    ${esc(point.zone + ' · ' + point.label)}</option>`).join('');
  const selectedMissing = data.point && !data.points.some((point) => point.id === data.point);
  return `<p>${link(lang,'/cards/pro',t(lang,['Retour au contrôle d’accès','العودة إلى مراقبة الدخول']))}</p>
    <section><form method="get" action="/cards/pro/statistics">${hidden('lang',lang)}
      <label>${t(lang,['Période glissante (jours)','الفترة المتحركة (أيام)'])}<select name="days">
      ${[7,30,90].map((n) => `<option value="${n}"${n === data.requestedDays ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>${t(lang,['Zone (nom exact, facultatif)','المنطقة (الاسم الدقيق، اختياري)'])}
      <input name="zone" maxlength="120" value="${esc(data.zone)}"></label>
      <label>${t(lang,['Poste','نقطة الدخول'])}<select name="point"><option value="">${t(lang,['Tous','الكل'])}</option>
      ${selectedMissing ? `<option selected value="${esc(data.point)}">${esc(data.point)}</option>` : ''}${points}</select></label>
      ${button(lang,['Afficher','عرض'])}</form>
      ${data.pointListLimited ? `<p>${t(lang,['Liste limitée à 200 postes ; filtrez par nom de zone pour inclure les autres postes.',
        'القائمة محدودة بـ 200 نقطة؛ صفّوا باسم المنطقة لتشملوا النقاط الأخرى.'])}</p>` : ''}
      <p>${t(lang,['Période maximale effective (jours) selon la conservation configurée :',
        'أقصى فترة فعلية (أيام) حسب مدة الاحتفاظ المضبوطة:'])} ${data.effectiveDays}</p>
      <p>${t(lang,['Décompte des décisions conservées, et non des personnes uniques ou des passages physiques. Heures d’Algérie.',
        'عدد القرارات المحفوظة وليس عدد الأشخاص الفريدين أو عمليات الدخول الفعلية. بتوقيت الجزائر.'])}</p>
      <p><strong>${data.total.allowed}</strong> ${t(lang,['autorisations','سماح'])} ·
      <strong>${data.total.refused}</strong> ${t(lang,['refus','رفض'])}</p>
      ${data.daily.length ? counts(data.daily.map((row) => ({ label:row.day,...row })),['Par jour','حسب اليوم']) :
        `<p role="status">${t(lang,['Aucune décision conservée pour ces filtres.','لا توجد قرارات محفوظة لهذه الفلاتر.'])}</p>`}
      ${counts(data.hourly.map((row) => ({ label:String(row.hour).padStart(2,'0') + ':00',...row })),['Par heure','حسب الساعة'])}
      <h2>${t(lang,['Motifs de refus','أسباب الرفض'])}</h2>
      <ul>${data.reasons.map((row) => `<li>${t(lang,reasons[row.reason] ?? reasons.other!)} : ${row.count}</li>`).join('')}</ul>
    </section>`;
}

