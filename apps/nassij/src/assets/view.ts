import { badge } from '../../../../packages/ui/src/kit.ts';
import { dinars } from '../finance/money.ts';
import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { provenances } from '../takeover/records.ts';
import { assetStates } from './commands.ts';
import type { Asset, assetRegister } from './commands.ts';

type Data = Awaited<ReturnType<typeof assetRegister>>;
const stateNames: Record<(typeof assetStates)[number], Text> = {
  good: ['Bon état', 'حالة جيدة'], worn: ['Usé', 'مستعمل'], damaged: ['Dégradé', 'متضرر'], unknown: ['Non constaté', 'غير معاين'],
};
const provenanceNames: Record<(typeof provenances)[number], Text> = {
  original: ['Pièce originale', 'وثيقة أصلية'], 'certified-copy': ['Copie certifiée', 'نسخة مطابقة للأصل'],
  copy: ['Copie', 'نسخة'], register: ['Registre de l’organisation', 'سجل المنظمة'],
  declaration: ['Déclaration sans pièce', 'تصريح دون وثيقة'],
};

const choose = (lang: Language, name: string, label: Text, entries: [string, Text][], selected: string, id: string) =>
  `<div class="field"><label for="${id}">${t(lang, label)}</label><select id="${id}" name="${name}">` +
  entries.map(([value, text]) => `<option value="${value}"${value === selected ? ' selected' : ''}>${t(lang, text)}</option>`)
    .join('') + '</select></div>';
const states = (lang: Language, selected: string, id: string) =>
  choose(lang, 'state', ['État', 'الحالة'], assetStates.map((value) => [value, stateNames[value]]), selected, id);
const form = (lang: Language, content: string, submit: Text) =>
  `<form class="panel" action="/assets/command?lang=${lang}" method="post">${content}<button>${t(lang, submit)}</button></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
const where = (lang: Language, asset: Partial<Asset>, id: string) =>
  field(lang, 'location', ['Emplacement', 'المكان'], `maxlength="120" id="${id}-location" value="${esc(asset.location ?? '')}"`) +
  field(lang, 'holder', ['Détenteur ou responsable', 'الحائز أو المسؤول'], `maxlength="120" id="${id}-holder" value="${esc(asset.holder ?? '')}"`);
const proof = (lang: Language, id: string) => field(lang, 'reference', ['Référence du justificatif', 'مرجع الإثبات'],
  `required maxlength="120" id="${id}"`);

const addForm = (lang: Language) =>
  `<details><summary>${t(lang, ['Inscrire un bien', 'تسجيل ملك'])}</summary>` + form(lang, hidden('action', 'asset.record') +
    field(lang, 'label', ['Désignation', 'التسمية'], 'required maxlength="160" id="asset-label"') +
    field(lang, 'category', ['Catégorie', 'الصنف'], 'required maxlength="80" id="asset-category"') +
    field(lang, 'quantity', ['Quantité', 'الكمية'], 'type="number" min="1" max="1000000" value="1" required id="asset-quantity"') +
    states(lang, 'unknown', 'asset-state') + where(lang, {}, 'asset') +
    field(lang, 'acquiredOn', ['Date d’acquisition, si elle est établie', 'تاريخ الاقتناء إن كان ثابتا'], 'type="date" id="asset-date"') +
    field(lang, 'value', ['Valeur d’acquisition (DZD), si elle est établie', 'قيمة الاقتناء (دج) إن كانت ثابتة'], 'maxlength="14" inputmode="decimal" id="asset-value"') +
    choose(lang, 'provenance', ['Provenance', 'المصدر'], provenances.map((value) => [value, provenanceNames[value]]), 'register', 'asset-provenance') +
    proof(lang, 'asset-reference'), ['Inscrire', 'تسجيل']) + '</details>';

function item(lang: Language, data: Data, asset: Asset) {
  const fact = (label: Text, value: string | null) =>
    value ? ` · ${t(lang, label)} : <bdi>${esc(value)}</bdi>` : '';
  const actions = asset.withdrawn_on ? '' : (data.record ? `<details><summary>${t(lang, ['Mettre à jour', 'تحيين'])}</summary>` +
    form(lang, hidden('action', 'asset.update') + hidden('assetId', asset.id) + states(lang, asset.state, 'state-' + asset.id) +
      where(lang, asset, 'at-' + asset.id) + proof(lang, 'update-' + asset.id), ['Enregistrer', 'حفظ']) + '</details>' : '') +
    (data.withdraw ? `<details><summary>${t(lang, ['Sortir de l’inventaire', 'إخراج من الجرد'])}</summary>` +
      form(lang, hidden('action', 'asset.withdraw') + hidden('assetId', asset.id) +
        field(lang, 'withdrawnOn', ['Date de sortie', 'تاريخ الإخراج'], `type="date" required id="out-${asset.id}"`) +
        field(lang, 'note', ['Motif', 'السبب'], `required maxlength="500" id="why-${asset.id}"`) +
        proof(lang, 'proof-' + asset.id), ['Confirmer la sortie', 'تأكيد الإخراج']) + '</details>' : '');
  return `<li><strong dir="auto">${esc(asset.label)}</strong> ` +
    (asset.withdrawn_on ? badge(t(lang, ['Sorti', 'خارج الجرد']), 'neutral') : badge(t(lang, stateNames[asset.state]), asset.state === 'good' ? 'ok' : 'neutral')) +
    `<br><bdi>${esc(asset.category)}</bdi> × ${asset.quantity}` +
    fact(['Emplacement', 'المكان'], asset.location) + fact(['Détenteur', 'الحائز'], asset.holder) +
    fact(['Acquis le', 'اقتني في'], asset.acquired_on) +
    fact(['Valeur', 'القيمة'], asset.acquisition_value === null ? null : dinars(Number(asset.acquisition_value))) +
    fact(['Sorti le', 'أخرج في'], asset.withdrawn_on) + fact(['Justificatif', 'الإثبات'], asset.reference) +
    `<p><a href="/assets/operations/${esc(asset.id)}?lang=${lang}">${t(lang,['Prêts et entretien','الإعارة والصيانة'])}</a></p>` + actions + '</li>';
}

export function assetsPage(lang: Language, recette: boolean, data: Data, error?: string) {
  const body = notice(lang, error) +
    `<p>${t(lang, ['L’inventaire décrit les biens. Il n’écrit rien en comptabilité et ne calcule aucun amortissement.',
      'يصف الجرد الممتلكات. لا يسجل أي قيد محاسبي ولا يحسب أي اهتلاك.'])}</p>` +
    '<p><a href="/assets/usage?lang=' + lang + '">' +
    t(lang, ['Usage, calendrier et export (Pro)', 'الاستعمال والرزنامة والتصدير (برو)']) + '</a></p>' +
    (data.record ? addForm(lang) : '') +
    (data.assets.length ? `<ul>${data.assets.map((asset) => item(lang, data, asset)).join('')}</ul>`
      : `<p>${t(lang, ['Aucun bien inscrit.', 'لا يوجد أي ملك مسجل.'])}</p>`);
  return page(lang, ['Patrimoine et inventaire', 'الممتلكات والجرد'], body, recette, '/assets');
}
