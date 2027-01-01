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
const catalogueForm=(lang:Language,action:string,title:Text,contents:string,button:Text,address:string)=>`<section><h2>${t(lang,title)}</h2>
  <form class="panel" action="${esc(address)}" method="post"><input type="hidden" name="action" value="${action}">
  ${contents}${field(lang,'reference',['Justificatif de la décision','مرجع القرار'],'required maxlength="120"')}<button>${t(lang,button)}</button></form></section>`;
const labels=(lang:Language)=>field(lang,'labelFr',['Libellé français','التسمية بالفرنسية'],'required maxlength="80"')+
  field(lang,'labelAr',['Libellé arabe','التسمية بالعربية'],'required maxlength="80" dir="rtl"');
const code=(lang:Language)=>field(lang,'code',['Code stable (minuscules, chiffres, tiret)','رمز ثابت (حروف لاتينية صغيرة وأرقام وشرطة)'],
  'required maxlength="30" pattern="[a-z0-9][a-z0-9\\-]{0,29}" dir="ltr"');

export function sportCataloguePage(lang:Language,recette:boolean,data:Data,error?:string) {
  const scope=data.scope;
  const address=catalogueAddress(lang,scope);
  const form=(language:Language,action:string,title:Text,contents:string,button:Text)=>
    catalogueForm(language,action,title,contents,button,address);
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
      <p><a href="${esc(directoryAddress(lang,'group','',1,d.id))}">${t(lang,['Groupes de cette discipline','أفواج هذا الاختصاص'])}</a></p>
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
        ${cat?' · <bdi>'+esc(local(lang,cat))+'</bdi>':''} · <a href="${esc(historyAddress(lang,g.id,1))}">${t(lang,['Historique de classement','سجل التصنيف'])}</a></li>`;
    }).join('')}</ul></section>`;
  const categorySearch=data.canWrite&&scope.groupId?`<form method="get" action="/activities/sport" class="panel"><input type="hidden" name="lang" value="${lang}">
    ${(['disciplineId','groupId','sectionId'] as const).filter(key=>scope[key]).map(key=>`<input type="hidden" name="${key}" value="${esc(scope[key]!)}">`).join('')}
    ${field(lang,'categoryQ',['Rechercher une catégorie pour ce groupe','البحث عن فئة لهذا الفوج'],`type="search" maxlength="100" value="${esc(scope.categoryQ??'')}"`)}
    <button>${t(lang,['Filtrer les catégories','تصفية الفئات'])}</button></form>`:'';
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
    <p><a href="${esc(directoryAddress(lang,scope?.disciplineId?'group':'discipline','',1,scope?.disciplineId))}">${t(lang,['Annuaire sportif : rechercher et parcourir','الدليل الرياضي: البحث والتصفح'])}</a> ·
    <a href="${esc('/activities/sport/dossiers?'+new URLSearchParams({lang,...(scope?.disciplineId?{disciplineId:scope.disciplineId}:{})}))}">${t(lang,['Dossiers sportifs','الملفات الرياضية'])}</a> ·
    <a href="${esc('/activities/sport/competitions?'+new URLSearchParams({lang,...(scope?.disciplineId?{disciplineId:scope.disciplineId}:{})}))}">${t(lang,['Compétitions et déplacements','المنافسات والتنقلات'])}</a>${scope?.disciplineId||scope?.groupId||scope?.sectionId?` · <a href="${esc(catalogueAddress(lang))}">${t(lang,['Toutes les disciplines et sections','جميع الاختصاصات والفروع'])}</a>`:''}</p>
    <p>${t(lang,['Une candidate prépare le catalogue sans ouvrir d’activité sportive. Seules les disciplines rattachées explicitement à la déclaration de l’organisation peuvent être utilisées ici pour les sections et groupes. Les catégories sont descriptives. Archivez les sections liées avant leur discipline.',
      'يهيئ الاختصاص المرشح الفهرس دون فتح نشاط رياضي. لا تستخدم للفروع والأفواج هنا إلا الاختصاصات المرتبطة صراحة بتصريح المنظمة. الفئات وصفية. أرشفوا الفروع المرتبطة قبل أرشفة اختصاصها.'])}</p>
    <p>${t(lang,['Disciplines déclarées','الاختصاصات المصرح بها'])}: ${data.declared.map(entry=>'<bdi>'+esc(entry.label)+'</bdi>'+(entry.mapped?'':' · '+t(lang,['Non rattachée','غير مرتبطة']))).join(' · ')||'—'}</p>
    ${data.canWrite&&!data.canAttach?`<p>${t(lang,['La déclaration n’est pas compatible avec le profil actif. Vérifiez le dossier de l’organisation avant tout rattachement.',
      'التصريح غير متوافق مع الملف الساري. تحققوا من ملف المنظمة قبل أي ربط.'])}</p>`:''}
    ${!data.canWrite?`<p>${t(lang,['Consultation uniquement. Aucun droit de modification actif.','للاطلاع فقط. لا توجد صلاحية تعديل سارية.'])}</p>`:''}
    ${data.truncated?`<p>${t(lang,['Ce formulaire ne montre qu’une partie du catalogue. Utilisez l’annuaire pour rechercher tous les éléments et accéder à leur configuration.','يعرض هذا النموذج جزءًا فقط من الدليل. استخدم الدليل للبحث في جميع العناصر والوصول إلى ضبطها.'])}</p>`:''}`+list+categorySearch+forms;
  return page(lang,['Configuration sportive','الضبط الرياضي'],body,recette,'/activities/sport');
}


type DirectoryKind='discipline'|'category'|'season'|'section'|'group';
type Scope={disciplineId?:string;groupId?:string;sectionId?:string;categoryQ?:string};
type DirectoryRow=Localised&{id:string;detail:string|null;discipline_id:string|null;discipline_fr:string|null;
  discipline_ar:string|null;archived_at:string|null;group_kind?:'group'|'team'|null};
type DirectoryData={kind:DirectoryKind;q:string;disciplineId?:string;discipline?:Localised;page:number;hasNext:boolean;rows:DirectoryRow[]};
type HistoryData={group:{id:string;label:string;season:string};page:number;hasNext:boolean;
  rows:{id:string;category_fr:string|null;category_ar:string|null;season_label:string;kind:'group'|'team';
    reference:string;recorded_by:string;recorded_at:string}[]};
const kinds:Record<DirectoryKind,Text>={discipline:['Disciplines','الاختصاصات'],category:['Catégories','الفئات'],
  season:['Saisons','المواسم'],section:['Sections','الفروع'],group:['Groupes et équipes','الأفواج والفرق']};
const directoryAddress=(lang:Language,kind:DirectoryKind,q:string,page:number,disciplineId?:string)=>
  '/activities/sport/directory?'+new URLSearchParams({lang,kind,q,page:String(page),...(disciplineId?{disciplineId}:{})});
const catalogueAddress=(lang:Language,scope?:Scope)=>'/activities/sport?'+new URLSearchParams({lang,
  ...(scope?.disciplineId?{disciplineId:scope.disciplineId}:{}),...(scope?.groupId?{groupId:scope.groupId}:{}),
  ...(scope?.sectionId?{sectionId:scope.sectionId}:{}),...(scope?.categoryQ?{categoryQ:scope.categoryQ}:{})});
const historyAddress=(lang:Language,groupId:string,page:number)=>
  '/activities/sport/groups/'+encodeURIComponent(groupId)+'/history?'+new URLSearchParams({lang,page:String(page)});
function pagination(lang:Language,current:number,hasNext:boolean,address:(page:number)=>string) {
  return `<nav aria-label="${t(lang,['Pagination','ترقيم الصفحات'])}"><p>
    ${current>1?`<a href="${esc(address(current-1))}" rel="prev">${t(lang,['Page précédente','الصفحة السابقة'])}</a> · `:''}
    ${t(lang,['Page','الصفحة'])} <bdi>${current}</bdi>${hasNext?` · <a href="${esc(address(current+1))}" rel="next">${t(lang,['Page suivante','الصفحة التالية'])}</a>`:''}</p></nav>`;
}
export function sportDirectoryPage(lang:Language,recette:boolean,data:DirectoryData) {
  const {kind,q,disciplineId}=data;
  const scopeName=data.discipline;
  const filter=disciplineId?`<p>${t(lang,['Filtré par discipline','تصفية حسب الاختصاص'])}${scopeName?
    ' : <bdi>'+esc(local(lang,scopeName))+'</bdi>':''}
    · <a href="${esc(directoryAddress(lang,kind,q,1))}">${t(lang,['Retirer le filtre de discipline','إزالة تصفية الاختصاص'])}</a></p>`:'';
  const form=`<form class="panel" action="/activities/sport/directory" method="get">
    <input type="hidden" name="lang" value="${lang}">${disciplineId?`<input type="hidden" name="disciplineId" value="${esc(disciplineId)}">`:''}
    <label>${t(lang,['Type d’élément','نوع العنصر'])}<select name="kind">${(Object.keys(kinds) as DirectoryKind[]).map(k=>
      `<option value="${k}"${kind===k?' selected':''}>${t(lang,kinds[k])}</option>`).join('')}</select></label>
    ${field(lang,'q',['Rechercher par nom ou code','البحث بالاسم أو الرمز'],`type="search" maxlength="100" dir="auto" value="${esc(q)}"`)}
    <button>${t(lang,['Rechercher','بحث'])}</button></form>`;
  const rows=data.rows.map(row=>{
    const label=local(lang,row);
    const discipline=lang==='ar'?row.discipline_ar:row.discipline_fr;
    const id=kind==='discipline'?row.id:row.discipline_id??undefined;
    const scopes:Scope={disciplineId:id,...(kind==='section'?{sectionId:row.id}:{}),...(kind==='group'?{groupId:row.id}:{})};
    const management=` · <a href="${esc(catalogueAddress(lang,scopes))}">${t(lang,['Configuration','الضبط'])}</a>`;
    return `<li><strong><bdi>${esc(label)}</bdi></strong>${row.detail?' · <bdi>'+esc(row.detail)+'</bdi>':''}
      ${row.archived_at?' · '+t(lang,['Archivé','مؤرشف']):''}
      ${kind==='group'?' · '+t(lang,row.group_kind==='team'?['Équipe','فريق']:row.group_kind==='group'?['Groupe','فوج']:['Non configuré','غير مضبوط']):''}
      ${kind!=='discipline'&&discipline?' · <a href="'+esc(directoryAddress(lang,'group','',1,id))+'"><bdi>'+esc(discipline)+'</bdi></a>':''}
      ${management}${kind==='discipline'?` · <a href="${esc(directoryAddress(lang,'group','',1,row.id))}">${t(lang,['Parcourir cette discipline','تصفح هذا الاختصاص'])}</a>`:''}
      ${kind==='group'?` · <a href="${esc(historyAddress(lang,row.id,1))}">${t(lang,['Historique de classement','سجل التصنيف'])}</a>`:''}</li>`;
  }).join('');
  const body=`<p><a href="${esc(catalogueAddress(lang))}">${t(lang,['Retour à la configuration sportive','العودة إلى الضبط الرياضي'])}</a></p>
    ${filter}${form}<section><h2>${t(lang,kinds[kind])}</h2>${rows?`<ul>${rows}</ul>`:`<p>${t(lang,['Aucun résultat pour cette page.','لا توجد نتائج لهذه الصفحة.'])}</p>`}
    ${pagination(lang,data.page,data.hasNext,p=>directoryAddress(lang,kind,q,p,disciplineId))}</section>`;
  return page(lang,['Annuaire sportif','الدليل الرياضي'],body,recette,'/activities/sport/directory');
}
export function sportHistoryPage(lang:Language,recette:boolean,data:HistoryData) {
  const {group}=data;
  const body=`<p><a href="${esc(directoryAddress(lang,'group','',1))}">${t(lang,['Retour aux groupes et équipes','العودة إلى الأفواج والفرق'])}</a></p>
    <h2><bdi>${esc(group.label)}</bdi> · <bdi>${esc(group.season)}</bdi></h2>
    ${data.rows.length?`<ol>${data.rows.map(row=>`<li><p><bdi dir="ltr">${esc(row.recorded_at)}</bdi> · ${t(lang,row.kind==='team'?['Équipe','فريق']:['Groupe','فوج'])}
      · ${t(lang,['Saison','الموسم'])} : <bdi>${esc(row.season_label)}</bdi></p>
      <p>${t(lang,['Catégorie','الفئة'])} : <bdi>${esc((lang==='ar'?row.category_ar:row.category_fr)??t(lang,['Aucune','لا توجد']))}</bdi>
      · ${t(lang,['Référence','المرجع'])} : <bdi>${esc(row.reference)}</bdi>
      · ${t(lang,['Identifiant du compte ayant enregistré','معرّف الحساب الذي قام بالتسجيل'])} : <bdi dir="ltr">${esc(row.recorded_by)}</bdi></p></li>`).join('')}</ol>`
      :`<p>${t(lang,['Aucune décision de classement sur cette page.','لا توجد قرارات تصنيف في هذه الصفحة.'])}</p>`}
    ${pagination(lang,data.page,data.hasNext,p=>historyAddress(lang,group.id,p))}`;
  return page(lang,['Historique de classement','سجل التصنيف'],body,recette,'/activities/sport/groups/'+encodeURIComponent(group.id)+'/history');
}
