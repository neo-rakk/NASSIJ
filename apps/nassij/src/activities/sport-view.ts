import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { sportCatalogue } from './sport-catalogue.ts';

type Data=Awaited<ReturnType<typeof sportCatalogue>>;
type Option={id:string;label:string};
type Localised={label_fr:string;label_ar:string};
const local=(lang:Language,r:Localised)=>lang==='ar'?r.label_ar:r.label_fr;
const opt=(lang:Language,name:string,title:Text,choices:Option[],optional=false)=>`<label>${t(lang,title)}
  <select name="${name}"${optional?'':' required'}><option value="">${t(lang,optional?['Aucun','لا يوجد']:['Choisir','اختيار'])}</option>
  ${choices.map(x=>`<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('')}</select></label>`;
const form=(lang:Language,action:string,title:Text,contents:string,button:Text)=>`<section><h2>${t(lang,title)}</h2>
  <form class="panel" action="/activities/sport?lang=${lang}" method="post"><input type="hidden" name="action" value="${action}">
  ${contents}${field(lang,'reference',['Justificatif de la décision','مرجع القرار'],'required maxlength="120"')}<button>${t(lang,button)}</button></form></section>`;
const labels=(lang:Language)=>field(lang,'labelFr',['Libellé français','التسمية بالفرنسية'],'required maxlength="80"')+
  field(lang,'labelAr',['Libellé arabe','التسمية بالعربية'],'required maxlength="80" dir="rtl"');
const code=(lang:Language)=>field(lang,'code',['Code stable (minuscules, chiffres, tiret)','رمز ثابت (حروف لاتينية صغيرة وأرقام وشرطة)'],
  'required maxlength="30" pattern="[a-z0-9][a-z0-9\\-]{0,29}" dir="ltr"');

export function sportCataloguePage(lang:Language,recette:boolean,data:Data,error?:string) {
  const byDiscipline=(id:string|null)=>data.disciplines.find(d=>d.id===id);
  const disciplineName=(id:string|null)=>{const d=byDiscipline(id);return d?d.code+' · '+local(lang,d):t(lang,['Non rattaché','غير مرتبط']);};
  const active=data.disciplines.filter(d=>!d.archived_at);
  const disciplines=active.map(d=>({id:d.id,label:disciplineName(d.id)}));
  const operational=active.filter(d=>d.operational);
  const candidates=active.filter(d=>!d.declaration_key);
  const archived=data.disciplines.filter(d=>d.archived_at);
  const unassigned=data.declared.filter(d=>!d.mapped);
  const categories=data.categories.filter(c=>active.some(d=>d.id===c.discipline_id));
  const seasons=data.seasons.filter(s=>active.some(d=>d.id===s.discipline_id));
  const sections=data.sections.filter(s=>!s.archived_at);
  const groups=data.groups.filter(g=>!g.archived_at&&!g.section_archived&&g.discipline_id&&
    operational.some(d=>d.id===g.discipline_id)&&seasons.some(s=>s.discipline_id===g.discipline_id&&s.label===g.season));
  const disciplineChoice=()=>opt(lang,'disciplineId',['Discipline','الاختصاص'],disciplines);
  const list=`<section><h2>${t(lang,['Disciplines, catégories et saisons','الاختصاصات والفئات والمواسم'])}</h2>
    ${data.disciplines.length?`<ul>${data.disciplines.map(d=>`<li><strong><bdi>${esc(disciplineName(d.id))}</bdi></strong>
      ${d.archived_at?' · '+t(lang,['Archivé','مؤرشف']):''}
      · ${d.declared_label?t(lang,d.operational?['Déclarée dans l’organisation','مصرح بها في المنظمة']:
        ['Déclaration historique (non opérationnelle)','تصريح تاريخي (غير تشغيلي)'])+' : <bdi>'+esc(d.declared_label)+'</bdi>':
        t(lang,['Candidate (préparation uniquement)','مرشحة (للتحضير فقط)'])}
      <p>${t(lang,['Catégories','الفئات'])}: ${data.categories.filter(c=>c.discipline_id===d.id).map(c=>'<bdi>'+esc(c.code+' · '+local(lang,c))+'</bdi>').join(' · ')||'—'}</p>
      <p>${t(lang,['Saisons','المواسم'])}: ${data.seasons.filter(s=>s.discipline_id===d.id).map(s=>'<bdi>'+
        esc(s.label+(s.starts_on?' · '+s.starts_on+' – '+s.ends_on:''))+'</bdi>').join(' · ')||'—'}</p></li>`).join('')}</ul>`:
      `<p>${t(lang,['Aucune discipline configurée.','لا يوجد اختصاص مضبوط.'])}</p>`}</section>
    <section><h2>${t(lang,['Sections','الفروع'])}</h2><ul>${data.sections.map(s=>`<li><bdi>${esc(s.label)}</bdi> ·
      <bdi>${esc(disciplineName(s.discipline_id))}</bdi>${s.discipline?' · '+t(lang,['Libellé historique','التسمية التاريخية'])+': <bdi>'+esc(s.discipline)+'</bdi>':''}
      ${s.archived_at?' · '+t(lang,['Archivé','مؤرشف']):''}</li>`).join('')}</ul></section>
    <section><h2>${t(lang,['Groupes et équipes','الأفواج والفرق'])}</h2><ul>${data.groups.map(g=>{
      const cat=data.categories.find(c=>c.id===g.category_id);
      const label=esc((data.sections.find(s=>s.id===g.section_id)?.label??'')+' · '+g.label+' · '+g.season);
      return `<li>${g.archived_at?label:`<a href="/activities/groups/${esc(g.id)}?lang=${lang}"><bdi>${label}</bdi></a>`}
        · <bdi>${esc(disciplineName(g.discipline_id))}</bdi> · ${t(lang,g.kind==='team'?['Équipe','فريق']:g.kind==='group'?['Groupe','فوج']:['Non configuré','غير مضبوط'])}
        ${cat?' · <bdi>'+esc(local(lang,cat))+'</bdi>':''}</li>`;
    }).join('')}</ul></section>`;
  const forms=data.canWrite?form(lang,'discipline.create',['Nouvelle discipline','اختصاص جديد'],code(lang)+labels(lang),['Créer la discipline','إنشاء الاختصاص'])+
    (data.canAttach&&candidates.length&&unassigned.length?form(lang,'discipline.activate',['Rattacher une discipline à la déclaration de l’organisation','ربط اختصاص بتصريح المنظمة'],
      opt(lang,'disciplineId',['Candidate','مرشحة'],candidates.map(d=>({id:d.id,label:disciplineName(d.id)})))+
      opt(lang,'declaredLabel',['Discipline déclarée','اختصاص مصرح به'],unassigned.map(d=>({id:d.label,label:d.label}))),
      ['Confirmer le rattachement','تأكيد الربط']):'')+
    (archived.length?form(lang,'discipline.restore',['Restaurer une discipline archivée','استعادة اختصاص مؤرشف'],
      opt(lang,'disciplineId',['Discipline','الاختصاص'],archived.map(d=>({id:d.id,label:disciplineName(d.id)}))),['Restaurer','استعادة']):'')+
    (disciplines.length?form(lang,'discipline.rename',['Renommer une discipline','تعديل تسمية الاختصاص'],disciplineChoice()+labels(lang),['Enregistrer','حفظ'])+
      form(lang,'category.create',['Nouvelle catégorie','فئة جديدة'],disciplineChoice()+code(lang)+labels(lang),['Créer la catégorie','إنشاء الفئة'])+
      form(lang,'season.create',['Nouvelle saison','موسم جديد'],disciplineChoice()+
        field(lang,'label',['Saison (libellé exact du groupe)','الموسم (تسمية الفوج نفسها)'],'required maxlength="40"')+
        field(lang,'startsOn',['Début (facultatif)','البداية (اختياري)'],'type="date"')+
        field(lang,'endsOn',['Fin (facultatif)','النهاية (اختياري)'],'type="date"'),['Créer la saison','إنشاء الموسم'])+
      (data.canAttach&&sections.length&&operational.length?form(lang,'section.bind',['Rattacher une section','ربط فرع'],
        opt(lang,'sectionId',['Section','الفرع'],sections.map(s=>({id:s.id,label:s.label+' · '+disciplineName(s.discipline_id)})))+
        opt(lang,'disciplineId',['Discipline déclarée','اختصاص مصرح به'],operational.map(d=>({id:d.id,label:disciplineName(d.id)}))),
        ['Rattacher','ربط']):'')+
      (data.canAttach&&groups.length?form(lang,'group.configure',['Configurer un groupe ou une équipe','ضبط فوج أو فريق'],
        opt(lang,'groupId',['Groupe','الفوج'],groups.map(g=>({id:g.id,label:disciplineName(g.discipline_id)+' · '+
          (data.sections.find(s=>s.id===g.section_id)?.label??'')+' · '+g.label+' · '+g.season})))+
        opt(lang,'kind',['Organisation','التنظيم'],[{id:'group',label:t(lang,['Groupe','فوج'])},{id:'team',label:t(lang,['Équipe','فريق'])}])+
        opt(lang,'seasonId',['Saison de la même discipline et du même libellé','موسم الاختصاص بنفس التسمية'],
          seasons.filter(s=>operational.some(d=>d.id===s.discipline_id)).map(s=>({id:s.id,label:disciplineName(s.discipline_id)+' · '+s.label})))+
        opt(lang,'categoryId',['Catégorie de la même discipline (facultatif)','فئة الاختصاص (اختياري)'],
          categories.filter(c=>operational.some(d=>d.id===c.discipline_id)).map(c=>({id:c.id,label:disciplineName(c.discipline_id)+' · '+local(lang,c)})),true),
        ['Enregistrer la configuration','حفظ الضبط']):'')+
      form(lang,'discipline.archive',['Archiver une discipline','أرشفة اختصاص'],disciplineChoice(),['Archiver','أرشفة']):''):'';
  const body=notice(lang,error)+`<p><a href="/activities?lang=${lang}">${t(lang,['Retour aux activités','العودة إلى النشاطات'])}</a></p>
    <p>${t(lang,['Une candidate prépare le catalogue sans ouvrir d’activité sportive. Seules les disciplines rattachées explicitement à la déclaration de l’organisation peuvent être utilisées ici pour les sections et groupes. Les catégories sont descriptives. Archivez les sections liées avant leur discipline.',
      'يهيئ الاختصاص المرشح الفهرس دون فتح نشاط رياضي. لا تستخدم للفروع والأفواج هنا إلا الاختصاصات المرتبطة صراحة بتصريح المنظمة. الفئات وصفية. أرشفوا الفروع المرتبطة قبل أرشفة اختصاصها.'])}</p>
    <p>${t(lang,['Disciplines déclarées','الاختصاصات المصرح بها'])}: ${data.declared.map(entry=>'<bdi>'+esc(entry.label)+'</bdi>'+(entry.mapped?'':' · '+t(lang,['Non rattachée','غير مرتبطة']))).join(' · ')||'—'}</p>
    ${data.canWrite&&!data.canAttach?`<p>${t(lang,['La déclaration n’est pas compatible avec le profil actif. Vérifiez le dossier de l’organisation avant tout rattachement.',
      'التصريح غير متوافق مع الملف الساري. تحققوا من ملف المنظمة قبل أي ربط.'])}</p>`:''}
    ${!data.canWrite?`<p>${t(lang,['Consultation uniquement. Aucun droit de modification actif.','للاطلاع فقط. لا توجد صلاحية تعديل سارية.'])}</p>`:''}
    ${data.truncated?`<p>${t(lang,['La liste est limitée (300 disciplines/sections, 500 catégories/saisons/groupes).','القائمة محدودة (300 اختصاص أو فرع، و500 فئة أو موسم أو فوج).'])}</p>`:''}`+list+forms;
  return page(lang,['Configuration sportive','الضبط الرياضي'],body,recette,'/activities');
}
