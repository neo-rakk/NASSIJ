import type { Language, Text } from '../view.ts';
import { esc, notice, t } from '../view.ts';
import { action, button, hidden } from '../identity/view.ts';
import type { cardRetentionDesk } from './retention.ts';

export const retentionTitle:Text=['Conservation des cartes','حفظ البطاقات'];
export function retentionPage(lang:Language,data:Awaited<ReturnType<typeof cardRetentionDesk>>,error?:string,updated=false){
  const reference=(value='')=>`<label>${t(lang,['Référence de la décision applicable','مرجع القرار المعمول به'])}<input name="reference" required maxlength="120" value="${esc(value)}"></label>`;
  const route='/cards/retention';
  const form=action(lang,route,hidden('action','policy.set')+
    `<label>${t(lang,['Durée de conservation (jours)','مدة الحفظ (بالأيام)'])}<input name="days" type="number" min="1" max="36500" required value="${data.policy?.days??''}"></label>`+
    reference(data.policy?.reference)+button(lang,['Enregistrer la règle','حفظ القاعدة']));
  const clear=data.policy?action(lang,route,hidden('action','policy.clear')+reference()+button(lang,['Retirer la règle (suspend la purge)','إزالة القاعدة (تعليق الحذف)'])):'';
  const cards=data.cards.map(card=>`<li><bdi>${esc(card.id)}</bdi> · <bdi>${esc(card.closed_at)}</bdi> · ${t(lang,card.held?['Justificatif lié : conservée','دليل مرتبط: محفوظة']:card.due?['Échéance atteinte','انقضت المدة']:['Non purgeable','غير قابلة للحذف'])}
    ${card.due&&!card.held?action(lang,route,hidden('action','purge')+hidden('card',card.id)+reference()+
      `<label><input type="checkbox" name="confirm" value="yes" required>${t(lang,['Confirmer la suppression irréversible de cette carte historique','تأكيد الحذف النهائي لهذه البطاقة التاريخية'])}</label>`+
      button(lang,['Purger cette carte','حذف هذه البطاقة'])):''}</li>`).join('');
  return notice(lang,error)+(updated?`<p role="status">${t(lang,['Opération enregistrée.','تم تسجيل العملية.'])}</p>`:'')+
    `<p>${t(lang,['Aucune durée légale n’est présumée. La règle doit être fondée sur une décision applicable et sa référence. Sans règle, aucune purge. Les cartes encore valides et les justificatifs liés sont protégés. Les adhésions, photos et autres preuves ne sont pas supprimées.','لا تفترض أي مدة قانونية. يجب أن تستند القاعدة إلى قرار معمول به ومرجعه. دون قاعدة لا حذف. البطاقات السارية والأدلة المرتبطة محمية. لا تحذف العضويات أو الصور أو الأدلة الأخرى.'])}</p>
    ${form}${clear}<h2>${t(lang,['Historique clôturé (100 premières cartes)','السجل المغلق (أول 100 بطاقة)'])}</h2><ul>${cards}</ul>
    <a href="/cards?lang=${lang}">${t(lang,['Retour aux cartes','العودة إلى البطاقات'])}</a>`;
}
