import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';

type SportRecordKind='affiliation'|'licence'|'club-insurance'|'person-insurance'|'aptitude';
type RecordState='recorded'|'verified'|'withdrawn';
type RecordStatus='pending'|'future'|'valid'|'expired'|'withdrawn';
type Scope={disciplineId?:string;personId?:string;q:string;kind?:SportRecordKind;page:number};
type Discipline={id:string;label_fr:string;label_ar:string;operational:boolean};
type Person={id:string;name:string};
type SportRecord={id:string;discipline_id:string;discipline_fr:string;discipline_ar:string;person_id:string|null;person_name:string|null;
  kind:SportRecordKind;issuer:string;external_reference:string;valid_from:string;valid_until:string|null;state:RecordState;status:RecordStatus;
  evidence_location:string|null;has_file:boolean;recorded_by:string;recorded_at:string;verified_by:string|null;verified_at:string|null;
  withdrawn_by:string|null;withdrawn_at:string|null;withdraw_reference:string|null;decision_reference:string|null;reference:string;
  can_verify:boolean;can_withdraw:boolean;can_download:boolean};
type Requirement={discipline_id:string;kind:SportRecordKind;required:boolean;reference:string;fulfilled:boolean|null};
type Desk={scope:Scope;disciplines:Discipline[];persons:Person[];records:SportRecord[];requirements:Requirement[];
  canWrite:boolean;canMedical:boolean;hasNext:boolean};
const path='/activities/sport/dossiers';
const heading:Text=['Dossiers sportifs','الملفات الرياضية'];
const kinds:Record<SportRecordKind,Text>={affiliation:['Affiliation du club','انتساب النادي'],licence:['Licence individuelle','رخصة فردية'],
  'club-insurance':['Assurance du club','تأمين النادي'],'person-insurance':['Assurance individuelle','تأمين فردي'],
  aptitude:['Justificatif d’aptitude sportive','إثبات الأهلية الرياضية']};
const statuses:Record<RecordStatus,Text>={pending:['À vérifier','بانتظار التحقق'],future:['Validité à venir','صالحة في المستقبل'],
  valid:['En cours de validité','سارية'],expired:['Expiré','منتهية الصلاحية'],withdrawn:['Retiré','مسحوب']};
const states:Record<RecordState,Text>={recorded:['Enregistré (non vérifié)','مسجل (غير متحقق منه)'],verified:['Vérifié','تم التحقق منه'],
  withdrawn:['Retiré','مسحوب']};
const messages:Record<string,Text>={SPORT_RECORD_KIND_FORBIDDEN:['Le justificatif ne correspond pas au titulaire choisi.','الوثيقة لا تتوافق مع صاحبها المحدد.'],
  EXPORT_SCOPE_REQUIRED:['Filtrez par discipline, personne ou type de justificatif avant de réessayer.','حددوا الاختصاص أو الشخص أو نوع الإثبات ثم حاولوا مجددًا.'],
  SPORT_EVIDENCE_REQUIRED:['Indiquez où le justificatif réel est conservé ou déposez sa copie.','حدد مكان حفظ الإثبات الفعلي أو أودع نسخة منه.']};
const bodyNotice=(lang:Language,error?:string)=>error&&messages[error]
  ?`<p class="error" role="alert">${t(lang,messages[error]!)}</p>`:notice(lang,error);
const local=(lang:Language,d:Discipline)=>lang==='ar'?d.label_ar:d.label_fr;
const bdi=(value:string)=>`<bdi>${esc(value)}</bdi>`;
const hidden=(name:string,value:string)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;
const labelValue=(lang:Language,label:Text,value:string|null)=>value?`<dt>${t(lang,label)}</dt><dd>${bdi(value)}</dd>`:'';
const selected=(value:string,current?:string)=>value===current?' selected':'';
type Option={id:string;name:string};
function select(lang:Language,name:string,title:Text,choices:Option[],value?:string,required=false,empty?:Text) {
  return `<label>${t(lang,title)}<select name="${name}"${required?' required':''}>
    <option value="">${t(lang,empty??(required?['Choisir','اختيار']:['Tous','الكل']))}</option>${choices.map(choice=>
    `<option value="${esc(choice.id)}"${selected(choice.id,value)}>${esc(choice.name)}</option>`).join('')}</select></label>`;
}
const kindOptions=(lang:Language,options:SportRecordKind[]=Object.keys(kinds) as SportRecordKind[])=>
  options.map(id=>({id,name:t(lang,kinds[id])}));
const scoped=(base:string,lang:Language,scope?:Scope)=>base+'?'+new URLSearchParams({lang,
  ...(scope?.disciplineId?{disciplineId:scope.disciplineId}:{}),...(scope?.personId?{personId:scope.personId}:{}),
  ...(scope?.kind?{kind:scope.kind}:{}),...(scope?.q?{q:scope.q}:{}),...(scope?{page:String(scope.page)}:{})});
const link=(url:string,label:string,extra='')=>`<a href="${esc(url)}">${label}${extra?`<span class="sr-only"> · ${esc(extra)}</span>`:''}</a>`;
const button=(lang:Language,text:Text)=>`<button>${t(lang,text)}</button>`;
const reference=(lang:Language,title:Text)=>field(lang,'reference',title,'required maxlength="120"');
function recordTools(lang:Language,r:SportRecord,scope:Scope) {
  const action=(type:'verify'|'withdraw',title:Text,ref:Text)=>`<form method="post" action="${esc(scoped(path+'/command',lang,scope))}">
    ${hidden('action','record.'+type)}${hidden('recordId',r.id)}${reference(lang,ref)}${button(lang,title)}</form>`;
  return (r.can_verify?action('verify',['Vérifier ce justificatif','التحقق من هذا الإثبات'],['Référence de vérification','مرجع التحقق']):'')+
    (r.can_withdraw?action('withdraw',['Retirer ce justificatif','سحب هذا الإثبات'],['Référence ou motif de retrait','مرجع أو سبب السحب']):'');
}
function recordList(lang:Language,records:SportRecord[],scope?:Scope) {
  if (!records.length) return `<p>${t(lang,['Aucun justificatif sportif correspondant à cette page.','لا يوجد إثبات رياضي مطابق في هذه الصفحة.'])}</p>`;
  return '<ul>'+records.map(r=>{
    const person=r.person_name??t(lang,['Club','النادي']);
    const discipline=lang==='ar'?r.discipline_ar:r.discipline_fr;
    const detail=person+' · '+discipline+' · '+r.external_reference;
    const audit=scope?labelValue(lang,['Référence d’enregistrement','مرجع التسجيل'],r.reference)+
      labelValue(lang,['Compte ayant enregistré','الحساب الذي قام بالتسجيل'],r.recorded_by)+labelValue(lang,['Enregistré le','تاريخ التسجيل'],r.recorded_at)+
      labelValue(lang,['Référence de décision','مرجع القرار'],r.decision_reference)+labelValue(lang,['Compte ayant vérifié','الحساب الذي قام بالتحقق'],r.verified_by)+
      labelValue(lang,['Vérifié le','تاريخ التحقق'],r.verified_at)+labelValue(lang,['Compte ayant retiré','الحساب الذي قام بالسحب'],r.withdrawn_by)+
      labelValue(lang,['Retiré le','تاريخ السحب'],r.withdrawn_at)+labelValue(lang,['Référence de retrait','مرجع السحب'],r.withdraw_reference):'';
    const scopeLinks=scope?`<p>${link(scoped(path,lang,{disciplineId:r.discipline_id,q:'',page:1}),t(lang,['Dossiers de cette discipline','ملفات هذا الاختصاص']),discipline)}
      ${r.person_id?' · '+link(scoped(path,lang,{personId:r.person_id,q:'',page:1}),t(lang,['Dossiers de cette personne','ملفات هذا الشخص']),person):''}</p>`:'';
    return `<li><article><h3>${t(lang,kinds[r.kind])} · ${bdi(person)} · ${bdi(discipline)}</h3>
      <p><strong>${t(lang,statuses[r.status])}</strong> · ${t(lang,states[r.state])}</p>
      <dl>${labelValue(lang,['Organisme émetteur','الجهة المصدرة'],r.issuer)}${labelValue(lang,['Référence externe','المرجع الخارجي'],r.external_reference)}
      ${labelValue(lang,['Valide à partir du','سارية ابتداء من'],r.valid_from)}<dt>${t(lang,['Valide jusqu’au','سارية إلى غاية'])}</dt>
      <dd>${r.valid_until?bdi(r.valid_until):t(lang,['Date de fin non renseignée','تاريخ الانتهاء غير مسجل'])}</dd>
      ${scope?labelValue(lang,['Emplacement du justificatif','مكان حفظ الإثبات'],r.evidence_location):''}${audit}</dl>
      ${r.can_download&&r.has_file?`<p>${link(path+'/files/'+encodeURIComponent(r.id),t(lang,['Télécharger le justificatif','تحميل الإثبات']),detail)}</p>`:''}
      ${scopeLinks}${scope?recordTools(lang,r,scope):''}</article></li>`;
  }).join('')+'</ul>';
}
function requirements(lang:Language,data:Desk) {
  const names=new Map(data.disciplines.map(d=>[d.id,local(lang,d)]));
  const items=data.requirements.map(r=>`<li>${bdi(names.get(r.discipline_id)??r.discipline_id)} · ${t(lang,kinds[r.kind])} ·
    ${t(lang,r.required?['Requis','مطلوب']:['Non requis','غير مطلوب'])}${r.required?' · '+t(lang,r.fulfilled===null?['État non déterminé','الحالة غير محددة']:
      r.fulfilled?['Justificatif valide vérifié','إثبات ساري تم التحقق منه']:['Justificatif valide vérifié manquant','إثبات ساري ومتحقق منه مفقود']):''}
    · ${t(lang,['Référence','المرجع'])} : ${bdi(r.reference)}</li>`).join('');
  const choices=data.disciplines.filter(d=>d.operational).map(d=>({id:d.id,name:local(lang,d)}));
  const form=data.canWrite&&choices.length?`<form class="panel" method="post" action="${esc(scoped(path+'/command',lang,data.scope))}">
    ${hidden('action','requirement.set')}${select(lang,'disciplineId',['Discipline','الاختصاص'],choices,data.scope.disciplineId,true)}
    ${select(lang,'kind',['Type de justificatif','نوع الإثبات'],kindOptions(lang),undefined,true)}
    ${select(lang,'required',['Exigence applicable','المتطلب المطبق'],[{id:'true',name:t(lang,['Requis','مطلوب'])},{id:'false',name:t(lang,['Non requis','غير مطلوب'])}],undefined,true)}
    ${reference(lang,['Référence de la décision applicable','مرجع القرار المطبق'])}${button(lang,['Enregistrer l’exigence','حفظ المتطلب'])}</form>`:'';
  return `<section><h2>${t(lang,['Exigences par discipline','المتطلبات حسب الاختصاص'])}</h2>
    <p>${t(lang,['Les exigences proviennent des règles applicables documentées par la structure ; aucune obligation sportive n’est supposée automatiquement.','تستند المتطلبات إلى القواعد المطبقة التي وثقها الهيكل؛ لا يفترض النظام أي التزام رياضي تلقائيا.'])}</p>
    ${items?`<ul>${items}</ul>`:`<p>${t(lang,['Aucune exigence enregistrée dans ce périmètre.','لا توجد متطلبات مسجلة في هذا النطاق.'])}</p>`}${form}</section>`;
}
function recordForm(lang:Language,data:Desk,individual:boolean) {
  const choices=data.disciplines.filter(d=>d.operational).map(d=>({id:d.id,name:local(lang,d)}));
  if (!data.canWrite||!choices.length||individual&&!data.persons.length) return '';
  const allowed:SportRecordKind[]=individual?['licence','person-insurance',...(data.canMedical?['aptitude' as const]:[])]:['affiliation','club-insurance'];
  return `<section><h2>${t(lang,individual?['Enregistrer un justificatif individuel','تسجيل إثبات فردي']:['Enregistrer un justificatif du club','تسجيل إثبات النادي'])}</h2>
    <form class="panel" method="post" enctype="multipart/form-data" action="${esc(scoped(path+'/record',lang,data.scope))}">
    ${select(lang,'disciplineId',['Discipline','الاختصاص'],choices,data.scope.disciplineId,true)}
    ${individual?select(lang,'personId',['Titulaire du justificatif','صاحب الإثبات'],data.persons,data.scope.personId,true):''}
    ${select(lang,'kind',['Type de justificatif','نوع الإثبات'],kindOptions(lang,allowed),undefined,true)}
    ${field(lang,'issuer',['Organisme émetteur','الجهة المصدرة'],'required maxlength="120" dir="auto"')}
    ${field(lang,'externalReference',['Référence externe du justificatif','المرجع الخارجي للإثبات'],'required maxlength="120" dir="auto"')}
    ${field(lang,'validFrom',['Début de validité','بداية الصلاحية'],'required type="date"')}
    ${field(lang,'validUntil',['Fin de validité (si connue)','نهاية الصلاحية (إن كانت معلومة)'],'type="date"')}
    ${field(lang,'evidenceLocation',['Emplacement de conservation du justificatif réel (si pas de fichier)','مكان حفظ الإثبات الفعلي (إن لم يوجد ملف)'],'maxlength="120" dir="auto"')}
    <label>${t(lang,['Copie du justificatif privé (PDF, PNG, JPEG · 2 Mo maximum)','نسخة الإثبات الخاص (PDF أو PNG أو JPEG · 2 ميغابايت كحد أقصى)'])}
      <input type="file" name="doc_sport" accept="application/pdf,image/png,image/jpeg"></label>
    ${reference(lang,['Référence de l’enregistrement','مرجع التسجيل'])}
    <label><input type="checkbox" name="confirm" value="yes" required> ${t(lang,['Je confirme qu’il s’agit d’un justificatif réel concernant uniquement ce club ou ce titulaire. Je n’enregistre aucun diagnostic.','أؤكد أن الإثبات فعلي ويخص هذا النادي أو صاحبه فقط، ولا أسجل أي تشخيص طبي.'])}</label>
    <p>${t(lang,['NASSIJ enregistre une preuve existante : il n’émet ni licence fédérale ni certificat médical.','يسجل نظام نسيج إثباتا موجودا؛ لا يصدر رخصة اتحادية أو شهادة طبية.'])}</p>
    ${button(lang,['Enregistrer le justificatif','حفظ الإثبات'])}</form></section>`;
}
export function sportDossierPage(lang:Language,recette:boolean,data:Desk,error?:string) {
  const {scope}=data;
  const filters=`<form class="panel" action="${path}" method="get">${hidden('lang',lang)}
    ${field(lang,'q',['Rechercher une personne ou une référence','البحث عن شخص أو مرجع'],`type="search" maxlength="100" dir="auto" value="${esc(scope.q)}"`)}
    ${select(lang,'disciplineId',['Discipline','الاختصاص'],data.disciplines.map(d=>({id:d.id,name:local(lang,d)})),scope.disciplineId)}
    ${select(lang,'personId',['Personne','الشخص'],data.persons,scope.personId)}
    ${select(lang,'kind',['Type de justificatif','نوع الإثبات'],kindOptions(lang),scope.kind)}${button(lang,['Rechercher','بحث'])}</form>`;
  const pagination=`<nav aria-label="${t(lang,['Pagination','ترقيم الصفحات'])}"><p>${scope.page>1?
    link(scoped(path,lang,{...scope,page:scope.page-1}),t(lang,['Page précédente','الصفحة السابقة']))+' · ':''}
    ${t(lang,['Page','الصفحة'])} ${scope.page}${data.hasNext?' · '+link(scoped(path,lang,{...scope,page:scope.page+1}),t(lang,['Page suivante','الصفحة التالية'])):''}</p></nav>`;
  const body=bodyNotice(lang,error)+`<p>${link('/activities/sport?lang='+lang,t(lang,['Retour à la configuration sportive','العودة إلى الضبط الرياضي']))} ·
    ${link(path+'?lang='+lang,t(lang,['Effacer les filtres','إزالة التصفيات']))}${scope.personId?' · '+
      link('/activities/sport/examens?'+new URLSearchParams({lang,personId:scope.personId}),t(lang,['Examens de cette personne','امتحانات هذا الشخص'])):''}</p>
    ${!data.canWrite?`<p>${t(lang,['Consultation uniquement : aucune modification autorisée.','للاطلاع فقط: لا يسمح بأي تعديل.'])}</p>`:''}
    ${!data.canMedical?`<p>${t(lang,['L’accès aux justificatifs d’aptitude est réservé aux personnes habilitées.','يقتصر الوصول إلى إثباتات الأهلية على الأشخاص المخولين.'])}</p>`:''}
    ${filters}<p>${link(scoped('/api/v1'+path+'/export',lang,scope),t(lang,['Exporter les dossiers filtrés (JSON)','تصدير الملفات المصفاة (JSON)']))}</p>
    <section><h2>${t(lang,['Justificatifs et historique','الإثباتات والسجل'])}</h2>${recordList(lang,data.records,scope)}${pagination}</section>
    ${requirements(lang,data)}${recordForm(lang,data,false)}${recordForm(lang,data,true)}
    ${data.canWrite&&!data.persons.length?`<p>${t(lang,['Recherchez un titulaire existant pour enregistrer son justificatif individuel.','ابحث عن صاحب ملف موجود لتسجيل إثباته الفردي.'])}</p>`:''}`;
  return page(lang,heading,body,recette,path);
}
export function sportDossierMinePage(lang:Language,recette:boolean,data:{records:SportRecord[];page:number;hasNext:boolean}) {
  const address=(page:number)=>scoped(path+'/mine',lang,{page,q:''});
  const previous=data.page>1?link(address(data.page-1),t(lang,['Page précédente','الصفحة السابقة']))+' · ':'';
  const next=data.hasNext?' · '+link(address(data.page+1),t(lang,['Page suivante','الصفحة التالية'])):'';
  return page(lang,['Mes dossiers sportifs','ملفاتي الرياضية'],`<p>${link('/activities/mine?lang='+lang,t(lang,['Retour à mes activités','العودة إلى نشاطاتي']))} ·
    ${link('/activities/sport/examens/mine?lang='+lang,t(lang,['Mes résultats d’examen','نتائج امتحاناتي']))} ·
    ${link('/activities/sport/competitions/mine?lang='+lang,t(lang,['Mes compétitions','منافساتي']))}</p>
    <p>${t(lang,['Justificatifs enregistrés pour vous et les personnes dont vous assurez actuellement la représentation autorisée.','الإثباتات المسجلة لك وللأشخاص الذين تمثلهم حاليا بصلاحية.'])}</p>
    <section><h2>${t(lang,['Justificatifs et historique','الإثباتات والسجل'])}</h2>${recordList(lang,data.records)}
    <nav aria-label="${t(lang,['Pagination','ترقيم الصفحات'])}">${previous}${t(lang,['Page','الصفحة'])} ${data.page}${next}</nav></section>`,recette,path+'/mine');
}
