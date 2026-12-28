import type { Language, Text } from '../view.ts';
import { esc, notice, t } from '../view.ts';
import { action, button, hidden } from '../identity/view.ts';
import { proScanOutcome, verificationPanel } from './view.ts';
import type { ScannerPeriod } from './scanner-auth.ts';
import type { scannerDesk, scannerRegister, scannerAdvanced } from './scanners.ts';

export const scannerTitle: Text = ['Contrôle par QR', 'التحقق برمز الاستجابة'];
export const scannerAdminTitle: Text = ['Comptes de scan', 'حسابات المسح'];

const kinds: Record<string,Text> = {
  access:['Accès','الدخول'], session:['Pointage','الحضور'], event:['Admission événementielle','دخول الفعالية'],
};
export function scannerPage(lang: Language, data?: Awaited<ReturnType<typeof scannerDesk>>,
  result?: { state: string; name?: string; expiresOn?: string }, error?: string,
  advanced?: { result?: Awaited<ReturnType<typeof scannerAdvanced>>; selected?: string }) {
  const tools = `<div data-scan-tools hidden>
    <button type="button" data-scan-fullscreen aria-pressed="false">${t(lang,['Plein écran','ملء الشاشة'])}</button>
    <label><input type="checkbox" data-scan-sound> ${t(lang,['Signal sonore du résultat','إشارة صوتية للنتيجة'])}</label>
    <label>${t(lang,['Suffixe clavier','لاحقة لوحة المفاتيح'])}<select data-scan-suffix><option value="Enter">${t(lang,['Entrée','إدخال'])}</option><option value="Tab">${t(lang,['Tabulation (QR complet)','جدولة (رمز مكتمل)'])}</option></select></label>
    </div><p data-scan-feedback role="status" aria-live="polite"></p>`;
  const desk = (content: string) => `<div data-scan-desk>${tools}<div data-scan-content>${content}</div></div>`;
  if (!data) return desk(notice(lang,error));
  const choices = data.scopes.map((item) => {
    const value = item.kind+':'+item.id;
    return `<option value="${esc(value)}"${value === advanced?.selected ? ' selected' : ''}>${t(lang,kinds[item.kind]!)} · ${esc(lang==='ar' ? item.labelAr : item.label)}</option>`;
  }).join('');
  const selection = `<label>${t(lang,['Contrôle autorisé','التحقق المصرح به'])}<select name="scope" required>
    <option value="">${t(lang,['Choisir','اختيار'])}</option>${choices}</select></label>`;
  const scan = data.scopes.length ? proScanOutcome(lang,advanced?.result) +
    verificationPanel(lang,'/scan/advanced',undefined,{ fields:selection, heading:['Pointage ou contrôle','الحضور أو الدخول'], focus:Boolean(advanced?.selected) }) : '';
  return desk(notice(lang,error) + (data.identify ? verificationPanel(lang,'/scan',result) : '') + scan +
    (!data.identify && !data.scopes.length ? `<p>${t(lang,['Aucun contrôle configuré pour ce compte.','لم يضبط أي تحقق لهذا الحساب.'])}</p>` : ''));
}

export function scannerAdminPage(lang: Language, data: Awaited<ReturnType<typeof scannerRegister>>, invitation?: string, error?: string) {
  const field = (name: string, label: Text, attrs: string) => `<label>${t(lang,label)}<input name="${name}" ${attrs}></label>`;
  const local = (value: string | null) => value ? new Date(Date.parse(value.replace(' ','T')+'Z')+3600000).toISOString().slice(0,23) : '';
  const periodFields = (period?: ScannerPeriod) => `<fieldset><legend>${t(lang,['Période facultative (heure d’Algérie)','الفترة الاختيارية (توقيت الجزائر)'])}</legend>
    <label>${t(lang,['Début inclus','البداية مشمولة'])}<input type="datetime-local" step="0.001" name="startsAt" value="${esc(local(period?.valid_from ?? null))}"></label>
    <label>${t(lang,['Fin exclue','النهاية غير مشمولة'])}<input type="datetime-local" step="0.001" name="endsAt" value="${esc(local(period?.valid_until ?? null))}"></label></fieldset>`;
  const periodLabel = (period: ScannerPeriod) => `<bdi>${esc(local(period.valid_from) || '—')} → ${esc(local(period.valid_until) || '—')}</bdi>`;
  const form = (kind: string, account: string, label: Text) => action(lang, '/cards/scanners',
    hidden('action',kind) + hidden('account',account) + button(lang,label));
  const searchForm = data.pro && data.available ? `<form method="get" action="/cards/scanners">${hidden('lang',lang)}<label>${t(lang,['Rechercher un contrôle par nom ou identifiant','البحث عن تحقق بالاسم أو المعرف'])}<input name="q" maxlength="120" value="${esc(data.search)}"></label>${button(lang,['Rechercher','بحث'])}</form>`+(data.limited ? `<p>${t(lang,['100 résultats au plus par type ; affinez la recherche.','100 نتيجة كحد أقصى لكل نوع؛ ضيقوا نطاق البحث.'])}</p>`:'') : '';
  const scopeOptions = data.choices.map((choice) => `<option value="${esc(choice.kind+':'+choice.id)}">${t(lang,kinds[choice.kind]!)} · ${esc(lang==='ar' ? choice.labelAr : choice.label)}</option>`).join('');
  const scopeForm = (account: string) => scopeOptions ? action(lang,'/cards/scanners',
    hidden('action','scope.add')+hidden('account',account)+`<label>${t(lang,['Contrôle à autoriser','التحقق المراد السماح به'])}<select name="scope" required>
    <option value="">${t(lang,['Choisir','اختيار'])}</option>${scopeOptions}</select></label>`+periodFields()+button(lang,['Autoriser','السماح'])) : '';
  const currentScopes = (account: string) => data.scopes.filter((item) => item.account_id === account).map((item) => {
    const choice=data.choices.find((candidate)=>candidate.kind===item.kind&&candidate.id===item.target_id);
    return `<li>${t(lang,kinds[item.kind]!)} · ${esc((lang==='ar' ? choice?.labelAr : choice?.label) ?? item.target_id)} · ${periodLabel(item)}
      ${data.pro && data.available && choice ? action(lang,'/cards/scanners',hidden('action','scope.add')+hidden('account',account)+hidden('kind',item.kind)+hidden('target',item.target_id)+periodFields(item)+button(lang,['Modifier la période','تعديل الفترة'])) : ''}
      ${action(lang,'/cards/scanners',hidden('action','scope.remove')+hidden('account',account)+hidden('kind',item.kind)+hidden('target',item.target_id)+button(lang,['Retirer','إزالة']))}</li>`;
  }).join('');
  const entries = data.rows.map((row) => `<li><bdi>${esc(row.display_name)} · ${esc(row.email)}</bdi>
    · ${t(lang,row.revoked_at ? ['Révoqué','ملغى'] : row.enabled ? ['Activé','مفعّل'] : ['Invitation en attente','دعوة قيد الانتظار'])}
    · ${periodLabel(row)}
    ${!row.revoked_at && data.available ? action(lang,'/cards/scanners',hidden('action','period')+hidden('account',row.account_id)+periodFields(row)+button(lang,['Modifier la période','تعديل الفترة'])) : ''}
    ${row.primary_slot ? ' · ' + t(lang,['Compte réservé pour Gratuit','الحساب المخصص للنسخة المجانية']) : ''}
    ${!row.revoked_at && data.available && !row.primary_slot ? form('primary',row.account_id,['Choisir pour Gratuit','اختيار للنسخة المجانية']) : ''}
    ${!row.revoked_at && data.available && (data.pro || row.primary_slot) ? form('reinvite',row.account_id,['Renouveler l’invitation','تجديد الدعوة']) : ''}
    ${!row.revoked_at && data.pro && data.available ? action(lang,'/cards/scanners',hidden('action','identify')+hidden('account',row.account_id)+hidden('enabled',row.identification_enabled ? 'no':'yes')+
      button(lang,row.identification_enabled ? ['Désactiver l’identification','تعطيل التحقق من الهوية'] : ['Activer l’identification','تفعيل التحقق من الهوية']))+scopeForm(row.account_id) : ''}
    ${!row.revoked_at ? '<ul>'+currentScopes(row.account_id)+'</ul>' : ''}
    ${!row.revoked_at ? form('revoke',row.account_id,['Révoquer le compte','إلغاء الحساب']) : ''}</li>`).join('');
  const create = data.available && (data.pro || !data.primary) ? action(lang, '/cards/scanners', hidden('action','create') +
    field('name',['Nom de l’opérateur','اسم المشغل'],'required maxlength="120"') +
    field('email',['Adresse électronique','البريد الإلكتروني'],'type="email" required maxlength="254" autocomplete="off"') +
    periodFields()+button(lang,['Créer une invitation','إنشاء دعوة'])) : '';
  const ticket = invitation ? `<section><p role="status">${t(lang,['Invitation à remettre une seule fois à l’opérateur pour son activation MFA sur la page d’inscription.','سلّموا الدعوة مرة واحدة للمشغل لتفعيل المصادقة الثنائية في صفحة التسجيل.'])}
    <code dir="ltr">${esc(invitation)}</code></p><a href="/identity/enrol?lang=${lang}">${t(lang,['Page d’activation','صفحة التفعيل'])}</a></section>` : '';
  return notice(lang,error) + `<p>${t(lang, data.pro
    ? ['Pro : comptes de scan sans limite commerciale. Choisissez le compte qui restera utilisable en cas de passage à Gratuit.','المحترف: حسابات مسح دون حد تجاري. اختاروا الحساب الذي يبقى متاحاً عند الانتقال إلى المجاني.']
    : ['Gratuit : un seul compte de scan opérationnel ; identification uniquement.','المجاني: حساب مسح واحد تشغيلي؛ التحقق من الهوية فقط.'])}</p>
    <p>${t(lang,['Les comptes de scan sont distincts des dossiers personnels. Ils ne donnent aucun droit de gestion.','حسابات المسح منفصلة عن الملفات الشخصية ولا تمنح أي صلاحية إدارية.'])}</p>
    ${ticket}${create}${searchForm}<ul>${entries}</ul>`;
}
