import { randomUUID } from 'node:crypto';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { assetUseDesk } from './operations.ts';

type Data=Awaited<ReturnType<typeof assetUseDesk>>;
const hidden=(name:string,value:string)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;
const stateNames:Record<string,Text>={
  good:['Bon état','حالة جيدة'],worn:['Usé','مستعمل'],damaged:['Dégradé','متضرر'],unknown:['Non constaté','غير معاين'],
};
export function assetOperationsPage(lang:Language,recette:boolean,data:Data,error?:string) {
  const base='/assets/operations/'+data.asset.id;
  const link=(p:number)=>base+'?lang='+lang+'&page='+p+'&q='+encodeURIComponent(data.q);
  const form=(action:string,content:string,label:Text)=>`<form class="panel" method="post" action="${base}?lang=${lang}">
    ${hidden('action',action)+hidden('operationId',randomUUID())}${content}<button>${t(lang,label)}</button></form>`;
  const amount=(id:string,max:number)=>field(lang,'quantity',['Quantité','الكمية'],`type="number" required min="1" max="${max}" value="1" id="${id}"`);
  const proof=(id:string)=>field(lang,'reference',['Référence du justificatif','مرجع الإثبات'],`required maxlength="120" id="${id}"`);
  const due=(id:string)=>field(lang,'dueOn',['Échéance prévue (facultative)','الأجل المتوقع (اختياري)'],`type="date" id="${id}"`);
  const purpose=(id:string)=>field(lang,'purpose',['Objet','الغرض'],`required maxlength="160" id="${id}"`);
  const active=data.canOpen&&data.available>0;
  const borrowerChoices=data.people.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  const loan=active?`<section><h2>${t(lang,['Prêter du matériel','إعارة المعدات'])}</h2>
    <form method="get" action="${base}">${hidden('lang',lang)}
      ${field(lang,'q',['Rechercher une personne','البحث عن شخص'],`maxlength="120" value="${esc(data.q)}" id="borrower-search"`)}
      <button>${t(lang,['Rechercher','بحث'])}</button></form>
    ${data.morePeople?`<p>${t(lang,['Affinez la recherche (100 résultats affichés).','ضيّقوا البحث (100 نتيجة معروضة).'])}</p>`:''}
    ${data.people.length?form('use.open',hidden('kind','loan')+
      `<label for="borrower">${t(lang,['Emprunteur','المستعير'])}</label><select required id="borrower" name="borrowerId"><option value="">${t(lang,['Choisir','اختيار'])}</option>${borrowerChoices}</select>`+
      amount('loan-quantity',data.available)+due('loan-due')+purpose('loan-purpose')+proof('loan-reference'),['Enregistrer le prêt','تسجيل الإعارة']):`<p>${t(lang,['Aucune personne trouvée.','لم يتم العثور على شخص.'])}</p>`}
    ${data.people.length?form('reservation.open',
      `<label for="reservation-borrower">${t(lang,['Bénéficiaire de la réservation','المستفيد من الحجز'])}</label><select required id="reservation-borrower" name="borrowerId"><option value="">${t(lang,['Choisir','اختيار'])}</option>${borrowerChoices}</select>`+
      amount('reservation-quantity',data.available)+field(lang,'startsOn',['Début prévu','البداية المتوقعة'],`type="date" required min="${data.today}" id="reservation-start"`)+
      field(lang,'dueOn',['Échéance de retour prévue','أجل الإرجاع المتوقع'],`type="date" required min="${data.today}" id="reservation-end"`)+
      purpose('reservation-purpose')+proof('reservation-proof'),['Réserver le matériel','حجز المعدات']):''}
    <p>${t(lang,['La quantité réservée est bloquée dès la réservation, sans réutilisation automatique à échéance.',
      'تحجز الكمية منذ التسجيل ولا تتاح تلقائيا عند حلول الأجل.'])}</p>
    </section><section><h2>${t(lang,['Immobiliser pour entretien','تخصيص للصيانة'])}</h2>
    ${form('use.open',hidden('kind','maintenance')+amount('maintenance-quantity',data.available)+due('maintenance-due')+
      purpose('maintenance-purpose')+proof('maintenance-reference'),['Enregistrer l’entretien','تسجيل الصيانة'])}</section>`:'';
  const details=data.uses.map(use=>{
    const title=use.kind==='loan'?t(lang,['Prêt','إعارة']):use.kind==='maintenance'?t(lang,['Entretien','صيانة']):t(lang,['Matériel à contrôler','معدات قيد الفحص']);
    const returns=data.returns.filter(item=>item.use_id===use.id);
    const action=data.canReturn&&use.remaining>0?form('use.return',hidden('useId',use.id)+amount('return-'+use.id,use.remaining)+
      `<label for="condition-${esc(use.id)}">${t(lang,['État constaté','الحالة المعاينة'])}</label>
      <select id="condition-${esc(use.id)}" name="state">${Object.entries(stateNames).filter(([key])=>use.kind!=='unusable'||key==='good'||key==='worn').map(([key,label])=>`<option value="${key}"${key==='unknown'?' selected':''}>${t(lang,label)}</option>`).join('')}</select>`+
      field(lang,'note',['Observation','ملاحظة'],`maxlength="500" id="note-${use.id}"`)+proof('return-proof-'+use.id),
      use.kind==='loan'?['Enregistrer le retour','تسجيل الإرجاع']:use.kind==='maintenance'?['Fin d’immobilisation','إنهاء التخصيص']:['Constater la remise en état','تأكيد صلاحية المعدات']):'';
    return `<li><strong>${title}</strong> · <bdi>${esc(use.purpose)}</bdi> · ${use.quantity}
      ${use.borrower?` · <bdi>${esc(use.borrower)}</bdi>`:''}
      · ${t(lang,['Restant','المتبقي'])}: ${use.remaining}
      <p>${t(lang,['Ouvert le','فتح في'])}: <bdi>${esc(use.opened_at)}</bdi> ·
        ${t(lang,['Justificatif','الإثبات'])}: <bdi>${esc(use.reference)}</bdi>
        ${use.due_on?` · ${t(lang,['Échéance','الأجل'])}: <bdi>${esc(use.due_on)}</bdi>`:''}</p>
      ${returns.length?`<ul>${returns.map(item=>`<li>${item.quantity} · ${t(lang,stateNames[item.state]!)} · <bdi>${esc(item.recorded_at)}</bdi>
        · <bdi>${esc(item.reference)}</bdi>${item.note?' · <bdi>'+esc(item.note)+'</bdi>':''}</li>`).join('')}</ul>`:''}
      ${action}</li>`;
  }).join('');
  const reservations=data.reservations.map(r=>{
    const cancel=data.canReturn&&r.remaining>0?form('reservation.cancel',hidden('reservationId',r.id)+amount('cancel-'+r.id,r.remaining)+proof('cancel-proof-'+r.id),['Annuler la quantité','إلغاء الكمية']):'';
    const fulfill=data.canOpen&&r.remaining>0&&r.starts_on<=data.today&&r.due_on>=data.today
      &&data.asset.state!=='damaged'&&data.asset.state!=='unknown'?form('reservation.fulfill',hidden('reservationId',r.id)+amount('fulfill-'+r.id,r.remaining)+proof('fulfill-proof-'+r.id),['Convertir en prêt','تحويل إلى إعارة']):'';
    const events=data.reservationEvents.filter(e=>e.reservation_id===r.id);
    const trail=events.length?`<ul>${events.map(e=>`<li>${t(lang,e.kind==='cancelled'?['Annulation','إلغاء']:['Conversion en prêt','تحويل إلى إعارة'])}
      · ${e.quantity} · <bdi>${esc(e.recorded_at)}</bdi> · <bdi>${esc(e.reference)}</bdi></li>`).join('')}</ul>`:'';
    return `<li><bdi>${esc(r.borrower)}</bdi> · <bdi>${esc(r.purpose)}</bdi> · ${r.remaining}/${r.quantity}
      · <bdi>${esc(r.starts_on)} – ${esc(r.due_on)}</bdi> · <bdi>${esc(r.reference)}</bdi>${trail}${cancel}${fulfill}</li>`;
  }).join('');
  const body=notice(lang,error)+`<p><a href="/assets?lang=${lang}">${t(lang,['Retour à l’inventaire','العودة إلى الجرد'])}</a></p>
    <h2><bdi>${esc(data.asset.label)}</bdi></h2>
    <p>${t(lang,['Quantité inscrite','الكمية المسجلة'])}: ${data.asset.quantity} ·
      ${t(lang,['Disponible','متاح'])}: ${data.available} · ${t(lang,['Prêté','معار'])}: ${data.stock.loaned} · ${t(lang,['En entretien','قيد الصيانة'])}: ${data.stock.maintenance} · ${t(lang,['Réservé','محجوز'])}: ${data.stock.reserved} · ${t(lang,['Inutilisable ou non vérifié','غير صالح أو غير معاين'])}: ${data.stock.unusable}</p>
    <p>${t(lang,['Un retour dégradé ou non constaté reste bloqué jusqu’à une vérification documentée. Aucune écriture comptable automatique.',
      'يبقى المرتجع المتضرر أو غير المعاين محجوزا حتى التحقق الموثق. لا يوجد قيد محاسبي تلقائي.'])}</p>
    ${!data.canOpen&&data.edition==='essentiel'?`<p>🔒 Pro · ${t(lang,['Les nouveaux prêts et immobilisations sont réservés à Pro. Les opérations existantes restent consultables.',
      'الإعارات والتخصيصات الجديدة للنسخة المحترفة. تبقى العمليات السابقة قابلة للاطلاع.'])}</p>`:''}
    <p>${t(lang,['Prêts en retard','إعارات متأخرة'])}: ${Number(data.alerts.find(a=>a.kind==='loan')?.count??0)}
      · ${t(lang,['Réservations échues à régulariser','حجوزات منتهية للتسوية'])}: ${Number(data.alerts.find(a=>a.kind==='reservation')?.count??0)}</p>
    ${loan}<section><h2>${t(lang,['Réservations','الحجوزات'])}</h2>${reservations?`<ul>${reservations}</ul>`:`<p>${t(lang,['Aucune réservation.','لا توجد حجوزات.'])}</p>`}${data.moreReservationEvents?`<p>${t(lang,['Les 200 derniers événements de cette page sont affichés ; tous restent conservés.','تعرض آخر 200 حدث لهذه الصفحة؛ وتبقى جميعها محفوظة.'])}</p>`:''}</section>
    <section><h2>${t(lang,['Historique des allocations','سجل التخصيصات'])}</h2>
      ${details?`<ul>${details}</ul>`:`<p>${t(lang,['Aucune opération.','لا توجد عمليات.'])}</p>`}
      ${data.moreReturns?`<p>${t(lang,['Les 200 derniers retours de cette page sont affichés ; tous restent conservés.',
        'تعرض آخر 200 عملية إرجاع لهذه الصفحة؛ وتبقى جميعها محفوظة.'])}</p>`:''}
      <nav aria-label="${t(lang,['Pagination','ترقيم الصفحات'])}">${data.page>1?`<a href="${esc(link(data.page-1))}">${t(lang,['Précédent','السابق'])}</a>`:''}
        ${data.more?`<a href="${esc(link(data.page+1))}">${t(lang,['Suivant','التالي'])}</a>`:''}</nav></section>`;
  return page(lang,['Prêts et entretien','الإعارة والصيانة'],body,recette,'/assets');
}
