import type { Language, Text } from '../view.ts';
import { esc, notice, t } from '../view.ts';
import { action, button } from '../identity/view.ts';
import type { CardTemplate } from './template.ts';
export const templateTitle:Text=['Modèle de carte d’adhérent','نموذج بطاقة المنخرط'];
export function templatePage(lang:Language,model:CardTemplate,available:boolean,error?:string,updated=false){
  const field=(name:string,label:Text,value:string,attrs='')=>`<label>${t(lang,label)}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
  const select=(name:string,label:Text,options:{value:string;label:Text}[],current:string)=>`<label>${t(lang,label)}<select name="${name}">${options.map(item=>`<option value="${item.value}"${item.value===current?' selected':''}>${t(lang,item.label)}</option>`).join('')}</select></label>`;
  const yesNo=[{value:'yes',label:['Oui','نعم'] as Text},{value:'no',label:['Non','لا'] as Text}];
  return notice(lang,error)+(updated?`<p role="status">${t(lang,['Modèle enregistré.','تم حفظ النموذج.'])}</p>`:'')+
    `<p>${t(lang,['Ce modèle commun modifie la présentation actuelle, pas les identifiants ni les dates des cartes. Le nom de l’organisation, l’identité minimale, la validité et le QR restent obligatoires.','يغير هذا النموذج المشترك العرض الحالي فقط، لا المعرفات أو التواريخ. يبقى اسم المنظمة والهوية الدنيا والصلاحية والرمز إلزامية.'])}</p>
    <p>${t(lang,['Version du modèle','إصدار النموذج'])} · ${model.version}</p>
    ${available?action(lang,'/cards/template',field('subtitleFr',['Sous-titre français (facultatif)','عنوان فرعي بالفرنسية (اختياري)'],model.subtitle_fr,'maxlength="40"')+
      field('subtitleAr',['Sous-titre arabe (facultatif)','عنوان فرعي بالعربية (اختياري)'],model.subtitle_ar,'maxlength="40" dir="rtl"')+
      field('accent',['Couleur hexadécimale (vide : charte de l’organisation)','لون سداسي (فارغ: هوية المنظمة)'],model.accent??'','maxlength="7" pattern="#[0-9A-Fa-f]{6}" placeholder="#28523e" dir="ltr"')+
      select('layout',['Disposition','التخطيط'],[{value:'classic',label:['Classique','كلاسيكي']},{value:'compact',label:['Compacte','مدمج']}],model.layout)+
      select('showLogo',['Afficher le logo disponible','إظهار الشعار المتاح'],yesNo,model.show_logo?'yes':'no')+
      select('showPhoto',['Afficher la photo approuvée si licite','إظهار الصورة المعتمدة إن كانت مشروعة'],yesNo,model.show_photo?'yes':'no')+
      button(lang,['Enregistrer le modèle','حفظ النموذج'])):''}
    <p>${t(lang,['Aperçu fictif, non valable pour un contrôle ; les conditions applicables à la photographie restent à qualifier.','معاينة افتراضية غير صالحة للتحقق؛ تبقى شروط الصورة بحاجة للتأهيل.'])}</p>
    <p><a href="/cards/template/preview?lang=fr">Aperçu français</a> · <a href="/cards/template/preview?lang=ar">معاينة عربية</a></p>
    <a href="/cards?lang=${lang}">${t(lang,['Retour aux cartes','العودة إلى البطاقات'])}</a>`;
}
