import type { Language, Text } from '../view.ts';
import { esc, notice, t } from '../view.ts';
import { action, button, hidden } from '../identity/view.ts';
import { catalogueVersion, readerCatalogue } from './equipment.ts';
import type { equipmentDesk } from './equipment.ts';

export const equipmentTitle:Text=['Équipements de lecture','أجهزة القراءة'];
type Data=Awaited<ReturnType<typeof equipmentDesk>>;
const connections:Record<string,Text>={usb:['USB','USB'],bluetooth:['Bluetooth','Bluetooth'],'wireless-receiver':['Récepteur sans fil','مستقبل لاسلكي'],integrated:['Intégré','مدمج'],other:['Autre / à préciser','آخر / يحدد لاحقاً']};
const suffixes:Record<string,Text>={enter:['Entrée','إدخال'],tab:['Tabulation','جدولة']};
export function equipmentPage(lang:Language,data:Data,error?:string,result?:{accepted?:boolean}) {
  const field=(name:string,label:Text,value='',attrs='')=>`<label>${t(lang,label)}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
  const select=(name:string,label:Text,items:{id:string;label:string}[],value='',optional=false)=>`<label>${t(lang,label)}<select name="${name}"${optional?'':' required'}>
    <option value="">${t(lang,optional?['Aucun','لا يوجد']:['Choisir','اختيار'])}</option>${items.map(item=>`<option value="${esc(item.id)}"${value===item.id?' selected':''}>${esc(item.label)}</option>`).join('')}</select></label>`;
  const localized=(values:Record<string,Text>)=>Object.entries(values).map(([id,label])=>({id,label:t(lang,label)}));
  const profiles=Object.entries(readerCatalogue).map(([id,item])=>({id,label:item.label[lang==='ar'?1:0]}));
  const form=(kind:string,body:string,label:Text)=>action(lang,'/cards/equipment',hidden('action',kind)+body+button(lang,label));
  const fields=(item?:Data['equipment'][number])=>{
    const points=[...data.points];
    if(item?.point_id&&!points.some(x=>x.id===item.point_id)) points.push({id:item.point_id,label:item.point_label??item.point_id} as Data['points'][number]);
    return field('label',['Nom de l’équipement','اسم الجهاز'],item?.label??'','maxlength="120" required')+
      select('profile',['Profil du catalogue','ملف من الدليل'],profiles,item?.profile_code)+
      select('connection',['Connexion déclarée','الاتصال المصرح به'],localized(connections),item?.connection_kind)+
      select('suffix',['Suffixe clavier (HID uniquement)','لاحقة لوحة المفاتيح (HID فقط)'],localized(suffixes),item?.keyboard_suffix??'',true)+
      select('point',['Poste associé (inventaire uniquement)','نقطة مرتبطة (للجرد فقط)'],points,item?.point_id??'',true);
  };
  const catalogue=Object.entries(readerCatalogue).map(([id,item])=>`<li><bdi>${esc(item.label[lang==='ar'?1:0])}</bdi> · <code>${esc(id)}</code> · ${t(lang,['Matériel non qualifié','الجهاز غير مؤهل'])} · ${t(lang,item.software==='candidate'?['Protocole du modèle à vérifier','بروتوكول النموذج قيد التحقق']:['Famille logicielle disponible','عائلة البروتوكول متاحة برمجياً'])} · <bdi>${esc(item.protocol)} · ${esc(item.environment)}${item.softwareRecipe?' · '+esc(item.softwareRecipe):''}</bdi></li>`).join('');
  const testPanel=(item:Data['equipment'][number])=>`<details><summary>${t(lang,['Tester une lecture synthétique','اختبار قراءة اصطناعية'])}</summary><div data-camera="diagnostic"><video playsinline muted hidden></video>
    <button type="button" data-camera-start>${t(lang,['Ouvrir la caméra','تشغيل الكاميرا'])}</button>
    <button type="button" data-camera-stop hidden>${t(lang,['Arrêter la caméra','إيقاف الكاميرا'])}</button>
    <label>${t(lang,['Lire une image QR','قراءة صورة الرمز'])}<input type="file" accept="image/*" data-qr-file></label><p data-camera-status role="status"></p>
    ${form('diagnose',hidden('equipment',item.id)+field('code',['Code de test lu','رمز الاختبار المقروء'],'','maxlength="100" required autocomplete="off"'),['Vérifier le code test','تحقق من رمز الاختبار'])}</div></details>`;
  const equipment=data.equipment.map(item=>`<li><bdi>${esc(item.label)}</bdi> · ${esc(profiles.find(p=>p.id===item.profile_code)?.label??item.profile_code)}
    · v${item.catalogue_version} · ${t(lang,item.revoked_at?['Révoqué du registre','ملغى من السجل']:['Enregistré','مسجل'])}
    ${item.diagnostic_at ? ' · '+t(lang,item.diagnostic_ok?['Entrée synthétique reconnue','تم التعرف على الإدخال الاصطناعي']:['Échec de lecture synthétique','فشل قراءة الاختبار'])+' <bdi>'+esc(item.diagnostic_at)+' UTC</bdi>' : ' · '+t(lang,['Aucun diagnostic','لا تشخيص'])}
    ${item.revoked_at?'':`<details><summary>${t(lang,['Modifier','تعديل'])}</summary>${form('update',hidden('equipment',item.id)+fields(item),['Enregistrer','حفظ'])}</details>${testPanel(item)}${form('revoke',hidden('equipment',item.id),['Retirer du registre','إزالة من السجل'])}`}</li>`).join('');
  const terminals=data.terminals.map(item=>`<li><bdi>${esc(item.label)} · ${esc(item.point_label)}</bdi> · ${t(lang,item.revoked_at?['Révoqué','ملغى']:item.disabled_at?['Poste fermé','نقطة مغلقة']:['Actif','نشط'])}
    · ${item.diagnostic_at?'<bdi>'+esc(item.diagnostic_at)+' UTC</bdi>':t(lang,['Aucun diagnostic API','لا تشخيص API'])}</li>`).join('');
  return notice(lang,error)+(result?.accepted===undefined?'':`<p role="status">${t(lang,result.accepted?['Code synthétique reconnu. Ceci ne certifie pas le matériel.','تم التعرف على رمز الاختبار. هذا لا يصادق على الجهاز.']:['Code de test non reconnu.','رمز الاختبار غير معروف.'])}</p>`)+
    `<section><h2>${t(lang,['Catalogue de compatibilité','دليل التوافق'])} · v${catalogueVersion}</h2>
    <p>${t(lang,['Familles navigateur et API disponibles ; aucun modèle physique déclaré supporté.','عائلات المتصفح وواجهة API متاحة؛ لا جهاز فعلي معلن مدعوماً.'])}</p><ul>${catalogue}<li>API NASSIJ v1 · ${t(lang,['Terminal authentifié ; protocole logiciel disponible, matériel non qualifié','جهاز موثق؛ البروتوكول البرمجي متاح والجهاز غير مؤهل'])}</li></ul></section>
    <section><h2>${t(lang,['Registre des lecteurs navigateur','سجل قارئات المتصفح'])}</h2><p>${t(lang,['L’enregistrement HID/caméra ne crée ni identité de terminal, ni autorisation d’accès. Le suffixe déclaré est à choisir au bureau de scan.','تسجيل HID أو الكاميرا لا ينشئ هوية جهاز ولا إذن دخول. اختاروا اللاحقة المصرح بها في مكتب المسح.'])}</p>
    ${form('create',fields(),['Enregistrer un équipement','تسجيل جهاز'])}
    <form method="get" action="/cards/equipment">${hidden('lang',lang)}${field('q',['Recherche par nom ou identifiant','بحث بالاسم أو المعرف'],data.search,'maxlength="120"')}${button(lang,['Rechercher','بحث'])}</form>
    ${data.limited?`<p>${t(lang,['100 résultats par type ; affinez la recherche.','100 نتيجة لكل نوع؛ ضيقوا البحث.'])}</p>`:''}
    ${data.pointsLimited?`<p>${t(lang,['500 premiers postes affichés ; l’API accepte tout poste actif de l’organisation.','تظهر أول 500 نقطة؛ تقبل الواجهة أي نقطة نشطة للمنظمة.'])}</p>`:''}
    <p>${t(lang,['QR de diagnostic sans donnée personnelle :','رمز تشخيص دون بيانات شخصية:'])}</p><img src="/cards/equipment/diagnostic.png" alt="${t(lang,['QR de test','رمز الاختبار'])}" width="160" height="160"><ul>${equipment}</ul></section>
    <section><h2>${t(lang,['Terminaux authentifiés','الأجهزة الموثقة'])}</h2><p>${t(lang,['Le diagnostic API utilise le jeton existant et ne commande aucune ouverture.','يستخدم تشخيص API الرمز الحالي ولا يأمر بأي فتح.'])}</p><ul>${terminals}</ul>
    <a href="/cards/pro?lang=${lang}">${t(lang,['Gérer les postes et révoquer les terminaux','إدارة النقاط وإلغاء الأجهزة'])}</a></section>`;
}
