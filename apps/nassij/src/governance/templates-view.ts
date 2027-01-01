// FR/AR RTL views for statutory working templates, transmission dossier and handover dossier (ED-015/ED-016).
import { badge } from '../../../../packages/ui/src/kit.ts';
import { esc, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import type { governanceTemplates, handoverDossier } from './templates.ts';

type TemplatesData = Awaited<ReturnType<typeof governanceTemplates>>;
type HandoverData = Awaited<ReturnType<typeof handoverDossier>>;

const heading = (lang: Language, text: Text) => `<h2>${t(lang, text)}</h2>`;

export function templatesPage(lang: Language, recette: boolean, data: TemplatesData, error?: string) {
  const id = data.identity;
  const officers = data.officers.length
    ? `<ul>${data.officers.map((o) => `<li><bdi>${esc(o.organ_label)}</bdi> · <bdi>${esc(o.function_code)}</bdi> : ` +
      `<bdi>${esc(o.person_name)}</bdi> · <a href="/governance/handover/${esc(o.id)}?lang=${lang}">` +
      `${t(lang, ['Dossier de passation', 'ملف تسليم المهام'])}</a></li>`).join('')}</ul>`
    : `<p>${t(lang, ['Aucun mandat actif enregistré.', 'لا توجد عهدة سارية مسجلة.'])}</p>`;
  const pending = data.obligations.filter((o) => o.state === 'pending');
  const formalities = pending.length
    ? `<ul>${pending.map((o) => `<li><strong>${esc(lang === 'ar' ? o.title.ar : o.title.fr)}</strong> ` +
      badge(t(lang, ['En attente', 'قيد التنفيذ']), 'warn') +
      `<br>${t(lang, ['Échéance', 'الأجل'])} : <bdi dir="ltr">${esc(o.due_at.slice(0, 10))}</bdi> · ` +
      `${t(lang, ['Pièce attendue', 'الوثيقة المطلوبة'])} : <bdi>${esc(o.evidence_expected)}</bdi></li>`).join('')}</ul>`
    : `<p>${t(lang, ['Aucune formalité en attente.', 'لا توجد إجراءات معلقة.'])}</p>`;
  const archives = data.archives.length
    ? `<ul>${data.archives.slice(0, 20).map((a) => `<li><bdi>${esc(a.title)}</bdi> · <bdi>${esc(a.location)}</bdi> · ` +
      `<bdi>${esc(a.reference)}</bdi></li>`).join('')}</ul>`
    : `<p>${t(lang, ['Aucun document inscrit au registre.', 'لا توجد وثيقة مسجلة في السجل.'])}</p>`;
  const identityBlock = `<section class="panel">${heading(lang, ['Identité juridique et références', 'الهوية القانونية والمراجع'])}` +
    `<p><strong><bdi>${esc(id.legal_name)}</bdi></strong> · <bdi>${esc(id.seat)}</bdi><br>` +
    `${t(lang, ['Enregistrement', 'التسجيل'])} : <bdi dir="ltr">${esc(id.registration_ref ?? '—')}</bdi>` +
    (id.approval_ref ? ` · ${t(lang, ['Agrément', 'الاعتماد'])} : <bdi dir="ltr">${esc(id.approval_ref)}</bdi>` : '') +
    ` · ${t(lang, ['Date de préparation', 'تاريخ الإعداد'])} : <bdi dir="ltr">${esc(data.today)}</bdi></p></section>`;
  const disclaimer = `<p class="panel">${t(lang, [
    'Ces modèles de travail préremplis facilitent la rédaction des PV, rapports et dossiers de transmission. Ils doivent être relus, complétés et signés par les responsables compétents ; NASSIJ n’effectue aucun dépôt officiel et ne produit pas de signature électronique qualifiée.',
    'تسهل هذه النماذج الأولية المعبأة مسبقاً تحرير المحاضر والتقارير وملفات الإيداع. يجب مراجعتها واستكمالها وتوقيعها من طرف المسؤولين المؤهلين؛ لا يقوم نسيج بأي إيداع رسمي ولا ينشئ توقيعاً إلكترونياً موصوفاً.',
  ])}</p>`;
  const modelCard = (title: Text, lines: Text[]) => `<details class="panel"><summary><strong>${t(lang, title)}</strong></summary>` +
    `<ul>${lines.map((line) => `<li>${t(lang, line)}</li>`).join('')}</ul></details>`;
  const models = heading(lang, ['Modèles statutaires et formalités (FR / AR)', 'النماذج الأساسية والإجراءات (فرنسية / عربية)']) +
    modelCard(['Modèle de procès-verbal (AG / Bureau)', 'نموذج محضر اجتماع (جمعية عامة / مكتب)'], [
      ['En-tête : dénomination, siège, référence d’enregistrement et date/lieu de la séance.', 'الترويسة: التسمية، المقر، مرجع التسجيل وتاريخ ومكان الجلسة.'],
      ['Constat du quorum, liste de présence et procurations vérifiées.', 'معاينة النصاب القانوني وقائمة الحضور والوكالات المتحقق منها.'],
      ['Ordre du jour, résolutions adoptées/rejetées et décompte des voix.', 'جدول الأعمال والقرارات المصادق عليها/المرفوضة وتعداد الأصوات.'],
      ['Signatures manuscrites du président de séance et du secrétaire de séance.', 'التوقيعات الخطية لرئيس الجلسة وكاتب الجلسة.'],
    ]) +
    modelCard(['Modèle de rapport moral', 'نموذج التقرير الأدبي'], [
      ['Rappel de l’objet statutaire et des activités réalisées sur la période.', 'التذكير بالهدف الأساسي والنشاطات المنجزة خلال الفترة.'],
      ['Bilan des adhésions, des sections/groupes et de l’encadrement.', 'حصيلة الانخراطات والفروع والأفواج والتأطير.'],
      ['Perspectives, difficultés rencontrées et programme proposé à l’approbation.', 'الآفاق والصعوبات المسجلة والبرنامج المقترح للمصادقة.'],
    ]) +
    modelCard(['Modèle de rapport financier (document de travail)', 'نموذج التقرير المالي (وثيقة عمل)'], [
      ['Synthèse des produits, charges, résultat et trésorerie de l’exercice (voir États financiers).', 'ملخص الإيرادات والأعباء والنتيجة والخزينة للسنة المالية (انظر القوائم المالية).'],
      ['Suivi des subventions, dons, cotisations et fonds affectés avec pièces justificatives.', 'متابعة الإعانات والهبات والاشتراكات والأموال المخصصة مع الوثائق الثبوتية.'],
      ['Certification et signatures requises selon le profil (commissaire aux comptes, président, trésorier).', 'التصديق والتوقيعات المطلوبة حسب الملف (محافظ الحسابات، الرئيس، أمين المال).'],
    ]) +
    modelCard(['Modèle de correspondance officielle et bordereau de dépôt', 'نموذج مراسلة رسمية وجدول إيداع'], [
      ['Destinataire administratif compétent, objet précis et numéro d’enregistrement interne.', 'الجهة الإدارية المختصة والموضوع الدقيق ورقم القيد الداخلي.'],
      ['Bordereau des pièces jointes (PV, rapports, listes, copies numérisées du registre d’archives).', 'جدول الوثائق المرفقة (المحاضر، التقارير، القوائم، النسخ الرقمية من سجل الأرشيف).'],
      ['Enregistrement ultérieur de la preuve de dépôt (récépissé / accusé) dans le registre et l’obligation.', 'تسجيل إثبات الإيداع لاحقاً (وصل/إشعار بالاستلام) في السجل وفي الالتزام.'],
    ]);
  const body = notice(lang, error) + disclaimer + identityBlock + models +
    `<section class="panel">${heading(lang, ['Dossier de transmission — formalités en attente', 'ملف الإيداع — الإجراءات المعلقة'])}${formalities}</section>` +
    `<section class="panel">${heading(lang, ['Responsables en exercice et dossiers de passation', 'المسؤولون الممارسون وملفات تسليم المهام'])}${officers}</section>` +
    `<section class="panel">${heading(lang, ['Pièces référencées au registre d’archives', 'الوثائق المسجلة في سجل الأرشيف'])}${archives}` +
    `<p><a href="/archives?lang=${lang}">${t(lang, ['Ouvrir le registre d’archives', 'فتح سجل الأرشيف'])}</a> · ` +
    `<a href="/governance?lang=${lang}">${t(lang, ['Retour à la gouvernance', 'العودة إلى الحوكمة'])}</a></p></section>`;
  return page(lang, ['Modèles statutaires et formalités', 'النماذج الأساسية والإجراءات'], body, recette, '/governance');
}

export function handoverDossierPage(lang: Language, recette: boolean, data: HandoverData) {
  const o = data.office;
  const h = data.handover;
  const status = h
    ? (h.received_at ? badge(t(lang, ['Réceptionnée', 'مستلمة']), 'ok') : badge(t(lang, ['Préparée, en attente de réception', 'مهيأة في انتظار الاستلام']), 'warn'))
    : badge(t(lang, ['Non encore préparée', 'غير مهيأة بعد']), 'neutral');
  const handoverBlock = h
    ? `<p>${t(lang, ['Éléments transmis', 'العناصر المسلمة'])} : <bdi>${esc(h.items)}</bdi><br>` +
      `${t(lang, ['Référence', 'المرجع'])} : <bdi>${esc(h.reference)}</bdi> · ` +
      `${t(lang, ['Préparée le', 'أعدت بتاريخ'])} : <bdi dir="ltr">${esc(h.prepared_at.slice(0, 10))}</bdi>` +
      (h.received_at ? ` · ${t(lang, ['Reçue le', 'استلمت بتاريخ'])} : <bdi dir="ltr">${esc(h.received_at.slice(0, 10))}</bdi>` : '') + '</p>'
    : `<p>${t(lang, ['Aucun bordereau de passation enregistré pour ce mandat.', 'لا يوجد جدول تسليم مهام مسجل لهذه العهدة.'])}</p>`;
  const obligations = data.obligations.length
    ? `<ul>${data.obligations.map((item) => `<li><bdi>${esc(lang === 'ar' ? item.title.ar : item.title.fr)}</bdi> · ` +
      `<bdi dir="ltr">${esc(item.due_at.slice(0, 10))}</bdi></li>`).join('')}</ul>`
    : `<p>${t(lang, ['Aucune obligation en attente pour cette fonction.', 'لا توجد التزامات معلقة لهذه الوظيفة.'])}</p>`;
  const dependencies = data.dependencies.length
    ? `<ul>${data.dependencies.map((d) => `<li><bdi>${esc(d.subject_type)}</bdi> · <bdi dir="ltr">${esc(d.subject_id)}</bdi> · <bdi>${esc(d.finding ?? t(lang, ['À examiner', 'للفحص']))}</bdi></li>`).join('')}</ul>`
    : `<p>${t(lang, ['Aucune dépendance active enregistrée.', 'لا توجد تبعيات نشطة مسجلة.'])}</p>`;
  const archives = data.archives.length
    ? `<ul>${data.archives.slice(0, 20).map((a) => `<li><bdi>${esc(a.title)}</bdi> · <bdi>${esc(a.location)}</bdi> · <bdi>${esc(a.reference)}</bdi></li>`).join('')}</ul>`
    : `<p>${t(lang, ['Aucun document inscrit au registre.', 'لا توجد وثيقة مسجلة في السجل.'])}</p>`;
  const body = `<section class="panel">${heading(lang, ['Dossier de passation', 'ملف تسليم المهام'])}` +
    `<p><strong><bdi>${esc(data.identity.legal_name)}</bdi></strong> · ${status}<br>` +
    `${t(lang, ['Organe', 'الهيئة'])} : <bdi>${esc(o.organ_label)}</bdi> · ` +
    `${t(lang, ['Fonction', 'الوظيفة'])} : <bdi>${esc(o.function_code)}</bdi> · ` +
    `${t(lang, ['Titulaire', 'شاغل المنصب'])} : <bdi>${esc(o.person_name)}</bdi><br>` +
    `${t(lang, ['Mandat', 'العهدة'])} : <bdi dir="ltr">${esc(o.starts_at.slice(0, 10))} – ${esc(o.ends_at.slice(0, 10))}</bdi></p>` +
    handoverBlock + `</section>` +
    `<section class="panel">${heading(lang, ['Obligations statutaires en cours', 'الالتزامات الأساسية الجارية'])}${obligations}</section>` +
    `<section class="panel">${heading(lang, ['Dépendances et actes rattachés', 'التبعيات والأعمال المرتبطة'])}${dependencies}</section>` +
    `<section class="panel">${heading(lang, ['Registre d’archives de référence', 'سجل الأرشيف المرجعي'])}${archives}` +
    `<p><a href="/governance?lang=${lang}">${t(lang, ['Retour à la gouvernance', 'العودة إلى الحوكمة'])}</a></p></section>`;
  return page(lang, ['Dossier de passation', 'ملف تسليم المهام'], body, recette, '/governance');
}
