import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { mySportExams, sportExamDesk } from './sport-exams.ts';

type Desk=Awaited<ReturnType<typeof sportExamDesk>>;
type Mine=Awaited<ReturnType<typeof mySportExams>>;
const path='/activities/sport/examens';
const statuses:Record<'passed'|'failed'|'absent',Text>={passed:['Réussite','ناجح'],failed:['Échec','راسب'],absent:['Absence','غائب']};
const requiredEvidence:Record<string,Text>={
  affiliation:['Affiliation du club','انتساب النادي'],licence:['Licence individuelle','رخصة فردية'],
  'club-insurance':['Assurance du club','تأمين النادي'],'person-insurance':['Assurance individuelle','تأمين فردي'],
  aptitude:['Justificatif d’aptitude','إثبات الأهلية'],
};
const messages:Record<string,Text>={
  EXAM_REQUIREMENTS_MISSING:['Vérifiez les prérequis du candidat à la date de l’examen avant d’enregistrer une réussite.',
    'تحقّقوا من متطلبات المترشح في تاريخ الامتحان قبل تسجيل النجاح.'],
  EXAM_GRADE_ACTIVE:['Retirez d’abord le grade actif dans le registre des grades si la décision doit être corrigée.',
    'اسحبوا أولا الدرجة السارية في السجل إذا كان القرار يحتاج إلى تصحيح.'],
  EXAM_DECISION_REQUIRED:['Indiquez la référence de la décision d’attribution du grade.', 'أدخلوا مرجع قرار منح الدرجة.'],
};
const url=(route:string,lang:Language,offerId?:string,personId?:string,pageNumber=1)=>route+'?'+
  new URLSearchParams({lang,...(offerId?{offerId}:{}),...(personId?{personId}:{}),page:String(pageNumber)});
const entry=(name:string,value:string)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;
const option=(id:string,name:string,selected=false)=>`<option value="${esc(id)}"${selected?' selected':''}>${esc(name)}</option>`;
const ref=(lang:Language,text:Text)=>field(lang,'reference',text,'required maxlength="120" dir="auto"');
const title=(lang:Language,row:{title_fr:string;title_ar:string})=>lang==='ar'?row.title_ar:row.title_fr;
function pager(lang:Language,index:number,hasNext:boolean,link:(page:number)=>string) {
  const prev=index>1?`<a href="${esc(link(index-1))}">${t(lang,['Page précédente','الصفحة السابقة'])}</a> · `:'';
  const next=hasNext?` · <a href="${esc(link(index+1))}">${t(lang,['Page suivante','الصفحة التالية'])}</a>`:'';
  return `<nav aria-label="${t(lang,['Pagination des résultats','صفحات النتائج'])}">${prev}${t(lang,['Page','الصفحة'])} ${index}${next}</nav>`;
}

function resultLine(lang:Language,result:Mine['results'][number]) {
  const state=result.withdrawn_at?t(lang,['Résultat retiré','نتيجة مسحوبة']):t(lang,statuses[result.outcome]);
  const award=result.grade_id?result.withdrawn_grade?t(lang,['Grade retiré','درجة مسحوبة']):t(lang,['Grade enregistré','درجة مسجلة']):'';
  return `<h3><bdi>${esc(result.person_name)}</bdi> · <bdi>${esc(title(lang,result))}</bdi></h3>
    <p>${state} · <bdi>${esc(result.target_grade)} · ${esc(result.decided_on)}</bdi>${award?' · '+award:''}</p>`;
}

export function sportExamPage(lang:Language,recette:boolean,data:Desk,error?:string) {
  const {scope,program}=data;
  const command=url(path+'/command',lang,scope.offerId,scope.personId,scope.page);
  const form=(action:string,contents:string,submit:Text)=>`<form method="post" action="${esc(command)}">${entry('action',action)}
    ${contents}<button>${t(lang,submit)}</button></form>`;
  const choices=data.offers.map(offer=>option(offer.id,title(lang,offer),scope.offerId===offer.id)).join('');
  const programme=scope.offerId&&data.canWrite&&!data.locked?`<section><h2>${t(lang,['Prérequis et autorité','المتطلبات والجهة المختصة'])}</h2>
    ${form('exam.configure',entry('offerId',scope.offerId)+`<label>${t(lang,['Discipline','الاختصاص'])}
      <select name="disciplineId" required>${option('',t(lang,['Choisir','اختيار']))}${data.disciplines.map(d=>
        option(d.id,lang==='ar'?d.label_ar:d.label_fr,program?.discipline_id===d.id)).join('')}</select></label>`+
      field(lang,'examOn',['Date de l’examen','تاريخ الامتحان'],`required type="date" value="${esc(program?.exam_on??'')}"`)+
      field(lang,'targetGrade',['Grade visé','الدرجة المستهدفة'],`required maxlength="80" value="${esc(program?.target_grade??'')}"`)+
      field(lang,'priorGrade',['Grade préalable si requis','الدرجة السابقة عند اشتراطها'],`maxlength="80" value="${esc(program?.prior_grade??'')}"`)+
      `<fieldset><legend>${t(lang,['Justificatifs requis le jour de l’examen','الإثباتات المطلوبة يوم الامتحان'])}</legend>`+
      Object.entries(requiredEvidence).map(([kind,text])=>`<label><input type="checkbox" name="evidence" value="${kind}"${
        (typeof program?.evidence_kinds==='string'?program.evidence_kinds.includes('"'+kind+'"'):
          Array.isArray(program?.evidence_kinds)&&program.evidence_kinds.includes(kind))?' checked':''}> ${t(lang,text)}</label>`).join('')+`</fieldset>`+
      field(lang,'authority',['Autorité compétente','الجهة المختصة'],`required maxlength="160" value="${esc(program?.authority??'')}"`)+
      field(lang,'competenceReference',['Preuve de compétence de l’autorité','مرجع إثبات اختصاص الجهة'],`required maxlength="120" value="${esc(program?.competence_reference??'')}"`)+
      field(lang,'reference',['Référence des conditions applicables','مرجع الشروط المطبقة'],`required maxlength="120" value="${esc(program?.rule_reference??'')}"`),
      ['Enregistrer les conditions','حفظ الشروط'])}</section>`:program?`<section><h2>${t(lang,['Conditions enregistrées','الشروط المسجلة'])}</h2>
      <p><bdi>${esc(program.target_grade)} · ${esc(program.exam_on)} · ${esc(program.authority)}</bdi></p>
      <p>${t(lang,['Références des conditions et de la compétence','مرجعا الشروط والاختصاص'])}
        <bdi>${esc(program.rule_reference)} · ${esc(program.competence_reference)}</bdi></p></section>`:'';
  const candidate=program&&data.canWrite&&data.applications.length?`<section><h2>${t(lang,['Consigner un résultat','تسجيل نتيجة'])}</h2>`+
    form('exam.result',`<label>${t(lang,['Candidat confirmé','المترشح المؤكد'])}<select name="applicationId" required>
      ${option('',t(lang,['Choisir','اختيار']))}${data.applications.map(a=>option(a.id,a.name)).join('')}</select></label>
      <label>${t(lang,['Résultat','النتيجة'])}<select name="outcome" required>${option('',t(lang,['Choisir','اختيار']))}
      ${Object.entries(statuses).map(([id,text])=>option(id,t(lang,text))).join('')}</select></label>`+
      field(lang,'decidedOn',['Date du résultat','تاريخ النتيجة'],`required type="date" max="${esc(data.today)}"`)+
      ref(lang,['Référence du procès-verbal','مرجع المحضر']),['Enregistrer le résultat','حفظ النتيجة'])+'</section>':'';
  const results=data.results.map(result=>`<li>${resultLine(lang,result)}
    <p>${t(lang,['Référence du résultat','مرجع النتيجة'])} <bdi>${esc(result.minutes_reference)}</bdi>${result.withdrawal_reference?
      ' · '+t(lang,['Référence du retrait','مرجع السحب'])+' <bdi>'+esc(result.withdrawal_reference)+'</bdi>':''}</p>
    ${data.canWrite&&!result.withdrawn_at&&!result.grade_id&&result.outcome==='passed'?
      form('exam.award',entry('resultId',result.id)+field(lang,'awardedOn',['Date de la décision','تاريخ قرار المنح'],`required type="date" max="${esc(data.today)}"`)+
        ref(lang,['Référence de la décision d’attribution','مرجع قرار المنح']),['Enregistrer le grade décidé','تسجيل الدرجة الممنوحة']):''}
    ${data.canWrite&&!result.withdrawn_at&&(!result.grade_id||result.withdrawn_grade)?
      form('exam.result.withdraw',entry('resultId',result.id)+ref(lang,['Motif ou référence de retrait','سبب السحب أو مرجعه']),
        ['Retirer le résultat','سحب النتيجة']):''}</li>`).join('');
  const warning=error&&messages[error]?`<p role="alert" class="error">${t(lang,messages[error]!)}</p>`:notice(lang,error);
  const body=warning+`<p><a href="/activities/grades?lang=${lang}">${t(lang,['Registre des grades','سجل الدرجات'])}</a></p>
    <p>${t(lang,['Enregistrez le résultat à partir du procès-verbal. Le grade est consigné séparément sur décision de l’autorité compétente.',
      'سجلوا النتيجة من المحضر. تسجل الدرجة بصورة مستقلة استنادًا إلى قرار الجهة المختصة.'])}</p>
    <form method="get" action="${path}">${entry('lang',lang)}${scope.personId?entry('personId',scope.personId):''}
      <label>${t(lang,['Campagne d’examen','حملة الامتحان'])}<select name="offerId">${option('',t(lang,['Toutes','الكل']))}${choices}</select></label>
      <button>${t(lang,['Afficher','عرض'])}</button></form>${data.person?`<p><bdi>${esc(data.person.name)}</bdi> · <a href="${url(path,lang,scope.offerId)}">
        ${t(lang,['Tous les candidats','جميع المترشحين'])}</a></p>`:''}
    ${programme}${candidate}<section><h2>${t(lang,['Résultats des examens','نتائج الامتحانات'])}</h2>
      ${results?'<ul>'+results+'</ul>':`<p>${t(lang,['Aucun résultat enregistré.','لا توجد نتيجة مسجلة.'])}</p>`}
      ${pager(lang,scope.page,data.hasNext,index=>url(path,lang,scope.offerId,scope.personId,index))}</section>`;
  return page(lang,['Examens de grade','امتحانات الدرجات'],body,recette,path);
}

export function mySportExamPage(lang:Language,recette:boolean,data:Mine) {
  const results=data.results.map(result=>`<li>${resultLine(lang,result)}</li>`).join('');
  return page(lang,['Mes résultats d’examen','نتائج امتحاناتي'],`<p><a href="/activities/sport/dossiers/mine?lang=${lang}">
    ${t(lang,['Mes dossiers sportifs','ملفاتي الرياضية'])}</a></p><section><h2>${t(lang,['Résultats','النتائج'])}</h2>
    ${results?'<ul>'+results+'</ul>':`<p>${t(lang,['Aucun résultat enregistré.','لا توجد نتيجة مسجلة.'])}</p>`}
    ${pager(lang,data.page,data.hasNext,index=>url(path+'/mine',lang,undefined,undefined,index))}</section>`,recette,path+'/mine');
}
