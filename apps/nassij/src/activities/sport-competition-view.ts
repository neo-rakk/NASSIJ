import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { competitionDesk, myCompetitions } from './sport-competitions.ts';

type Desk=Awaited<ReturnType<typeof competitionDesk>>;
type Personal=Awaited<ReturnType<typeof myCompetitions>>;
const path='/activities/sport/competitions';
const outcomes:Record<'participated'|'ranked'|'absent'|'retired',Text>={participated:['Participation','مشاركة'],
  ranked:['Classé','مصنّف'],absent:['Absent','غائب'],retired:['Abandon','انسحاب']};
const errors:Record<string,Text>={
  COMPETITION_EVIDENCE_MISSING:['Vérifiez les justificatifs requis pour toute la période de compétition.','تحقّقوا من الإثباتات المطلوبة طوال مدة المنافسة.'],
  COMPETITION_TIME_CONFLICT:['Le sportif est déjà inscrit à une compétition sur ce créneau.','الرياضي مسجّل في منافسة أخرى خلال هذه الفترة.'],
  COMPETITION_IN_PROGRESS:['Les résultats se consignent après la fin de la compétition.','تسجّل النتائج بعد انتهاء المنافسة.'],
  COMPETITION_ROSTER_REQUIRED:['Inscrivez au moins un sportif pour continuer.','سجّلوا رياضيًا واحدًا على الأقل للمتابعة.'],
  TRIP_APPROVAL_REQUIRED:['Renseignez les accords externes et confirmez le déplacement avant la convocation.','أدخلوا مراجع الموافقات الخارجية وأكدوا التنقّل قبل الاستدعاء.'],
};
const localized=(lang:Language,row:{title_fr:string;title_ar:string})=>lang==='ar'?row.title_ar:row.title_fr;
const bdi=(value:string)=>`<bdi>${esc(value)}</bdi>`;
const hidden=(name:string,value:string)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;
const option=(id:string,name:string)=>`<option value="${esc(id)}">${esc(name)}</option>`;
const route=(lang:Language,id?:string,index=1,base=path)=>base+'?'+new URLSearchParams({lang,...(id?{competitionId:id}:{}),page:String(index)});
const anchor=(url:string,label:string)=>`<a href="${esc(url)}">${label}</a>`;
const reference=(lang:Language,title:Text=['Référence de la décision','مرجع القرار'])=>field(lang,'reference',title,'required maxlength="120"');
const required=(lang:Language,name:string,label:Text,max:number)=>field(lang,name,label,`required maxlength="${max}" dir="auto"`);
const instant=(lang:Language,name:string,label:Text)=>field(lang,name,label,'required type="datetime-local"');
const date=(lang:Language,value:string)=>new Intl.DateTimeFormat(lang==='ar'?'ar-DZ':'fr-DZ',
  {timeZone:'Africa/Algiers',dateStyle:'short',timeStyle:'short'}).format(new Date(value.replace(' ','T')+'Z'));

function pagination(lang:Language,index:number,hasNext:boolean,href:(page:number)=>string) {
  return `<nav aria-label="${t(lang,['Pagination des compétitions','صفحات المنافسات'])}">`+
    (index>1?anchor(href(index-1),t(lang,['Page précédente','الصفحة السابقة']))+' · ':'')+
    `${t(lang,['Page','الصفحة'])} ${index}`+
    (hasNext?' · '+anchor(href(index+1),t(lang,['Page suivante','الصفحة التالية'])):'')+'</nav>';
}

function timing(lang:Language,item:{starts_at:string;ends_at:string;venue:string}) {
  return `${bdi(date(lang,item.starts_at))} – ${bdi(date(lang,item.ends_at))} · ${bdi(item.venue)}`;
}

export function sportCompetitionsPage(lang:Language,recette:boolean,data:Desk,error?:string) {
  const event=data.event;
  const form=(action:string,contents:string,submit:Text)=>`<form method="post" action="${esc(route(lang,event?.id,data.scope.page,path+'/command'))}">
    ${hidden('action',action)}${action!=='competition.create'&&event?hidden('competitionId',event.id):''}${contents}
    <button>${t(lang,submit)}</button></form>`;
  const warning=error&&errors[error]?`<p class="error" role="alert">${t(lang,errors[error]!)}</p>`:notice(lang,error);
  const enable=Boolean(data.canWrite&&event&&!event.cancelled_at);
  const hasResults=data.results.length>0;
  const labelOptions=data.disciplines.map(item=>option(item.id,lang==='ar'?item.label_ar:item.label_fr)).join('');
  const create=data.canWrite&&labelOptions?`<section><h2>${t(lang,['Ajouter une compétition','إضافة منافسة'])}</h2>${form('competition.create',
    `<label>${t(lang,['Discipline','الاختصاص'])}<select name="disciplineId" required>${option('',t(lang,['Choisir','اختيار']))}${labelOptions}</select></label>`+
    required(lang,'titleFr',['Intitulé en français','عنوان بالفرنسية'],160)+required(lang,'titleAr',['Intitulé en arabe','عنوان بالعربية'],160)+
    required(lang,'organiser',['Organisateur','المنظم'],160)+required(lang,'venue',['Lieu','المكان'],160)+
    `<label>${t(lang,['Lieu de la compétition','مكان المنافسة'])}<select name="territory">${option('domestic',t(lang,['En Algérie','داخل الجزائر']))}
      ${option('abroad',t(lang,['À l’étranger','خارج الجزائر']))}</select></label>`+
    instant(lang,'startsAt',['Début (heure d’Algérie)','البداية بتوقيت الجزائر'])+instant(lang,'endsAt',['Fin (heure d’Algérie)','النهاية بتوقيت الجزائر'])+
    reference(lang),['Inscrire au calendrier','إضافة إلى التقويم'])}</section>`:'';
  const schedule=data.competitions.map(item=>`<li>${anchor(route(lang,item.id,data.scope.page),bdi(localized(lang,item)))}<p>${timing(lang,item)}
    ${item.cancelled_at?' · '+t(lang,['Annulée','ملغاة']):''}</p></li>`).join('');
  const detail=event?`<section><h2>${bdi(localized(lang,event))}</h2><p>${timing(lang,event)} · ${bdi(event.organiser)}</p>
    ${event.cancelled_at?`<p>${t(lang,['Compétition annulée','منافسة ملغاة'])} · ${bdi(event.cancellation_reference??'')}</p>`:''}
    <p>${anchor(route(lang,event.id,data.scope.page,path+'/liste'),t(lang,['Ouvrir la liste et la convocation imprimables','فتح القائمة والاستدعاء للطباعة']))}</p>
    ${enable&&!hasResults?form('competition.cancel',reference(lang,['Référence ou motif d’annulation','مرجع الإلغاء أو سببه']),['Annuler la compétition','إلغاء المنافسة']):''}</section>`:'';
  const search=enable&&event?`<form method="get" action="${path}">${hidden('lang',lang)}${hidden('competitionId',event.id)}
    ${field(lang,'q',['Rechercher un sportif existant','البحث عن رياضي موجود'],`maxlength="100" type="search" value="${esc(data.scope.q)}"`)}
    <button>${t(lang,['Rechercher','بحث'])}</button></form>`:'';
  const entry=enable&&data.people.length?form('competition.enter',`<label>${t(lang,['Sportif','الرياضي'])}<select name="personId" required>
    ${option('',t(lang,['Choisir','اختيار']))}${data.people.map(person=>option(person.id,person.name)).join('')}</select></label>`+
    reference(lang),['Inscrire le sportif','تسجيل الرياضي']):'';
  const roster=data.entries.map(person=>{
    const history=data.results.filter(item=>item.entry_id===person.id);
    return `<li><h3>${bdi(person.name)}</h3><p>${person.withdrawn_at?t(lang,['Inscription retirée','تسجيل مسحوب']):t(lang,['Inscrit','مسجّل'])}</p>
      ${history.length?`<ul>${history.map(item=>`<li>${t(lang,outcomes[item.outcome])}${item.placement?' · '+bdi(String(item.placement)):''}
        · ${bdi(item.reference)} · ${t(lang,['Version','الإصدار'])} ${item.revision}</li>`).join('')}</ul>`:''}
      ${enable&&!person.withdrawn_at?form('competition.result',hidden('entryId',person.id)+`<label>${t(lang,['Résultat','النتيجة'])}
        <select name="outcome" required>${option('',t(lang,['Choisir','اختيار']))}${Object.entries(outcomes).map(([id,text])=>option(id,t(lang,text))).join('')}</select></label>`+
        field(lang,'placement',['Classement si indiqué','الترتيب إن وُجد'],'type="number" min="1" max="65535"')+reference(lang,['Référence du résultat','مرجع النتيجة']),
        [history.length?'Corriger le résultat':'Enregistrer le résultat',history.length?'تصحيح النتيجة':'تسجيل النتيجة']):''}
      ${enable&&!person.withdrawn_at&&!history.length?form('competition.entry.withdraw',hidden('entryId',person.id)+reference(lang,['Motif de retrait','سبب السحب']),
        ['Retirer l’inscription','سحب التسجيل']):''}</li>`;
  }).join('');
  const trip=data.trip;
  const travel=event?`<section><h2>${t(lang,['Déplacement','التنقّل'])}</h2>${trip?`<p>${t(lang,trip.confirmed_at?
    ['Déplacement confirmé','تنقّل مؤكد']:['Déplacement préparé','تنقّل مُعدّ'])} · ${bdi(trip.meeting_place)} · ${bdi(trip.transport)} ·
      ${bdi(date(lang,trip.depart_at))} – ${bdi(date(lang,trip.return_at))}</p>`:''}
    ${enable&&!trip?.confirmed_at?form('competition.trip.prepare',required(lang,'meetingPlace',['Point de départ','نقطة الانطلاق'],160)+
      required(lang,'transport',['Transport prévu','وسيلة النقل المقررة'],120)+instant(lang,'departAt',['Départ (heure d’Algérie)','الانطلاق بتوقيت الجزائر'])+
      instant(lang,'returnAt',['Retour (heure d’Algérie)','العودة بتوقيت الجزائر'])+reference(lang),['Préparer le déplacement','إعداد التنقّل']):''}
    ${enable&&trip&&!trip.confirmed_at?form('competition.trip.confirm',(event.territory==='abroad'?
      required(lang,'ministryReference',['Référence de l’accord du ministère','مرجع موافقة الوزارة'],120)+
      required(lang,'federationReference',['Référence de l’accord de la fédération','مرجع موافقة الاتحادية'],120):'')+
      reference(lang),['Confirmer le déplacement','تأكيد التنقّل']):''}</section>`:'';
  const invite=event?`<section><h2>${t(lang,['Convocation du club','استدعاء النادي'])}</h2>
    ${data.notice?`<p>${t(lang,['Version','الإصدار'])} ${data.notice.version} · ${bdi(date(lang,data.notice.meeting_at))} · ${bdi(data.notice.meeting_place)}</p>`:''}
    ${enable?form('competition.notice.publish',instant(lang,'meetingAt',['Rendez-vous (heure d’Algérie)','الموعد بتوقيت الجزائر'])+
      required(lang,'meetingPlace',['Lieu de rendez-vous','مكان التجمع'],160)+required(lang,'informationFr',['Consignes en français','التعليمات بالفرنسية'],500)+
      required(lang,'informationAr',['Consignes en arabe','التعليمات بالعربية'],500)+reference(lang),
      ['Publier aux sportifs inscrits','نشر للمسجّلين']):''}</section>`:'';
  const body=warning+`<p>${anchor('/activities/sport?lang='+lang,t(lang,['Retour au catalogue sportif','العودة إلى الدليل الرياضي']))}</p>
    <section><h2>${t(lang,['Calendrier','التقويم'])}</h2>${schedule?'<ul>'+schedule+'</ul>':`<p>${t(lang,['Aucune compétition enregistrée.','لا توجد منافسة مسجلة.'])}</p>`}
    ${pagination(lang,data.scope.page,data.hasNext,index=>route(lang,undefined,index))}</section>${detail}`+
    (event?`<section><h2>${t(lang,['Inscriptions et résultats','التسجيلات والنتائج'])}</h2>${search}${entry}${roster?'<ul>'+roster+'</ul>':''}</section>`:'')+
    travel+invite+create;
  return page(lang,['Compétitions et déplacements','المنافسات والتنقلات'],body,recette,path);
}

export function competitionPrintPage(lang:Language,recette:boolean,data:Desk) {
  const event=data.event!;
  const active=data.entries.filter(entry=>!entry.withdrawn_at&&!event.cancelled_at);
  const invitation=data.notice&&!event.cancelled_at?`<section><h2>${t(lang,['Convocation','الاستدعاء'])}</h2>
    <p>${bdi(date(lang,data.notice.meeting_at))} · ${bdi(data.notice.meeting_place)}</p>
    <p>${bdi(lang==='ar'?data.notice.information_ar:data.notice.information_fr)}</p></section>`:'';
  return page(lang,['Liste des sportifs','قائمة الرياضيين'],`<p>${anchor(route(lang,event.id),t(lang,['Retour à la compétition','العودة إلى المنافسة']))}</p>
    <section><h2>${bdi(localized(lang,event))}</h2><p>${timing(lang,event)}</p>
    ${event.cancelled_at?`<p>${t(lang,['Compétition annulée','منافسة ملغاة'])}</p>`:''}
    ${active.length?'<ul>'+active.map(item=>'<li>'+bdi(item.name)+'</li>').join('')+'</ul>':''}</section>${invitation}`,recette,path);
}

export function myCompetitionsPage(lang:Language,recette:boolean,data:Personal) {
  const competitions=data.competitions.map(item=>`<li><h2>${bdi(localized(lang,item))} · ${bdi(item.person_name)}</h2>
    <p>${timing(lang,item)}${item.cancelled_at?' · '+t(lang,['Annulée','ملغاة']):''}${item.withdrawn_at?' · '+t(lang,['Inscription retirée','تسجيل مسحوب']):''}</p>
    ${item.notice_at&&item.notice_place?`<p>${t(lang,['Convocation','الاستدعاء'])} · ${bdi(date(lang,item.notice_at))} · ${bdi(item.notice_place)}
      · ${bdi((lang==='ar'?item.information_ar:item.information_fr)??'')}</p>`:''}
    ${item.depart_at&&item.return_at&&item.meeting_place?`<p>${t(lang,['Déplacement','التنقّل'])} · ${bdi(item.meeting_place)} ·
      ${bdi(date(lang,item.depart_at))} – ${bdi(date(lang,item.return_at))} · ${bdi(item.transport??'')}</p>`:''}
    ${item.outcome?`<p>${t(lang,outcomes[item.outcome])}${item.placement?' · '+bdi(String(item.placement)):''}</p>`:''}</li>`).join('');
  return page(lang,['Mes compétitions','منافساتي'],`<p>${anchor('/activities/sport/dossiers/mine?lang='+lang,t(lang,['Mes dossiers sportifs','ملفاتي الرياضية']))}</p>
    ${competitions?'<ul>'+competitions+'</ul>':`<p>${t(lang,['Aucune compétition dans ce dossier.','لا توجد منافسة في هذا الملف.'])}</p>`}
    ${pagination(lang,data.page,data.hasNext,index=>route(lang,undefined,index,path+'/mine'))}`,recette,path+'/mine');
}
