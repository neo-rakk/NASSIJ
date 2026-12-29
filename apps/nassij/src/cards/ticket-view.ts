import QRCode from 'qrcode';
import type { Language,Text } from '../view.ts';
import { esc,notice,t } from '../view.ts';
import { action,button,hidden } from '../identity/view.ts';
import type { ticketAdmin,ticketForDisplay,myTickets } from './tickets.ts';

export const ticketTitle:Text=['E-billets','التذاكر الإلكترونية'];
const field=(lang:Language,name:string,label:Text,value='',attrs='')=>`<label>${t(lang,label)}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const ref=(lang:Language)=>field(lang,'reference',['Référence de décision','مرجع القرار'],'','required maxlength="120"');
const show=(lang:Language,id:string)=>`<a href="/cards/tickets/show/${esc(id)}?lang=${lang}">${t(lang,['Voir le billet','عرض التذكرة'])}</a>`;
export function ticketAdminPage(lang:Language,data:Awaited<ReturnType<typeof ticketAdmin>>,error?:string){
  const offer=data.offers.find(o=>o.id===data.offer);
  const list=data.offers.map(o=>`<li><a href="/cards/tickets?lang=${lang}&amp;offer=${esc(o.id)}">${esc(lang==='ar'?o.title_ar:o.title_fr)}</a>${o.starts_on?' · '+esc(o.starts_on)+' – '+esc(o.ends_on??''):''}</li>`).join('');
  const form=offer&&data.manage&&data.available&&!offer.locked&&!offer.cancelled_at?action(lang,'/cards/tickets',hidden('backOffer',offer.id)+hidden('action','policy.set')+hidden('offer',offer.id)+
    field(lang,'startsOn',['Début de l’activité','بداية النشاط'],offer.starts_on??'','type="date" required')+
    field(lang,'endsOn',['Fin de l’activité','نهاية النشاط'],offer.ends_on??'','type="date" required')+
    field(lang,'venueFr',['Lieu FR','المكان بالفرنسية'],offer.venue_fr??'','required maxlength="160"')+
    field(lang,'venueAr',['Lieu AR','المكان بالعربية'],offer.venue_ar??'','required maxlength="160"')+
    field(lang,'formulaFr',['Formule FR','الصيغة بالفرنسية'],offer.formula_fr??'','required maxlength="120"')+
    field(lang,'formulaAr',['Formule AR','الصيغة بالعربية'],offer.formula_ar??'','required maxlength="120"')+
    `<label>${t(lang,['Règle d’entrée','قاعدة الدخول'])}<select name="entryMode"><option value="once"${offer.entry_mode==='once'?' selected':''}>${t(lang,['Une entrée totale','دخول واحد'])}</option><option value="daily"${offer.entry_mode==='daily'?' selected':''}>${t(lang,['Une entrée par jour','دخول واحد يوميا'])}</option></select></label>`+ref(lang)+button(lang,['Enregistrer les conditions du billet','حفظ شروط التذكرة'])):'';
  const files=offer&&data.decide?data.files.map(f=>`<li>${esc(f.name)} · ${f.ticket_id?show(lang,f.ticket_id)+action(lang,'/cards/tickets',hidden('backOffer',offer.id)+
    hidden('action','revoke')+hidden('ticket',f.ticket_id)+ref(lang)+button(lang,['Révoquer','إلغاء التذكرة'])):data.available&&offer.starts_on&&!offer.cancelled_at?action(lang,'/cards/tickets',hidden('backOffer',offer.id)+
    hidden('action','issue')+hidden('application',f.id)+ref(lang)+button(lang,['Émettre le billet','إصدار التذكرة'])):''}</li>`).join(''):'';
  const cancel=offer&&data.manage&&offer.starts_on&&!offer.cancelled_at?action(lang,'/cards/tickets',
    hidden('backOffer',offer.id)+hidden('action','policy.cancel')+hidden('offer',offer.id)+ref(lang)+button(lang,['Invalider définitivement les billets et entrées','إبطال التذاكر والدخول نهائيا'])):'';
  return notice(lang,error)+`<p>${t(lang,['Configurez la période réelle de l’activité, distincte des dates d’inscription. Les conditions sont figées dès la première émission, entrée ou liaison à une séance.','حددوا مدة النشاط الفعلية، وهي منفصلة عن فترة التسجيل. تثبت الشروط عند أول إصدار أو دخول أو ربط بحصة.'])}</p>
    ${data.available?'':'<p>'+t(lang,['Émission réservée à Pro ; historique conservé.','الإصدار مخصص للنسخة الاحترافية؛ السجل محفوظ.'])+'</p>'}<ul>${list}</ul>${form}${cancel}
    ${offer?.cancelled_at?'<p>'+t(lang,['Billets et entrées invalidés','التذاكر والدخول مبطلة'])+'</p>':''}${offer?.locked?'<p>'+t(lang,['Conditions figées.','الشروط ثابتة.'])+'</p>':''}<ul>${files}</ul>`;
}
export function myTicketPage(lang:Language,items:Awaited<ReturnType<typeof myTickets>>){
  return `<ul>${items.map(f=>`<li>${esc(f.name)} · ${esc(lang==='ar'?f.title_ar:f.title_fr)} · ${show(lang,f.id)}</li>`).join('')}</ul>`+
    (!items.length?'<p>'+t(lang,['Aucun billet.','لا توجد تذاكر.'])+'</p>':'');
}
export async function printTicket(lang:Language,data:Awaited<ReturnType<typeof ticketForDisplay>>){
  const f=data.ticket;
  const image=data.code?await QRCode.toString(data.code,{type:'svg',errorCorrectionLevel:'M',width:180,margin:4}):'';
  const states:Record<string,Text>={active:['Valide','صالحة'],scheduled:['À venir','قادمة'],revoked:['Révoqué','ملغاة'],expired:['Expiré','منتهية'],invalid:['Invalide','غير صالحة'],unavailable:['Indisponible','غير متاحة']};
  return `<!doctype html><html lang="${lang}" dir="${lang==='ar'?'rtl':'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${t(lang,ticketTitle)}</title><link rel="stylesheet" href="/cards/ticket.css"></head><body><main>
    <article class="ticket"><header><p>${esc(f.organisation)}</p><h1>${t(lang,ticketTitle)}</h1><h2>${esc(lang==='ar'?f.title_ar:f.title_fr)}</h2></header>
    <dl><dt>${t(lang,['Bénéficiaire','المستفيد'])}</dt><dd>${esc(f.name)}</dd>
    <dt>${t(lang,['Période','الفترة'])}</dt><dd><bdi>${esc(f.starts_on)} – ${esc(f.ends_on)}</bdi></dd>
    <dt>${t(lang,['Lieu','المكان'])}</dt><dd>${esc(lang==='ar'?f.venue_ar:f.venue_fr)}</dd>
    <dt>${t(lang,['Formule','الصيغة'])}</dt><dd>${esc(lang==='ar'?f.formula_ar:f.formula_fr)}</dd>
    <dt>${t(lang,['Entrée','الدخول'])}</dt><dd>${f.entry_mode==='daily'?t(lang,['Une fois par jour','مرة يوميا']):t(lang,['Une fois','مرة واحدة'])}</dd>
    <dt>${t(lang,['Référence','المرجع'])}</dt><dd><bdi>${esc(f.id)}</bdi></dd>
    <dt>${t(lang,['État','الحالة'])}</dt><dd>${t(lang,states[data.state]??states.invalid!)}</dd></dl>
    ${image?'<div class="ticket-qr" role="img" aria-label="'+t(lang,['QR du billet','رمز التذكرة'])+'">'+image+'</div>':'<p>'+t(lang,['QR indisponible.','الرمز غير متاح.'])+'</p>'}
    <p>${t(lang,['Ce titre nominatif ne confère aucun droit d’adhésion, de vote ou d’accès général. Le contrôle d’entrée respecte la période et la règle de l’événement.','لا تمنح هذه التذكرة الاسمية حق العضوية أو التصويت أو الدخول العام. يخضع الدخول لفترة الفعالية وقاعدتها.'])}</p></article>
    <button type="button" data-print>${t(lang,['Imprimer / enregistrer en PDF','طباعة / حفظ PDF'])}</button></main><script src="/cards/camera.js" defer></script></body></html>`;
}
export const ticketStyle='body{margin:1rem;font:16px system-ui,sans-serif;color:#183d30;background:#f6f8f6}main{max-width:38rem;margin:auto}.ticket{background:white;border:2px solid #28523e;border-radius:1rem;padding:1.2rem;overflow-wrap:anywhere}.ticket header{border-bottom:1px dashed #28523e}h1{font-size:1.5rem}h2{font-size:1.25rem}dt{font-weight:600}dd{margin:0 0 .8rem}.ticket-qr{display:grid;place-items:center}.ticket-qr svg{max-width:100%;height:auto}button{padding:.8rem;margin:1rem 0;background:#28523e;color:white;border:0;border-radius:.4rem}@media print{body{background:white}button{display:none}.ticket{break-inside:avoid}}';
