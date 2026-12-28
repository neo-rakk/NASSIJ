import type { Language, Text } from '../view.ts';
import { esc, notice, t } from '../view.ts';
import { action, button, hidden } from '../identity/view.ts';
import { verificationPanel } from './view.ts';
import type { scannerRegister } from './scanners.ts';

export const scannerTitle: Text = ['Contrôle par QR', 'التحقق برمز الاستجابة'];
export const scannerAdminTitle: Text = ['Comptes de scan', 'حسابات المسح'];

export function scannerPage(lang: Language, result?: { state: string; name?: string; expiresOn?: string }, error?: string) {
  return notice(lang,error) + (error ? '' : verificationPanel(lang, '/scan', result));
}

export function scannerAdminPage(lang: Language, data: Awaited<ReturnType<typeof scannerRegister>>, invitation?: string, error?: string) {
  const field = (name: string, label: Text, attrs: string) => `<label>${t(lang,label)}<input name="${name}" ${attrs}></label>`;
  const form = (kind: string, account: string, label: Text) => action(lang, '/cards/scanners',
    hidden('action',kind) + hidden('account',account) + button(lang,label));
  const entries = data.rows.map((row) => `<li><bdi>${esc(row.display_name)} · ${esc(row.email)}</bdi>
    · ${t(lang,row.revoked_at ? ['Révoqué','ملغى'] : row.enabled ? ['Activé','مفعّل'] : ['Invitation en attente','دعوة قيد الانتظار'])}
    ${row.primary_slot ? ' · ' + t(lang,['Compte réservé pour Gratuit','الحساب المخصص للنسخة المجانية']) : ''}
    ${!row.revoked_at && data.available && !row.primary_slot ? form('primary',row.account_id,['Choisir pour Gratuit','اختيار للنسخة المجانية']) : ''}
    ${!row.revoked_at && data.available && (data.pro || row.primary_slot) ? form('reinvite',row.account_id,['Renouveler l’invitation','تجديد الدعوة']) : ''}
    ${!row.revoked_at ? form('revoke',row.account_id,['Révoquer le compte','إلغاء الحساب']) : ''}</li>`).join('');
  const create = data.available && (data.pro || !data.primary) ? action(lang, '/cards/scanners', hidden('action','create') +
    field('name',['Nom de l’opérateur','اسم المشغل'],'required maxlength="120"') +
    field('email',['Adresse électronique','البريد الإلكتروني'],'type="email" required maxlength="254" autocomplete="off"') +
    button(lang,['Créer une invitation','إنشاء دعوة'])) : '';
  const ticket = invitation ? `<section><p role="status">${t(lang,['Invitation à remettre une seule fois à l’opérateur pour son activation MFA sur la page d’inscription.','سلّموا الدعوة مرة واحدة للمشغل لتفعيل المصادقة الثنائية في صفحة التسجيل.'])}
    <code dir="ltr">${esc(invitation)}</code></p><a href="/identity/enrol?lang=${lang}">${t(lang,['Page d’activation','صفحة التفعيل'])}</a></section>` : '';
  return notice(lang,error) + `<p>${t(lang, data.pro
    ? ['Pro : comptes de scan sans limite commerciale. Choisissez le compte qui restera utilisable en cas de passage à Gratuit.','المحترف: حسابات مسح دون حد تجاري. اختاروا الحساب الذي يبقى متاحاً عند الانتقال إلى المجاني.']
    : ['Gratuit : un seul compte de scan opérationnel ; identification uniquement.','المجاني: حساب مسح واحد تشغيلي؛ التحقق من الهوية فقط.'])}</p>
    <p>${t(lang,['Les comptes de scan sont distincts des dossiers personnels. Ils ne donnent aucun droit de gestion.','حسابات المسح منفصلة عن الملفات الشخصية ولا تمنح أي صلاحية إدارية.'])}</p>
    ${ticket}${create}<ul>${entries}</ul>`;
}
