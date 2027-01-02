import { esc, t } from '../../../packages/ui/src/html.ts';
import type { Language, Text } from '../../../packages/ui/src/html.ts';
import { frame, htmlDocument, wordmark } from '../../../packages/ui/src/shell.ts';
import { currentFrame } from './shell/context.ts';
import type { UpdateAvailability } from './update-availability.ts';
import type { UpdateProgress } from './update-plan.ts';

export { esc, t };
export type { Language, Text };
export const language = (query: unknown): Language =>
  typeof query === 'object' && query !== null && 'lang' in query && query.lang === 'ar' ? 'ar' : 'fr';

const labels: Record<string, Text> = {
  'association-commune': ['Association communale', 'جمعية بلدية'],
  'association-wilaya': ['Association de wilaya', 'جمعية ولائية'],
  'association-inter-wilayas': ['Association inter-wilayas', 'جمعية ما بين الولايات'],
  'association-nationale': ['Association nationale', 'جمعية وطنية'],
  'csa-unisport': ['CSA unisport', 'ناد رياضي هاوٍ أحادي الرياضة'],
  'csa-omnisports': ['CSA omnisports', 'ناد رياضي هاوٍ متعدد الرياضات'],
  commune: ['Commune', 'بلدية'],
  wilaya: ['Wilaya', 'ولاية'],
  'inter-wilayas': ['Inter-wilayas', 'ما بين الولايات'],
  national: ['Nationale', 'وطني'],
  culture: ['Culture', 'ثقافي'],
  social: ['Social', 'اجتماعي'],
  sport: ['Sport', 'رياضي'],
  other: ['Autre', 'أخرى'],
  'technical-audit': ['Journal technique', 'السجل التقني'],
  periods: ['Saisons et exercices', 'المواسم والسنوات المالية'],
  season: ['Saison', 'الموسم'],
  'fiscal-year': ['Exercice', 'السنة المالية'],
  'installation.completed': ['Installation terminée', 'اكتمل التثبيت'],
  'operator.proposed': ['Acte opérateur proposé', 'عمل مشغل مقترح'],
  'operator.countersigned': ['Acte opérateur validé', 'عمل مشغل مصادق عليه'],
  'operator.refused': ['Acte opérateur refusé', 'عمل مشغل مرفوض'],
  'installation.preparatory': ['Structure en constitution', 'منظمة قيد التأسيس'],
  'constitution.recorded': ['Preuves de constitution enregistrées', 'سجلت إثباتات التأسيس'],
  'session.created': ['Connexion réussie', 'تسجيل دخول ناجح'],
  'session.revoked': ['Session fermée', 'تم إنهاء الجلسة'],
  'licence.renewed': ['Licence renouvelée', 'تم تجديد الرخصة'],
  'export.created': ['Export créé', 'تم إنشاء التصدير'],
  'session.denied': ['Connexion refusée', 'رُفض تسجيل الدخول'],
};
export function displayLabel(lang: Language, value: string) {
  const label = labels[value];
  return esc(label ? t(lang, label) : value);
}

const errors: Record<string, Text> = {
  INVALID_AMOUNT: ['Montant invalide.', 'مبلغ غير صالح.'],
  ENTRY_UNBALANCED: ['L’écriture n’est pas équilibrée.', 'القيد غير متوازن.'],
  PERIOD_CLOSED: ['Aucun exercice ouvert ne couvre cette date.', 'لا توجد سنة مالية مفتوحة لهذا التاريخ.'],
  ACCOUNT_KIND_MISMATCH: ['Ce compte ne convient pas à cet usage.', 'هذا الحساب لا يلائم هذا الاستعمال.'],
  OVERPAYMENT: ['Le montant dépasse le solde dû.', 'المبلغ يتجاوز الرصيد المستحق.'],
  DUPLICATE_PAYMENT: ['Cette référence de règlement est déjà enregistrée.', 'مرجع التسديد مسجل من قبل.'],
  PAYMENTS_PENDING: ['Des règlements restent à contrôler.', 'توجد تسديدات في انتظار المراقبة.'],
  FUND_EXCEEDED: ['Le fonds affecté n’a pas reçu assez.', 'الأموال المخصصة المستلمة غير كافية.'],
  FUND_DEFICIT: ['Ce fonds affecté est en déficit : régularisez-le avant tout nouvel engagement.',
    'هذا الصندوق المخصص في عجز: يجب تسويته قبل أي التزام جديد.'],
  EXPENSE_NATURE_REQUIRED: ['Indiquez la nature de la dépense et, hors biens et services, le contrôle effectué.', 'حددوا طبيعة النفقة، وخارج السلع والخدمات المراقبة المنجزة.'],
  SUBSIDY_USE_FORBIDDEN: ['Une subvention publique ne peut pas financer cette dépense.', 'لا يمكن تمويل هذه النفقة بإعانة عمومية.'],
  SUBSIDY_AGREEMENT_REQUIRED: ['L’accord de l’administration compétente est nécessaire.', 'موافقة الإدارة المختصة ضرورية.'],
  FILING_NOT_READY: ['L’étape précédente n’est pas encore établie.', 'المرحلة السابقة لم تكتمل بعد.'],
  BUDGET_EXCEEDED: ['La dépense dépasse le budget approuvé.', 'تتجاوز النفقة الميزانية المصادق عليها.'],
  REFUND_EXCEEDED: ['Le remboursement dépasse le trop-perçu.', 'يتجاوز الاسترداد المبلغ الزائد المقبوض.'],
  MANUAL_ENTRY_REFUSED: ['Cette écriture doit passer par sa propre fiche (créance, règlement, dépense ou fonds).',
    'يجب أن يمر هذا القيد عبر ملفه الخاص (دين أو تسديد أو نفقة أو صندوق).'],
  ENTRIES_PENDING: ['Des écritures manuelles attendent une validation.', 'توجد قيود يدوية في انتظار المصادقة.'],
  OFFER_FREE: ['Cette inscription est gratuite : aucune créance à créer.', 'هذا التسجيل مجاني: لا يوجد دين يثبت.'],
  PAYMENT_REQUIRED: ['Le montant dû doit d’abord être constaté dans les finances.', 'يجب أولا إثبات المبلغ المستحق في المالية.'],
  PAYMENT_NOT_VERIFIED: ['Le règlement n’est pas encore rapproché en totalité.', 'لم تتم مطابقة التسديد كاملا بعد.'],
  NIN_FORMAT: ['Le numéro national comporte exactement 18 chiffres.', 'يتكون رقم التعريف الوطني من 18 رقماً بالضبط.'],
  NIN_KEY_REQUIRED: ['La protection des numéros nationaux n’est pas configurée : aucun numéro n’est accepté.',
    'حماية الأرقام الوطنية غير مهيأة: لا يقبل أي رقم.'],
  NIN_COLLECTION_NOT_AUTHORIZED: ['Aucune finalité n’autorise la collecte du numéro national : laissez le champ vide.',
    'لا توجد غاية تأذن بجمع الرقم الوطني: اترك الخانة فارغة.'],
  NIN_CONSENT_REQUIRED: ['Cochez l’accord, ou laissez le numéro vide.', 'ضع علامة الموافقة أو اترك الرقم فارغاً.'],
  NIN_CONSENT_REPRESENTATIVE: ['Pour une personne mineure, l’accord est donné par son représentant.',
    'بالنسبة للقاصر، يعطي ممثله الموافقة.'],
  NIN_POLICY_CHANGED: ['Le texte sur le numéro national a changé : relisez-le avant de donner votre accord.',
    'تغير النص المتعلق بالرقم الوطني: أعد قراءته قبل الموافقة.'],
  NIN_COLLISION_UNRESOLVED: ['Un numéro est en litige pour cette personne : la confirmation attend sa résolution.',
    'يوجد نزاع على رقم هذا الشخص: ينتظر التأكيد تسويته.'],
  REPRESENTATION_LAPSED: ['Ce code ne prouve plus la représentation de cette personne.',
    'هذا الرمز لم يعد يثبت تمثيل هذا الشخص.'],
  NIN_STATE_CONFLICT: ['L’état actuel du numéro ne permet pas cette opération.', 'الحالة الحالية للرقم لا تسمح بهذه العملية.'],
  NIN_MISMATCH: ['Le numéro ne correspond pas à celui de la fiche.', 'الرقم لا يطابق المسجل في البطاقة.'],
  NIN_LEGAL_BASIS: ['La collecte repose sur une obligation : le retrait passe par une demande auprès du responsable.',
    'الجمع مبني على التزام: يتم السحب بطلب لدى المسؤول.'],
  NIN_MATCH: ['Une fiche porte déjà ce numéro : rattachez le dossier à cette fiche.',
    'توجد بطاقة بهذا الرقم: اربط الملف بها.'],
  NIN_REPRESENTATIVE_SAME: ['Le représentant et la personne inscrite ne peuvent pas avoir le même numéro.',
    'لا يمكن أن يكون للممثل والشخص المسجل الرقم نفسه.'],
  VERDICT_CONTRADICTION: ['Cette conclusion contredit des conclusions ou des numéros déjà vérifiés.',
    'هذه الخلاصة تتعارض مع خلاصات أو أرقام سبق التحقق منها.'],
  RETENTION_NOT_DUE: ['Aucune pièce de ce dossier n’a dépassé sa durée de conservation.', 'لم تتجاوز أي وثيقة مدة حفظها.'],
  APPLICATION_LIMIT: ['Le nombre maximal de dossiers est atteint.', 'بلغ عدد الملفات حده الأقصى.'],
  DECIDER_CONFLICT: ['Vous ne pouvez pas décider d’un dossier qui vous concerne.', 'لا يمكنك البت في ملف يعنيك.'],
  OFFER_CLOSED: ['Cette campagne n’est pas ouverte.', 'هذه الحملة غير مفتوحة.'],
  OFFER_FULL: ['Toutes les places sont attribuées.', 'كل الأماكن مشغولة.'],
  OFFER_AGE_MISMATCH: ['L’âge ne correspond pas à cette campagne.', 'السن لا يوافق هذه الحملة.'],
  GROUP_FULL: ['Le groupe est complet.', 'الفوج مكتمل.'],
  GROUP_AGE_MISMATCH: ['L’âge ne correspond pas à ce groupe.', 'السن لا يوافق هذا الفوج.'],
  BIRTH_DATE_REQUIRED: ['La date de naissance doit d’abord être enregistrée.', 'يجب أولا تسجيل تاريخ الميلاد.'],
  BIRTH_DATE_MISMATCH: ['La date de naissance diffère de celle de la fiche.', 'تاريخ الميلاد يختلف عن المسجل في البطاقة.'],
  GROUP_CATEGORY_REQUIRED: ['La catégorie exigée par ce groupe n’est pas vérifiée pour cette personne.', 'الصنف المشترط في هذا الفوج غير مثبت لهذا الشخص.'],
  GROUP_LEVEL_REQUIRED: ['Le niveau exigé par ce groupe n’est pas vérifié pour cette personne.', 'المستوى المشترط في هذا الفوج غير مثبت لهذا الشخص.'],
  GROUP_CONDITION_REQUIRED: ['Une condition exigée par ce groupe n’est pas vérifiée pour cette personne.', 'أحد شروط هذا الفوج غير مثبت لهذا الشخص.'],
  DOCUMENT_INFECTED: ['L’analyse antivirale a refusé ce fichier.', 'رفض فحص الفيروسات هذا الملف.'],
  DOCUMENT_SCAN_UNAVAILABLE: ['L’analyse antivirale est indisponible : aucun fichier n’est accepté pour le moment.', 'فحص الفيروسات غير متاح: لا يقبل أي ملف حالياً.'],
  GROUP_GRADE_REQUIRED: ['Le grade exigé par ce groupe n’est pas enregistré.', 'الدرجة المشترطة في هذا الفوج غير مسجلة.'],
  APPLICANT_DESIGNATED: ['Ce dossier désigne déjà une personne : acceptez-le pour cette fiche.',
    'يعين هذا الملف شخصاً بالفعل: اقبله على بطاقته.'],
  ENROLMENT_REQUIRED: ['Ce groupe exige une inscription confirmée.', 'يشترط هذا الفوج تسجيلاً مؤكداً.'],
  REPRESENTATION_UNVERIFIED: ['La représentation et l’autorisation du mineur ne sont pas vérifiées.',
    'لم يتم التحقق من تمثيل القاصر والترخيص الأبوي.'],
  MINOR_ACCOUNT_FORBIDDEN: ['Une personne mineure n’est pas invitée directement : utilisez le compte de son représentant légal habilité.',
    'لا يُدعى القاصر مباشرة لإنشاء حساب: استخدم حساب ممثله الشرعي المؤهل.'],
  DECISION_SUSPENDED: ['Décision suspendue : une même personne a pu compter deux fois. Réexaminez-la ou prenez-la de nouveau.',
    'القرار معلق: ربما احتُسب الشخص نفسه مرتين. أعيدوا فحصه أو اتخذوه من جديد.'],
  DUPLICATE_SUSPECTED: ['Une fiche semblable existe : rattachez le dossier ou indiquez la vérification faite.',
    'توجد بطاقة مشابهة: اربط الملف بها أو اذكر التحقق المنجز.'],
  DOCUMENT_ACTIVE_CONTENT: ['Ce PDF contient un contenu actif et ne peut pas être accepté.',
    'يحتوي ملف PDF على محتوى نشط ولا يمكن قبوله.'],
  BENEFICIARY_SHARE_REQUIRED: ['Ce critère demande une part d’au moins 20 %.', 'يتطلب هذا المعيار حصة لا تقل عن 20 %.'],
  BENEFICIARY_CRITERION_ORDER: ['Le représentant légal n’est retenu que si personne n’est désigné par les deux premiers critères. Terminez d’abord la désignation incompatible.',
    'لا يعتمد الممثل القانوني إلا إذا لم يحدد أي شخص بالمعيارين الأولين. أنهوا أولا التعيين المتعارض.'],
  BENEFICIARY_REQUIRED: ['Désignez d’abord un bénéficiaire effectif.', 'حددوا أولا مستفيدا حقيقيا.'],
  DOCUMENT_QUOTA: ['L’espace de stockage des pièces est plein.', 'امتلأت مساحة تخزين الوثائق.'],
  GROUPS_ACTIVE: ['Archivez d’abord les groupes de la section.', 'يجب أولاً أرشفة أفواج الفرع.'],
  ALREADY_ASSIGNED: ['La personne est déjà dans ce groupe.', 'الشخص منتمٍ إلى هذا الفوج.'],
  ALREADY_REGISTERED: ['Un dossier existe déjà pour cette personne.', 'يوجد ملف لهذا الشخص.'],
  ALREADY_EXISTS: ['Cet élément existe déjà.', 'هذا العنصر موجود.'],
  NOT_IN_GROUP: ['La personne ne faisait pas partie du groupe à cette séance.', 'لم يكن الشخص ضمن الفوج في هذه الحصة.'],
  MEMBERSHIP_HISTORY_REQUIRED: ['Ce renouvellement exige une adhésion antérieure.', 'يتطلب هذا التجديد انخراطاً سابقاً.'],
  MEMBERSHIP_RENEWAL_CHANGED: ['L’adhésion a changé depuis l’acceptation. Réexaminez le dossier.', 'تغير الانخراط بعد قبول الطلب. أعيدوا دراسة الملف.'],
  CAMPAIGN_AUDIENCE_MISMATCH: ['Cette personne ne remplit pas les conditions de la campagne.', 'هذا الشخص لا يستوفي شروط الحملة.'],
  CARD_ACCESS_POLICY_REQUIRED: ['Renseignez la durée autorisée de conservation des décisions d’accès.', 'حدد مدة الاحتفاظ المسموح بها بقرارات الدخول.'],
  CARD_NOT_ACTIVE: ['Cette carte ne permet pas cette opération.', 'هذه البطاقة لا تسمح بهذا الإجراء.'],
  CARD_KEY_REQUIRED: ['La clé d’identité de l’instance est requise.', 'مفتاح الهوية للتثبيت مطلوب.'],
  CARD_PHOTO_POLICY_REQUIRED: ['Le dépôt de photos requiert une politique de traitement qualifiée.', 'يتطلب إيداع الصور سياسة معالجة معتمدة.'],
  SCAN_ACCOUNT_LIMIT: ['Ce compte de scan n’est pas disponible dans l’édition actuelle.', 'حساب المسح هذا غير متاح في النسخة الحالية.'],
  PRO_FEATURE_REQUIRED: ['Cette action nécessite une licence NASSIJ Pro active.', 'يتطلب هذا الإجراء رخصة نسيج المحترف سارية.'],
  PROFILE_ACTIVITY_FORBIDDEN: ['Cette fonction est réservée aux clubs sportifs.', 'هذه الوظيفة خاصة بالنوادي الرياضية.'],
  MEMBERSHIP_REQUIRED: ['Une adhésion active est nécessaire.', 'يشترط انخراط ساري.'],
  DOCUMENT_MISSING: ['Une pièce obligatoire est absente.', 'توجد وثيقة إلزامية ناقصة.'],
  DOCUMENT_TYPE_REFUSED: ['Seuls les fichiers PDF, PNG et JPEG sont acceptés.', 'تقبل ملفات PDF و PNG و JPEG فقط.'],
  DOCUMENT_TOO_LARGE: ['Le fichier dépasse 2 Mo.', 'حجم الملف يتجاوز 2 ميغابايت.'],
  DOCUMENT_LIMIT: ['Le nombre maximal de pièces est atteint.', 'بلغ عدد الوثائق حده الأقصى.'],
  REPRESENTATIVE_REQUIRED: ['Pour une personne mineure, indiquez le représentant légal.', 'بالنسبة للقاصر، يجب ذكر الممثل الشرعي.'],
  GOVERNANCE_COMPOSITION_REVIEW_REQUIRED: ['La composition enregistrée ne correspond plus au cadre statutaire applicable. Vérifiez les catégories et droits de vote de l’organe avant toute convocation.', 'التشكيلة المسجلة لم تعد مطابقة للإطار الأساسي الساري. تحققوا من الفئات وحقوق التصويت في الهيئة قبل أي استدعاء.'],
  GOVERNANCE_FRAMEWORK_REQUIRED: ['Le référentiel statutaire doit d’abord être enregistré.', 'يجب تسجيل المرجع القانوني الأساسي أولاً.'],
  GOVERNANCE_FRAMEWORK_INVALID: ['Le référentiel statutaire est incomplet ou incohérent.', 'المرجع القانوني الأساسي ناقص أو غير متناسق.'],
  GOVERNANCE_PROFILE_MISMATCH: ['Ce référentiel ne correspond pas au profil de l’organisation.', 'هذا المرجع لا يطابق ملف التنظيم.'],
  GOVERNANCE_SOURCE_UNQUALIFIED: ['Une règle non qualifiée ne peut pas être activée en usage réel.', 'لا يمكن تفعيل قاعدة غير مؤهلة في الاستعمال الفعلي.'],
  DOSSIER_UNAVAILABLE: ['Aucun dossier de preuve n’existe pour cette version.', 'لا يوجد ملف إثبات لهذه النسخة.'],
  GOVERNANCE_QUALIFICATION_REQUIRED: ['La publication réglementaire ne qualifie pas encore la gouvernance de ce profil.', 'النشر التنظيمي لا يؤهل بعد حوكمة هذا الملف.'],
  GOVERNANCE_CONSTRAINT_VIOLATION: ['Le référentiel contredit une contrainte réglementaire qualifiée.', 'المرجع يخالف قيداً تنظيمياً مؤهلاً.'],
  APPROVAL_LAPSED: ['La personne qui a approuvé n’est plus habilitée : une nouvelle proposition est nécessaire.',
    'لم يعد من صادق مخولا: يلزم تقديم اقتراح جديد.'],
  RULE_NOT_DUE: ['La date d’effet n’est pas encore arrivée.', 'لم يحن تاريخ السريان بعد.'],
  GOVERNANCE_SCHEDULE_FORBIDDEN: ['Une règle ne s’enregistre pas à l’avance : passez par une proposition datée.',
    'لا تسجل قاعدة مسبقا: استعمل اقتراحا بتاريخ سريان.'],
  CONFIGURATION_OUT_OF_BOUNDS: ['La valeur sort des bornes autorisées.', 'القيمة خارج الحدود المسموح بها.'],
  CONFIGURATION_LOCKED: ['Ce paramètre n’est pas modifiable ici.', 'هذه المعلمة غير قابلة للتعديل هنا.'],
  GOVERNANCE_REVIEW_REQUIRED: ['Les règles ont changé : un réexamen est requis avant de continuer.', 'تغيرت القواعد: يلزم إعادة الفحص قبل المتابعة.'],
  ATTRIBUTION_MODE_FORBIDDEN: ['Les règles n’autorisent pas ce mode d’attribution pour cette fonction.', 'القواعد لا تسمح بطريقة الإسناد هذه لهذه الوظيفة.'],
  DECISION_REQUIRED: ['Une décision de l’autorité compétente est obligatoire.', 'يلزم قرار من الجهة المختصة.'],
  DECISION_NOT_FINAL: ['La décision n’est pas exploitable : procès-verbal approuvé requis, sans invalidation.', 'القرار غير قابل للتنفيذ: يلزم محضر مصادق عليه دون إبطال.'],
  DECISION_DATE_MISMATCH: ['La date de prise de fonction ne correspond pas à la décision.', 'تاريخ تولي الوظيفة لا يتوافق مع القرار.'],
  DECISION_ALREADY_USED: ['Cette décision a déjà produit un mandat.', 'سبق أن أنشأ هذا القرار عهدة.'],
  DEPENDENCY_REVIEW_REQUIRED: ['Cet acte repose sur un mandat jamais vérifié : il doit d’abord être examiné.', 'يستند هذا العمل إلى عهدة لم يتم التحقق منها: يجب فحصه أولاً.'],
  DECISION_SUPERSEDED: ['Une décision plus récente remplace celle-ci.', 'قرار أحدث يحل محل هذا القرار.'],
  NOT_ELIGIBLE: ['La personne ne remplit pas les conditions de la fonction, ou leur preuve manque.', 'الشخص لا يستوفي شروط الوظيفة أو ينقص إثباتها.'],
  TERM_LIMIT: ['Le nombre de mandats consécutifs est atteint.', 'بلغ عدد العهدات المتتالية حده.'],
  VACANCY_FILLED: ['Cette vacance a déjà été pourvue.', 'سبق شغل هذا المنصب الشاغر.'],
  HISTORICAL_OFFICE_REQUIRED: ['Un mandat antérieur doit avoir commencé avant l’organe dans l’application et être encore en cours.', 'يجب أن تكون العهدة السابقة قد بدأت قبل تسجيل الجهاز وأن تكون جارية.'],
  ORGAN_INSTANCE_REQUIRED: ['Précisez l’organe concerné : plusieurs existent pour ce type.', 'حدد الجهاز المعني: يوجد أكثر من جهاز من هذا النوع.'],
  NOTICE_ALREADY_RECORDED: ['Cette preuve est déjà enregistrée ; une erreur se corrige avec son motif.', 'هذا الإثبات مسجل مسبقاً؛ يصحح الخطأ مع ذكر السبب.'],
  DECISION_EVIDENCE_INCONSISTENT: ['Le dossier de preuve de la décision ne concorde plus avec les données.', 'ملف إثبات القرار لم يعد مطابقاً للبيانات.'],
  DECISION_EVIDENCE_MISSING: ['Décision sans dossier de preuve : un réexamen documenté est requis.', 'قرار بلا ملف إثبات: يلزم إعادة فحص موثقة.'],
  NOTICE_DATE_INVALID: ['Les dates de transmission doivent suivre la convocation et précéder leur enregistrement.', 'يجب أن تلي تواريخ الإرسال الاستدعاء وتسبق تسجيلها.'],
  CORRECTION_REASON_REQUIRED: ['Un rectificatif doit être motivé.', 'يجب تعليل التصحيح.'],
  GOVERNANCE_RULE_UNKNOWN: ['Le référentiel ne prévoit pas cet élément.', 'المرجع لا ينص على هذا العنصر.'],
  ORGAN_NOT_COMPETENT: ['Cet organe n’est pas compétent pour élire à cette fonction.', 'هذا الجهاز غير مختص بانتخاب هذه الوظيفة.'],
  ORGAN_EXISTS: ['Cet organe existe déjà.', 'هذا الجهاز موجود من قبل.'],
  MEMBER_EXISTS: ['Cette personne est déjà membre de l’organe.', 'هذا الشخص عضو في الجهاز من قبل.'],
  MEMBER_REQUIRED: ['L’appartenance à l’organe est requise.', 'العضوية في الجهاز مطلوبة.'],
  SEATS_FILLED: ['Aucun siège disponible sur cette période.', 'لا يوجد مقعد شاغر في هذه الفترة.'],
  TERM_EXCEEDED: ['La durée dépasse celle prévue par le référentiel.', 'المدة تتجاوز ما ينص عليه المرجع.'],
  VACANCY_REQUIRED: ['La vacance doit être constatée avant l’intérim ou le remplacement.', 'يجب إثبات الشغور قبل الإنابة أو الاستخلاف.'],
  ELECTION_MISMATCH: ['La résolution ne désigne pas cette personne pour cette fonction.', 'القرار لا يعيّن هذا الشخص لهذه الوظيفة.'],
  PERMISSION_NOT_ALLOWED: ['Le référentiel ne permet pas cette habilitation.', 'المرجع لا يسمح بهذه الصلاحية.'],
  OFFICE_ACTIVE: ['Mettez d’abord fin à la fonction exercée.', 'أنهِ أولاً الوظيفة التي يمارسها.'],
  OFFICE_ENDED: ['Cette fonction a déjà pris fin.', 'انتهت هذه الوظيفة من قبل.'],
  NOTICE_PERIOD: ['Le délai de convocation n’est pas respecté.', 'لم يُحترم أجل الاستدعاء.'],
  SECOND_CALL_EXPIRED: ['Le délai de seconde convocation est dépassé.', 'انقضى أجل الاستدعاء الثاني.'],
  NOTICE_PROOF_MISSING: ['La preuve de transmission manque pour au moins un votant.', 'إثبات الإرسال ناقص لأحد المصوتين على الأقل.'],
  NOT_ENTITLED: ['Cette personne n’est pas sur la liste ou a déjà été traitée.', 'هذا الشخص غير مدرج في القائمة أو تمت معالجته.'],
  PROXY_INVALID: ['Cette procuration n’est pas conforme.', 'هذه الوكالة غير مطابقة.'],
  QUORUM_NOT_MET: ['Le quorum n’est pas atteint : aucune décision ne peut être enregistrée.', 'النصاب غير مكتمل: لا يمكن تسجيل أي قرار.'],
  ATTENDANCE_FROZEN: ['La feuille de présence est figée après le premier vote.', 'تُجمَّد ورقة الحضور بعد أول تصويت.'],
  SECRET_BALLOT_REQUIRED: ['Le scrutin secret est obligatoire pour ce point.', 'التصويت السري إلزامي لهذه النقطة.'],
  VOTE_COUNT_INVALID: ['Le décompte dépasse le nombre de votants représentés.', 'الفرز يتجاوز عدد المصوتين الممثلين.'],
  CASTING_VOTE_INVALID: ['La voix prépondérante n’est pas applicable.', 'الصوت المرجح غير قابل للتطبيق.'],
  TAKEOVER_INCOMPLETE: ['La reprise de l’existant doit d’abord être vérifiée et close pour ce domaine.',
    'يجب أولا التحقق من استلام هذا المجال وإقفاله.'],
  TAKEOVER_VERIFICATION_REQUIRED: ['Le mandat repris doit d’abord être vérifié par une autre personne avant toute habilitation.',
    'يجب أولا أن يتحقق شخص آخر من العهدة المستلمة قبل منح أي صلاحية.'],
  TAKEOVER_MISMATCH: ['Le titulaire, la fonction ou les dates ne correspondent pas au mandat vérifié.',
    'صاحب المهمة أو الوظيفة أو التواريخ لا تطابق العهدة المتحقق منها.'],
  TAKEOVER_SELF_VERIFICATION: ['Une autre personne doit vérifier ce qui a été déclaré.', 'يجب أن يتحقق شخص آخر مما تم التصريح به.'],
  SELF_APPROVAL: ['Une autre personne habilitée doit approuver le procès-verbal.', 'يجب أن يصادق على المحضر شخص مؤهل آخر.'],
  IMPORT_FILE_REFUSED: ['Ce fichier ne peut pas être lu : enregistrez-le en CSV ou en .xlsx.', 'تعذرت قراءة الملف: احفظوه بصيغة CSV أو xlsx.'],
  IMPORT_TOO_LARGE: ['Le fichier est trop grand : découpez-le.', 'الملف كبير جدا: قسموه.'],
  IMPORT_CHANGED: ['Ce fichier n’est pas celui qui a été vérifié : vérifiez-le à nouveau.', 'هذا ليس الملف الذي تم فحصه: افحصوه من جديد.'],
  IMPORT_REFUSED: ['Le fichier a des lignes à corriger : rien n’a été enregistré.', 'في الملف أسطر للتصحيح: لم يسجل أي شيء.'],
  TAKEOVER_NOT_APPLICABLE: ['La reprise ne concerne qu’une organisation existante et des faits antérieurs à sa mise en exploitation.',
    'يخص الاسترجاع تنظيما موجودا ووقائع سابقة لبدء الاستغلال.'],
  TAKEOVER_CLOSED: ['La reprise des adhésions est close : une nouvelle adhésion suit l’admission ordinaire, avec son règlement.',
    'أغلق استرجاع الانخراطات: كل انخراط جديد يتبع القبول العادي مع دفع الاشتراك.'],
  IMPORT_EMPTY: ['Le fichier ne contient aucune ligne.', 'الملف لا يحتوي على أي سطر.'],
  DOCUMENT_PLACEHOLDER: ['Ce texte contient un champ inconnu.', 'يحتوي هذا النص على حقل غير معروف.'],
  DOCUMENT_FIELD_REQUIRED: ['Ce modèle demande une personne ou un objet.', 'يتطلب هذا النموذج شخصا أو موضوعا.'],
  NOT_FOUND: ['Élément introuvable.', 'العنصر غير موجود.'],
  INVALID_DATE_RANGE: ['Vérifiez les dates.', 'تحقق من التواريخ.'],
  SETUP_ACCESS_DENIED: ['Vérifiez le secret d’installation.', 'تحقق من سر التثبيت.'],
  INVALID_INSTALLATION: ['Vérifiez les champs et les dates du formulaire.', 'تحقق من الحقول والتواريخ.'],
  ALREADY_INSTALLED: ['L’instance est déjà installée.', 'تم تثبيت النسخة من قبل.'],
  LICENCE_INVALID: ['La licence est invalide, expirée ou destinée à une autre installation.', 'الرخصة غير صالحة أو منتهية أو تخص نسخة أخرى.'],
  PROFILE_UNQUALIFIED: ['Ce profil ne dispose pas d’une qualification utilisable.', 'هذا الملف غير مؤهل للاستخدام.'],
  PROFILE_INCONSISTENT: ['Vérifiez la portée, l’objet, les références et les disciplines.', 'تحقق من النطاق والغرض والمراجع والتخصصات.'],
  PROFILE_FEATURE_FORBIDDEN: ['Le profil interdit une fonction demandée.', 'الملف يمنع إحدى الوظائف المطلوبة.'],
  PROFILE_FEATURE_REQUIRED: ['Une fonction obligatoire du profil doit être renseignée.', 'يجب استكمال وظيفة إلزامية للملف.'],
  LICENCE_EDITION_INCOMPATIBLE: ['La licence ne correspond pas au profil juridique choisi. Les CSA nécessitent Pro.',
    'الرخصة لا تتوافق مع الصفة القانونية المختارة. تحتاج النوادي الرياضية الهاوية إلى النسخة المحترفة.'],
  LICENCE_KEY_DENIED: ['Vérifiez la clé dans Mes licences.', 'تحققوا من المفتاح في رخصي.'],
  LICENCE_SERVER_UNAVAILABLE: ['Le service de licences est indisponible. Réessayez dans quelques minutes.',
    'خدمة الرخص غير متاحة. أعيدوا المحاولة بعد بضع دقائق.'],
  PUBLIC_DOMAIN_REQUIRED: ['L’activation requiert un domaine public configuré pour cette installation.',
    'يتطلب التفعيل نطاقا عموميا مهيأ لهذا التثبيت.'],
  DOMAIN_NOT_PROVED: ['Vérifiez que le domaine de cette installation répond en HTTPS, puis réessayez.',
    'تحققوا من أن نطاق هذا التثبيت يستجيب عبر HTTPS ثم أعيدوا المحاولة.'],
  CHALLENGE_EXPIRED: ['La vérification du domaine a expiré. Réessayez.', 'انتهت مهلة التحقق من النطاق. أعيدوا المحاولة.'],
  ACTIVATION_IN_USE: ['Un autre domaine ou une autre installation est déjà actif. Vérifiez Mes licences.',
    'يوجد نطاق أو تثبيت آخر نشط. تحققوا من رخصي.'],
  RELEASE_PENDING: ['Attendez la désactivation vérifiée ou la fin du bail affiché dans Mes licences.',
    'انتظروا التحقق من التعطيل أو انتهاء عقد التشغيل المعروض في رخصي.'],
  TITLE_EXPIRED: ['Renouvelez cette licence depuis Mes licences, puis réessayez.',
    'جددوا هذه الرخصة من رخصي ثم أعيدوا المحاولة.'],
  TITLE_SUSPENDED: ['Cette licence est suspendue. Contactez l’assistance de l’éditeur.',
    'هذه الرخصة معلقة. اتصلوا بمساعدة الناشر.'],
  TITLE_REVOKED: ['Cette licence a été révoquée. Vérifiez Mes licences.', 'أُلغيت هذه الرخصة. تحققوا من رخصي.'],
  OFFER_NOT_ELIGIBLE: ['Cette édition ne couvre pas la nature juridique du titulaire. Contactez l’assistance.',
    'هذه النسخة لا تغطي الصفة القانونية لصاحب الرخصة. اتصلوا بالمساعدة.'],
  LICENCE_CLOCK_ROLLBACK: ['L’horloge du serveur est en retard. Corrigez-la.', 'ساعة الخادم متأخرة. يجب تصحيحها.'],
  LICENCE_RENEWAL_CONFLICT: ['Ce renouvellement ne correspond pas à la licence enregistrée.', 'هذا التجديد لا يطابق الرخصة المسجلة.'],
  RATE_LIMITED: ['Réessayez dans une minute.', 'أعد المحاولة بعد دقيقة.'],
  CAPABILITY_UNAVAILABLE: ['Une fonction demandée est indisponible pour ce profil ou cette licence.', 'إحدى الوظائف المطلوبة غير متاحة لهذا الملف أو لهذه الرخصة.'],
  LOGIN_DENIED: ['Vérifiez les identifiants et le code de sécurité.', 'تحقق من بيانات الدخول ورمز الأمان.'],
  IDENTITY_ACCESS_DENIED: ['Cette action dépasse votre habilitation.', 'هذا الإجراء خارج نطاق صلاحياتك.'],
  INVITATION_INVALID: ['Invitation absente, expirée ou déjà utilisée.', 'الدعوة غير صالحة أو منتهية أو مستخدمة.'],
  REGULATORY_CONTEXT_STALE: ['Le référentiel réglementaire actif doit être vérifié.', 'يجب التحقق من المرجع التنظيمي النشط.'],
  LICENCE_MUTATIONS_UNAVAILABLE: ['La licence actuelle ne permet pas cette modification.', 'الرخصة الحالية لا تسمح بهذا التعديل.'],
  STRUCTURE_IN_CONSTITUTION: ['La structure est en constitution : enregistrez ses preuves depuis la console technique avant toute activité.',
    'المنظمة قيد التأسيس: سجلوا إثباتاتها من لوحة التحكم التقنية قبل أي نشاط.'],
  IDENTITY_KEY_REQUIRED: ['L’enrôlement doit être configuré par l’exploitant.', 'يجب على المشغّل إعداد التسجيل.'],
  FAMILY_CONFLICT_OF_INTEREST: ['Un autre responsable habilité doit instruire cette demande.', 'يجب أن يراجع الطلب مسؤول مفوض آخر.'],
  REQUEST_NOT_EFFECTIVE: ['La date d’effet est encore à venir.', 'تاريخ السريان لم يحن بعد.'],
  DECISION_REVIEW_REQUIRED: ['La décision doit être réexaminée.', 'القرار يحتاج إلى إعادة دراسة.'],
  RECOVERY_ACCOUNT_UNAVAILABLE: ['Ce compte ne peut pas être réenrôlé par récupération.', 'لا يمكن إعادة تسجيل هذا الحساب عن طريق الاسترداد.'],
  ASSET_QUANTITY_UNAVAILABLE: ['Quantité non affectée insuffisante.', 'الكمية غير المخصصة غير كافية.'],
  ASSET_RETURN_EXCEEDS: ['Le retour dépasse la quantité restant affectée.', 'تتجاوز كمية الإرجاع الباقي المخصص.'],
  ASSET_IN_USE: ['Clôturez les prêts et immobilisations avant la sortie de l’inventaire.', 'أغلقوا الإعارات والتخصيصات قبل الإخراج من الجرد.'],
  SCHEDULE_CONFLICT: ['Conflit de planning : aucune séance de la série n’a été créée.', 'تعارض في الجدول: لم يتم إنشاء أي حصة من السلسلة.'],
  REQUEST_STATE_CONFLICT: ['La demande a changé. Rechargez la liste.', 'تغير الطلب. أعد تحميل القائمة.'],
  SITE_CONTRAST: ['Cette couleur est trop claire pour rester lisible : choisissez une teinte plus foncée.',
    'هذا اللون فاتح جداً ولا يضمن القراءة: اختاروا لوناً أغمق.'],
  MEDIA_IN_USE: ['Cette image est utilisée : retirez-la d’abord de l’article ou de la présentation.',
    'هذه الصورة مستعملة: انزعوها أولاً من المقال أو من الواجهة.'],
  NO_RECIPIENT: ['Aucune personne ne correspond à ces destinataires.', 'لا يوجد أي شخص ضمن المرسل إليهم.'],
  CONTACT_LIMIT: ['Trop de messages attendent une réponse. Réessayez plus tard ou appelez-nous.',
    'رسائل كثيرة في انتظار الرد. أعيدوا المحاولة لاحقاً أو اتصلوا بنا هاتفياً.'],
  INVALID_INPUT: ['Vérifiez les champs saisis.', 'تحقق من البيانات المدخلة.'],
  SESSION_REQUIRED: ['Connectez-vous pour continuer.', 'سجل الدخول للمتابعة.'],
  ORIGIN_DENIED: ['Rechargez la page depuis l’adresse configurée.', 'أعد تحميل الصفحة من العنوان المعتمد.'],
};

export function page(lang: Language, title: Text, content: string, recette: boolean, route = '/', theme = false) {
  const heading = t(lang, title);
  const signedIn = currentFrame();
  const body = `<h1>${esc(heading)}</h1>${recette ? '<p class="notice">' + t(lang, ['Environnement de recette · Données fictives uniquement', 'بيئة اختبار · بيانات وهمية فقط']) + '</p>' : ''}${content}`;
  return htmlDocument(lang, {
    title: heading + ' · NASSIJ', stylesheets: theme ? ['/private/theme.css'] : [], bodyClass: signedIn ? undefined : 'nj-plain',
    body: signedIn ? frame(lang, signedIn, route === '/' ? signedIn.path : route, body)
      : `<a class="nj-skip" href="#main">${t(lang, ['Aller au contenu', 'انتقل إلى المحتوى'])}</a><header class="bar"><a class="brand nj-brand" href="/?lang=${lang}">${wordmark(lang)}</a>
<nav class="nj-lang" aria-label="${t(lang, ['Langue', 'اللغة'])}"><a href="${esc(route)}?lang=fr" lang="fr"${lang === 'fr' ? ' aria-current="true"' : ''}>Français</a><a href="${esc(route)}?lang=ar" lang="ar"${lang === 'ar' ? ' aria-current="true"' : ''}>العربية</a></nav></header>
<div class="nj-weave" aria-hidden="true"></div><main id="main" tabindex="-1">${body}</main>`,
  });
}

export function notice(lang: Language, code?: string) {
  if (!code) return '';
  return '<p class="error" role="alert">' + t(lang, errors[code] ?? ['Action indisponible.', 'الإجراء غير متاح.']) + '</p>';
}

export const field = (lang: Language, name: string, label: Text, attrs = 'required') =>
  `<label>${t(lang, label)}<input name="${name}" ${attrs}></label>`;
export const options = (lang: Language, values: string[]) =>
  values.map((value) => `<option value="${esc(value)}">${displayLabel(lang, value)}</option>`).join('');

export function loginPage(lang: Language, recette: boolean, code?: string, identity = false, route = '/') {
  const body = notice(lang, code) + `<form class="panel" action="/login?lang=${lang}" method="post">
${field(lang, 'email', ['Adresse électronique', 'البريد الإلكتروني'], 'type="email" required autocomplete="username"')}
${field(lang, 'password', ['Mot de passe', 'كلمة المرور'], 'type="password" required autocomplete="current-password"')}
${identity ? field(lang, 'otp', ['Code de l’application d’authentification', 'رمز تطبيق المصادقة'],
  'inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" maxlength="6"') : ''}
<button>${t(lang, ['Se connecter', 'تسجيل الدخول'])}</button></form>
${identity ? `<p><a href="/identity/enrol?lang=${lang}">${t(lang, ['Activer une invitation', 'تفعيل دعوة'])}</a></p><p><a href="/inscriptions?lang=${lang}">${t(lang, ['Inscriptions ouvertes au public', 'التسجيلات المفتوحة للجمهور'])}</a></p>` : ''}`;
  return page(lang, identity ? ['Connexion', 'تسجيل الدخول'] : ['Connexion technique', 'تسجيل الدخول التقني'], body, recette, route);
}

const licenceStates: Record<string, Text> = {
  unactivated: ['Licence non activée', 'الرخصة غير مفعلة'],
  valid: ['Licence valide', 'الرخصة سارية'],
  expiring: ['La licence arrive à expiration.', 'الرخصة قاربت على الانتهاء.'],
  grace: ['Licence en période de grâce.', 'الرخصة في فترة السماح.'],
  expired: ['Licence expirée. Les données restent consultables et exportables.', 'انتهت الرخصة. تبقى البيانات متاحة للعرض والتصدير.'],
  revoked: ['Licence révoquée.', 'تم إلغاء الرخصة.'],
  transferred: ['Licence transférée.', 'تم نقل الرخصة.'],
  invalid: ['Licence invalide.', 'الرخصة غير صالحة.'],
};

const updateMessages: Record<string, Text> = {
  UPDATE_STAGED: ['Archive vérifiée et conservée dans le dossier privé.', 'تم التحقق من الأرشيف وحفظه في المجلد الخاص.'],
  UPDATE_NOT_AVAILABLE: ['La version a été retirée ou n’est plus disponible pour cette installation.',
    'سُحب الإصدار أو لم يعد متاحًا لهذا التثبيت.'],
  UPDATE_DATABASE_INCOMPATIBLE: ['La version de MariaDB ne satisfait pas le prérequis indiqué.',
    'لا يستوفي إصدار MariaDB الشرط المحدد.'],
  UPDATE_SPACE_INSUFFICIENT: ['Libérez de l’espace dans le dossier privé avant de réessayer.',
    'حرّروا مساحة في المجلد الخاص قبل إعادة المحاولة.'],
  UPDATE_MEMORY_INSUFFICIENT: ['La mémoire disponible est insuffisante. Réessayez quand le serveur est moins chargé.',
    'الذاكرة المتاحة غير كافية. أعيدوا المحاولة عندما يخف حمل الخادم.'],
  NODE_VERSION_UNSUPPORTED: ['Installez une version compatible de Node.js avant de réessayer.',
    'ثبّتوا إصدارًا متوافقًا من Node.js قبل إعادة المحاولة.'],
  UPDATE_ALREADY_IN_PROGRESS: ['Une préparation est déjà en cours. Revenez dans quelques instants.',
    'هناك عملية إعداد جارية. عودوا بعد قليل.'],
  PACKAGE_ALTERED: ['L’archive reçue diffère du manifeste signé. Vérifiez la version auprès de l’éditeur.',
    'الأرشيف المستلم يختلف عن البيان الموقّع. تحققوا من الإصدار لدى الناشر.'],
  UPDATE_DOWNLOAD_FAILED: ['La préparation a été interrompue. Vérifiez la connexion à l’éditeur et réessayez.',
    'توقف الإعداد. تحققوا من الاتصال بالناشر وحاولوا مجددًا.'],
  UPDATE_STAGE_REQUIRED: ['Préparez l’archive de cet hébergement avant de programmer la mise à jour.',
    'جهّزوا أرشيف هذا النوع من الاستضافة قبل جدولة التحديث.'],
  UPDATE_GUIDED_INSTALL_REQUIRED: ['Cette action est disponible sur une installation Linux configurée avec l’assistant.',
    'يتوفر هذا الإجراء على تثبيت لينكس المهيّأ بواسطة المعالج.'],
  UPDATE_SCHEDULE_DATE: ['Choisissez une heure dans les prochaines 24 heures, en heure d’Algérie.',
    'اختاروا موعدًا خلال الساعات الأربع والعشرين المقبلة بتوقيت الجزائر.'],
  UPDATE_SOURCE_DATABASE_FORBIDDEN: ['Indiquez une base dédiée différente de la base actuellement utilisée.',
    'حدّدوا قاعدة بيانات مخصّصة تختلف عن القاعدة المستخدمة حاليًا.'],
  UPDATE_PLATFORM_MISMATCH: ['Préparez l’archive correspondant au type d’hébergement de cette instance.',
    'جهّزوا الأرشيف الذي يتوافق مع نوع استضافة هذا التثبيت.'],
  UPDATE_TARGET_NOT_EMPTY: ['La base dédiée contient déjà des données. Créez une base vide pour réessayer.',
    'تحتوي القاعدة المخصّصة على بيانات. أنشئوا قاعدة فارغة للمحاولة مجددًا.'],
  UPDATE_TARGET_UNAVAILABLE: ['Vérifiez le nom de la base dédiée, ses identifiants et ses droits.',
    'تحققوا من اسم القاعدة المخصّصة وبيانات الدخول والصلاحيات.'],
  UPDATE_SCHEDULED: ['Maintenance programmée.', 'تمت جدولة الصيانة.'],
  UPDATE_CANCELLED: ['Maintenance annulée.', 'أُلغيت الصيانة.'],
};

function updateProgressView(lang: Language, progress: UpdateProgress) {
  const date = (at: string) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-DZ' : 'fr-DZ',
    { timeZone: 'Africa/Algiers', dateStyle: 'short', timeStyle: 'short' }).format(new Date(at));
  if (progress?.plan) {
    const plan = progress.plan;
    const message: Text = plan.platform === 'vps'
      ? ['Le service redémarrera automatiquement à l’heure prévue.', 'ستُعاد تشغيل الخدمة تلقائيًا في الموعد المحدد.']
      : ['À partir de l’heure prévue, arrêtez puis redémarrez l’application Node.js dans cPanel. Rouvrez cette page pour vérifier le résultat.',
        'ابتداءً من الموعد المحدد، أوقفوا تطبيق Node.js ثم أعيدوا تشغيله في cPanel. افتحوا هذه الصفحة مجددًا للتحقق من النتيجة.'];
    return `<section class="nj-card"><h2>${t(lang, ['Maintenance programmée', 'الصيانة المجدولة'])}</h2>
      <p><bdi>${esc(plan.version)} · ${esc(date(plan.at))}</bdi> ${t(lang, ['heure d’Algérie', 'بتوقيت الجزائر'])}</p>
      <p>${t(lang, message)}</p><form action="/private/updates/cancel?lang=${lang}" method="post">
        <input type="hidden" name="id" value="${esc(plan.id)}"><button>${t(lang, ['Annuler', 'إلغاء'])}</button>
      </form></section>`;
  }
  if (!progress?.result) return '';
  const { outcome, version, at, reason } = progress.result;
  const messages: Record<typeof outcome, Text> = {
    applied: ['Mise à jour installée', 'تم تثبيت التحديث'],
    restored: ['Service précédent rétabli après un échec de démarrage', 'أُعيدت الخدمة السابقة بعد تعذّر بدء التشغيل'],
    failed: ['Préparation interrompue. Le service précédent est disponible.', 'توقف الإعداد. الخدمة السابقة متاحة.'],
  };
  const explanation = reason && Object.hasOwn(updateMessages, reason) ? updateMessages[reason] : undefined;
  return `<section class="nj-card"><h2>${t(lang, messages[outcome])}</h2><p><bdi>${esc(version)} · ${esc(date(at))}</bdi></p>
    ${explanation ? `<p>${t(lang, explanation)}</p>` : ''}</section>`;
}

export function consolePage(
  lang: Language, recette: boolean, periods: { kind: string; starts_on: string; ends_on: string }[],
  state: string, error?: string, update?: UpdateAvailability & { portal?: string; vps: boolean; schedulable?: boolean }, updateStatus?: string,
  progress?: UpdateProgress, constitution?: { approval: boolean },
) {
  const preparation = constitution ? `<section class="nj-card" aria-labelledby="constitution">
    <h2 id="constitution">${t(lang, ['Structure en constitution', 'منظمة قيد التأسيس'])}</h2>
    <p>${t(lang, [`L’activité normale reste fermée. Quand la structure détient ses pièces, reportez leurs vraies références : statuts adoptés, récépissé d’enregistrement${constitution.approval ? ', agrément' : ''}. NASSIJ ne tient pas l’assemblée et ne délivre aucune pièce.`,
      `النشاط العادي مغلق. عندما تحوز المنظمة وثائقها، انقلوا مراجعها الحقيقية: القانون الأساسي المصادق عليه ووصل التسجيل${constitution.approval ? ' والاعتماد' : ''}. نسيج لا يعقد الجمعية ولا يصدر أي وثيقة.`])}</p>
    <form action="/private/constitution?lang=${lang}" method="post">
      <label>${t(lang, ['Référence d’enregistrement', 'مرجع التسجيل'])}<input name="registration" maxlength="100" required></label>
      ${constitution.approval ? `<label>${t(lang, ['Référence d’agrément', 'مرجع الاعتماد'])}<input name="approval" maxlength="100" required></label>` : ''}
      <label>${t(lang, ['Référence des statuts', 'مرجع القانون الأساسي'])}<input name="statutes" maxlength="100" required></label>
      <label>${t(lang, ['Date d’effet des statuts', 'تاريخ سريان القانون الأساسي'])}<input name="statutesDate" type="date" required></label>
      <label><input name="confirmation" type="checkbox" value="yes" required>${t(lang, ['Ces références proviennent de pièces que la structure détient. Leur enregistrement est définitif.',
        'هذه المراجع مأخوذة من وثائق تحوزها المنظمة. تسجيلها نهائي.'])}</label>
      <button>${t(lang, ['Enregistrer et ouvrir l’activité', 'التسجيل وفتح النشاط'])}</button>
    </form></section>` : '';
  const periodList = periods.map((item) => `<li>${displayLabel(lang, item.kind)} <bdi>${esc(item.starts_on)} – ${esc(item.ends_on)}</bdi></li>`).join('');
  const updateSection = update ? `<section class="nj-card" aria-labelledby="software-update">
    <h2 id="software-update">${t(lang, ['Mise à jour disponible', 'تحديث متاح'])}</h2>
    <p>${t(lang, ['Version installée', 'الإصدار المثبت'])} <bdi>${esc(update.current)}</bdi> ·
      ${t(lang, ['Version proposée', 'الإصدار المقترح'])} <bdi>${esc(update.version)}</bdi></p>
    <p dir="auto">${esc(update.notes[lang])}</p>
    <p>${t(lang, ['Version minimale de MariaDB', 'الحد الأدنى لإصدار MariaDB'])} <bdi>${esc(update.mariaDbMinimum)}</bdi></p>
    <form action="/private/updates/prepare?lang=${lang}" method="post">
      <label>${t(lang, ['Type d’hébergement', 'نوع الاستضافة'])}
        <select name="platform"><option value="cpanel"${update.vps ? '' : ' selected'}>cPanel</option>
          <option value="vps"${update.vps ? ' selected' : ''}>VPS</option></select>
      </label>
      <button>${t(lang, ['Préparer l’archive', 'إعداد الأرشيف'])}</button>
    </form>
    ${update.schedulable && !progress?.plan ? `<details><summary>${t(lang, ['Planifier ou lancer la mise à jour', 'جدولة التحديث أو تشغيله'])}</summary>
      <p>${t(lang, ['Après avoir préparé l’archive, créez une base MariaDB vide sur le même serveur et attribuez-lui un utilisateur.',
        'بعد تجهيز الأرشيف، أنشئوا قاعدة MariaDB فارغة على الخادم نفسه وعيّنوا مستخدمًا لها.'])}</p>
      <form action="/private/updates/schedule?lang=${lang}" method="post" autocomplete="off">
        <input type="hidden" name="platform" value="${update.vps ? 'vps' : 'cpanel'}">
        <input type="hidden" name="version" value="${esc(update.version)}">
        <label>${t(lang, ['Nom de la base dédiée', 'اسم قاعدة البيانات المخصّصة'])}<input name="database" dir="ltr" maxlength="64" required></label>
        <label>${t(lang, ['Utilisateur MariaDB', 'مستخدم MariaDB'])}<input name="user" dir="ltr" maxlength="128" required></label>
        <label>${t(lang, ['Mot de passe MariaDB', 'كلمة مرور MariaDB'])}<input name="password" type="password" autocomplete="new-password" maxlength="1024" required></label>
        <label>${t(lang, ['Date et heure d’Algérie. Laisser vide pour lancer au prochain redémarrage.',
          'التاريخ والوقت بتوقيت الجزائر. اتركوه فارغًا للبدء عند إعادة التشغيل التالية.'])}<input name="starts" type="datetime-local"></label>
        <label><input name="confirmation" type="checkbox" value="yes" required>${t(lang, ['Je confirme la fenêtre de maintenance.', 'أؤكد فترة الصيانة.'])}</label>
        <button>${t(lang, ['Confirmer la maintenance', 'تأكيد الصيانة'])}</button>
      </form></details>` : ''}
    ${update.portal ? `<p><a rel="noreferrer" href="${esc(update.portal)}">${t(lang, ['Consulter les téléchargements', 'عرض التنزيلات'])}</a></p>` : ''}
    </section>` : '';
  const result = updateStatus && Object.hasOwn(updateMessages, updateStatus) ? updateMessages[updateStatus] : undefined;
  const body = notice(lang, error) + (result ? `<p role="status">${t(lang, result)}</p>` : '') +
    `<p role="status">${t(lang, licenceStates[state] ?? licenceStates.invalid!)}</p>` + updateProgressView(lang, progress) + preparation + updateSection + `
    <h2>${displayLabel(lang, 'periods')}</h2>` +
    (periodList ? `<ul>${periodList}</ul>` : '<p>' + t(lang, ['Aucune période enregistrée.', 'لا توجد فترات مسجلة.']) + '</p>') +
    `<p><a href="/operator?lang=${lang}">${t(lang, ['Actes de l’opérateur', 'أعمال المشغل'])}</a></p>
    <p><a href="/private/audit?lang=${lang}">${displayLabel(lang, 'technical-audit')}</a></p>
    <form action="/private/export?lang=${lang}" method="post"><button>${t(lang, ['Exporter les données', 'تصدير البيانات'])}</button></form>
    <details><summary>${t(lang, ['Renouveler la licence', 'تجديد الرخصة'])}</summary>
    <form action="/private/licence?lang=${lang}" method="post">
    <label>${t(lang, ['Licence de renouvellement', 'رخصة التجديد'])}<textarea name="licence" required maxlength="6000" dir="ltr"></textarea></label>
    <button>${t(lang, ['Appliquer le renouvellement', 'تطبيق التجديد'])}</button></form></details>
    <form action="/logout?lang=${lang}" method="post"><button>${t(lang, ['Se déconnecter', 'تسجيل الخروج'])}</button></form>`;
  return page(lang, ['Console technique', 'لوحة التحكم التقنية'], body, recette, '/private', true);
}

export function auditPage(lang: Language, recette: boolean, events: { action: string; occurred_at: string }[]) {
  const entries = events.map((event) => `<li><bdi>${esc(event.occurred_at)} UTC</bdi> · ${displayLabel(lang, event.action)}</li>`).join('');
  return page(lang, labels['technical-audit']!, `<p><a href="/private?lang=${lang}">${t(lang, ['Console technique', 'لوحة التحكم التقنية'])}</a></p><ol>${entries}</ol>`,
    recette, '/private/audit', true);
}
