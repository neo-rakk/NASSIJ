import { purposes, territories } from './profile.ts';
import type { listProfiles } from './profile.ts';

export type Language = 'fr' | 'ar';
export type Text = readonly [string, string];
export const language = (query: unknown): Language =>
  typeof query === 'object' && query !== null && 'lang' in query && query.lang === 'ar' ? 'ar' : 'fr';
export const t = (lang: Language, text: Text) => text[lang === 'fr' ? 0 : 1];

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
  'session.created': ['Connexion réussie', 'تسجيل دخول ناجح'],
  'session.revoked': ['Session fermée', 'تم إنهاء الجلسة'],
  'licence.renewed': ['Licence renouvelée', 'تم تجديد الرخصة'],
  'export.created': ['Export créé', 'تم إنشاء التصدير'],
  'session.denied': ['Connexion refusée', 'رُفض تسجيل الدخول'],
};
function displayLabel(lang: Language, value: string) {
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
  DECISION_SUSPENDED: ['Décision suspendue : une même personne a pu compter deux fois. Réexaminez-la ou prenez-la de nouveau.',
    'القرار معلق: ربما احتُسب الشخص نفسه مرتين. أعيدوا فحصه أو اتخذوه من جديد.'],
  DUPLICATE_SUSPECTED: ['Une fiche semblable existe : rattachez le dossier ou indiquez la vérification faite.',
    'توجد بطاقة مشابهة: اربط الملف بها أو اذكر التحقق المنجز.'],
  DOCUMENT_ACTIVE_CONTENT: ['Ce PDF contient un contenu actif et ne peut pas être accepté.',
    'يحتوي ملف PDF على محتوى نشط ولا يمكن قبوله.'],
  DOCUMENT_QUOTA: ['L’espace de stockage des pièces est plein.', 'امتلأت مساحة تخزين الوثائق.'],
  GROUPS_ACTIVE: ['Archivez d’abord les groupes de la section.', 'يجب أولاً أرشفة أفواج الفرع.'],
  ALREADY_ASSIGNED: ['La personne est déjà dans ce groupe.', 'الشخص منتمٍ إلى هذا الفوج.'],
  ALREADY_REGISTERED: ['Un dossier existe déjà pour cette personne.', 'يوجد ملف لهذا الشخص.'],
  ALREADY_EXISTS: ['Cet élément existe déjà.', 'هذا العنصر موجود.'],
  NOT_IN_GROUP: ['La personne ne faisait pas partie du groupe à cette séance.', 'لم يكن الشخص ضمن الفوج في هذه الحصة.'],
  PROFILE_ACTIVITY_FORBIDDEN: ['Cette fonction est réservée aux clubs sportifs.', 'هذه الوظيفة خاصة بالنوادي الرياضية.'],
  MEMBERSHIP_REQUIRED: ['Une adhésion active est nécessaire.', 'يشترط انخراط ساري.'],
  DOCUMENT_MISSING: ['Une pièce obligatoire est absente.', 'توجد وثيقة إلزامية ناقصة.'],
  DOCUMENT_TYPE_REFUSED: ['Seuls les fichiers PDF, PNG et JPEG sont acceptés.', 'تقبل ملفات PDF و PNG و JPEG فقط.'],
  DOCUMENT_TOO_LARGE: ['Le fichier dépasse 2 Mo.', 'حجم الملف يتجاوز 2 ميغابايت.'],
  DOCUMENT_LIMIT: ['Le nombre maximal de pièces est atteint.', 'بلغ عدد الوثائق حده الأقصى.'],
  REPRESENTATIVE_REQUIRED: ['Pour une personne mineure, indiquez le représentant légal.', 'بالنسبة للقاصر، يجب ذكر الممثل الشرعي.'],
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
  SELF_APPROVAL: ['Une autre personne habilitée doit approuver le procès-verbal.', 'يجب أن يصادق على المحضر شخص مؤهل آخر.'],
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
  LICENCE_EDITION_INCOMPATIBLE: ['Ce profil exige une licence NASSIJ Pro.', 'هذا الملف يتطلب رخصة NASSIJ Pro.'],
  LICENCE_CLOCK_ROLLBACK: ['L’horloge du serveur est en retard. Corrigez-la.', 'ساعة الخادم متأخرة. يجب تصحيحها.'],
  LICENCE_RENEWAL_CONFLICT: ['Ce renouvellement ne correspond pas à la licence enregistrée.', 'هذا التجديد لا يطابق الرخصة المسجلة.'],
  RATE_LIMITED: ['Réessayez dans une minute.', 'أعد المحاولة بعد دقيقة.'],
  CAPABILITY_UNAVAILABLE: ['Une fonction demandée est indisponible pour ce profil ou cette licence.', 'إحدى الوظائف المطلوبة غير متاحة لهذا الملف أو لهذه الرخصة.'],
  LOGIN_DENIED: ['Vérifiez les identifiants et le code de sécurité.', 'تحقق من بيانات الدخول ورمز الأمان.'],
  IDENTITY_ACCESS_DENIED: ['Cette action dépasse votre habilitation.', 'هذا الإجراء خارج نطاق صلاحياتك.'],
  INVITATION_INVALID: ['Invitation absente, expirée ou déjà utilisée.', 'الدعوة غير صالحة أو منتهية أو مستخدمة.'],
  REGULATORY_CONTEXT_STALE: ['Le référentiel réglementaire actif doit être vérifié.', 'يجب التحقق من المرجع التنظيمي النشط.'],
  LICENCE_MUTATIONS_UNAVAILABLE: ['La licence actuelle ne permet pas cette modification.', 'الرخصة الحالية لا تسمح بهذا التعديل.'],
  IDENTITY_KEY_REQUIRED: ['L’enrôlement doit être configuré par l’exploitant.', 'يجب على المشغّل إعداد التسجيل.'],
  FAMILY_CONFLICT_OF_INTEREST: ['Un autre responsable habilité doit instruire cette demande.', 'يجب أن يراجع الطلب مسؤول مفوض آخر.'],
  REQUEST_NOT_EFFECTIVE: ['La date d’effet est encore à venir.', 'تاريخ السريان لم يحن بعد.'],
  DECISION_REVIEW_REQUIRED: ['La décision doit être réexaminée.', 'القرار يحتاج إلى إعادة دراسة.'],
  RECOVERY_ACCOUNT_UNAVAILABLE: ['Ce compte ne peut pas être réenrôlé par récupération.', 'لا يمكن إعادة تسجيل هذا الحساب عن طريق الاسترداد.'],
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

export function esc(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function page(lang: Language, title: Text, content: string, recette: boolean, route = '/', theme = false) {
  const heading = t(lang, title);
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${heading} · NASSIJ</title><link rel="stylesheet" href="/base.css">${theme ? '<link rel="stylesheet" href="/private/theme.css">' : ''}</head>
<body><header class="bar"><a class="brand" href="/?lang=${lang}"><span class="mark" aria-hidden="true">ن</span> NASSIJ</a>
<nav aria-label="${t(lang, ['Langue', 'اللغة'])}"><a href="${route}?lang=fr" lang="fr">Français</a><a href="${route}?lang=ar" lang="ar">العربية</a></nav></header>
<main id="main"><h1>${heading}</h1>${recette ? '<p class="notice">' + t(lang, ['Environnement de recette · Données fictives uniquement', 'بيئة اختبار · بيانات وهمية فقط']) + '</p>' : ''}${content}</main></body></html>`;
}

export function notice(lang: Language, code?: string) {
  if (!code) return '';
  return '<p class="error" role="alert">' + t(lang, errors[code] ?? ['Action indisponible.', 'الإجراء غير متاح.']) + '</p>';
}

export const field = (lang: Language, name: string, label: Text, attrs = 'required') =>
  `<label>${t(lang, label)}<input name="${name}" ${attrs}></label>`;
const options = (lang: Language, values: string[]) =>
  values.map((value) => `<option value="${esc(value)}">${displayLabel(lang, value)}</option>`).join('');
const group = (lang: Language, title: Text, content: string) =>
  `<fieldset><legend>${t(lang, title)}</legend><div class="grid">${content}</div></fieldset>`;

export function setupPage(
  lang: Language, profiles: Awaited<ReturnType<typeof listProfiles>>,
  id: string, recette: boolean, code?: string,
) {
  const profileOptions = profiles.map((p) =>
    `<option value="${esc(p.code)}" ${p.available ? '' : 'disabled'}>${displayLabel(lang, p.code)}
${p.available ? '' : ' · ' + t(lang, ['Qualification en attente', 'التأهيل قيد الانتظار'])}</option>`).join('');
  const body = notice(lang, code) + `<p>${t(lang, ['Base, migrations et espace privé vérifiés.', 'تم التحقق من قاعدة البيانات والترحيلات والمساحة الخاصة.'])}</p>
<p>${t(lang, ['Identifiant d’installation', 'معرّف التثبيت'])} <code dir="ltr">${esc(id)}</code></p>
<form id="setup-wizard" action="/setup?lang=${lang}" method="post">` +
  group(lang, ['Droits d’usage', 'حقوق الاستخدام'],
    field(lang, 'setupSecret', ['Secret d’installation', 'سر التثبيت'], 'type="password" required maxlength="256" autocomplete="off"') +
    `<label>${t(lang, ['Licence signée', 'الرخصة الموقعة'])}<textarea name="licence" required maxlength="6000" dir="ltr"></textarea></label>`) +
  group(lang, ['Profil et identité', 'الملف والهوية'],
    `<div class="field"><label for="profile">${t(lang, ['Profil réglementaire', 'الملف التنظيمي'])}</label><select id="profile" name="profile" required><option value=""></option>${profileOptions}</select></div>
<div class="field"><label for="territory">${t(lang, ['Portée', 'النطاق'])}</label><select id="territory" name="territory">${options(lang, territories.options)}</select></div>
<div class="field"><label for="purpose">${t(lang, ['Domaine', 'المجال'])}</label><select id="purpose" name="purpose">${options(lang, purposes.options)}</select></div>` +
    field(lang, 'statutoryObject', ['Objet statutaire', 'الغرض النظامي'], 'required maxlength="300"') +
    field(lang, 'legalName', ['Dénomination', 'التسمية'], 'required maxlength="160"') +
    field(lang, 'seat', ['Siège', 'المقر'], 'required maxlength="240"') +
    field(lang, 'registration', ['Référence d’enregistrement', 'مرجع التسجيل'], 'required maxlength="100"') +
    field(lang, 'approval', ['Référence d’agrément si applicable', 'مرجع الاعتماد عند الاقتضاء'], 'maxlength="100"') +
    field(lang, 'statutes', ['Référence des statuts', 'مرجع القانون الأساسي'], 'required maxlength="100"') +
    field(lang, 'statutesDate', ['Date d’effet des statuts', 'تاريخ سريان القانون الأساسي'], 'type="date" required') +
    `<label>${t(lang, ['Disciplines, une par ligne si applicable', 'التخصصات، واحد في كل سطر عند الاقتضاء'])}<textarea name="disciplines" maxlength="2430"></textarea></label>`) +
  group(lang, ['Fonctions et apparence', 'الوظائف والمظهر'],
    field(lang, 'seasonStart', ['Début de saison', 'بداية الموسم'], 'type="date"') +
    field(lang, 'seasonEnd', ['Fin de saison', 'نهاية الموسم'], 'type="date"') +
    field(lang, 'fiscalStart', ['Début d’exercice', 'بداية السنة المالية'], 'type="date"') +
    field(lang, 'fiscalEnd', ['Fin d’exercice', 'نهاية السنة المالية'], 'type="date"') +
    field(lang, 'accent', ['Couleur d’accent', 'اللون المميز'], 'type="color" value="#14645c"')) +
  group(lang, ['Administrateur technique', 'المسؤول التقني'],
    field(lang, 'administrator', ['Nom', 'الاسم'], 'required maxlength="120" autocomplete="name"') +
    field(lang, 'email', ['Adresse électronique', 'البريد الإلكتروني'], 'required type="email" maxlength="254" autocomplete="username"') +
    field(lang, 'password', ['Mot de passe (15 caractères minimum)', 'كلمة المرور (15 حرفًا على الأقل)'],
      'required type="password" minlength="15" maxlength="128" autocomplete="new-password"')) +
  `<div id="setup-confirm"><p>${t(lang, ['La finalisation vérifie la cohérence du profil, des références et des droits d’usage.', 'عند الإنهاء يتم التحقق من توافق الملف والمراجع وحقوق الاستخدام.'])}</p>
<button>${t(lang, ['Vérifier et finaliser', 'التحقق والإنهاء'])}</button></div></form><script defer src="/wizard.js"></script>`;
  return page(lang, ['Installer NASSIJ', 'تثبيت نسيج'], body, recette);
}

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

export function consolePage(
  lang: Language, recette: boolean, periods: { kind: string; starts_on: string; ends_on: string }[],
  state: string, error?: string,
) {
  const periodList = periods.map((item) => `<li>${displayLabel(lang, item.kind)} <bdi>${esc(item.starts_on)} – ${esc(item.ends_on)}</bdi></li>`).join('');
  const body = notice(lang, error) +
    `<p role="status">${t(lang, licenceStates[state] ?? licenceStates.invalid!)}</p>
    <h2>${displayLabel(lang, 'periods')}</h2>` +
    (periodList ? `<ul>${periodList}</ul>` : '<p>' + t(lang, ['Aucune période enregistrée.', 'لا توجد فترات مسجلة.']) + '</p>') +
    `<p><a href="/private/audit?lang=${lang}">${displayLabel(lang, 'technical-audit')}</a></p>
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

export const css = `
.scroll{overflow-x:auto;margin-block-end:1.25rem}table{border-collapse:collapse;width:100%;background:#fff}caption{font-weight:750;text-align:start;padding-block:.4rem}th,td{border:1px solid #a8b7b2;padding:.35rem .6rem;text-align:start;vertical-align:top}
.trap{position:absolute;inset-inline-start:-200vw}details>summary{cursor:pointer;font-weight:600;padding-block:.25rem}
:root{font:100%/1.55 system-ui,sans-serif;color:#192b29;background:#f5f7f6;--accent:#14645c}
*{box-sizing:border-box}body{margin:0}a{color:#075950;text-underline-offset:.23em}
.bar{display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap;
padding:1rem max(5vw,1rem);background:#fff;border-block-end:3px solid var(--accent)}
.brand{display:inline-flex;align-items:center;gap:.6rem;font-weight:750;text-decoration:none;letter-spacing:.04em}
.mark{display:grid;place-items:center;border-radius:.4rem;background:#14645c;color:white;width:2rem;height:2rem}
nav{display:flex;gap:1rem}main{max-width:58rem;margin-inline:auto;padding:2rem max(4vw,1rem) 4rem}
h1{font-size:clamp(1.8rem,4vw,2.7rem);line-height:1.15;margin-block:0 1rem}h2{font-size:1.25rem}
fieldset,.panel{border:1px solid #a8b7b2;border-radius:.65rem;background:#fff;margin:0 0 1.25rem;padding:1.1rem;min-width:0}
legend{font-weight:750;padding-inline:.5rem}form{margin-block-start:1.25rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:1rem}
label:not(.check),.field{display:grid;gap:.35rem;font-weight:600}.panel label{margin-block-end:1rem}
input,select,textarea,button{font:inherit}input:not([type=checkbox]),select,textarea{width:100%;border:1px solid #697f79;
border-radius:.35rem;padding:.5rem;color:inherit;background:#fff;min-height:2.75rem}
textarea{min-height:5rem;resize:vertical}.check{display:flex;gap:.5rem;align-items:center;min-height:2.75rem}
button{padding:.6rem 1rem;border:1px solid #124840;border-radius:.4rem;background:#14645c;color:#fff;font-weight:700;cursor:pointer}
:focus-visible{outline:3px solid #1d5fba;outline-offset:3px}
.wizard-nav{display:flex;gap:.75rem;margin-block:1rem}.wizard-nav button:first-child{background:#fff;color:#075950}
.notice,.error{padding:.6rem .8rem;border-inline-start:4px solid;background:#fef3d6;color:#493706}
.error{background:#ffebeb;color:#6b2121}code,.digest{display:block;overflow-wrap:anywhere}li{overflow-wrap:anywhere}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
`;


export const wizardScript = `
const form = document.querySelector('#setup-wizard');
if (form) {
  const stages = [...form.querySelectorAll('fieldset'), form.querySelector('#setup-confirm')];
  const navigation = document.createElement('div');
  navigation.className = 'wizard-nav';
  const previous = document.createElement('button');
  const next = document.createElement('button');
  const arabic = document.documentElement.lang === 'ar';
  previous.type = next.type = 'button';
  previous.textContent = arabic ? 'السابق' : 'Précédent';
  next.textContent = arabic ? 'التالي' : 'Suivant';
  navigation.append(previous, next);
  form.append(navigation);
  let position = 0;

  function showStage(focus) {
    stages.forEach((stage, index) => { stage.hidden = index !== position; });
    previous.hidden = position === 0;
    next.hidden = position === stages.length - 1;
    if (focus) {
      const heading = stages[position].querySelector('legend, p');
      heading.tabIndex = -1;
      heading.focus();
    }
  }

  previous.addEventListener('click', () => {
    position -= 1;
    showStage(true);
  });
  function advance() {
    const invalid = [...stages[position].querySelectorAll('input,select,textarea')]
      .find((control) => !control.checkValidity());
    if (invalid) {
      invalid.reportValidity();
      return;
    }
    position += 1;
    showStage(true);
  }
  next.addEventListener('click', advance);
  form.addEventListener('submit', (event) => {
    if (position < stages.length - 1) {
      event.preventDefault();
      advance();
    }
  });
  form.addEventListener('invalid', (event) => {
    const stage = stages.findIndex((section) => section.contains(event.target));
    if (stage !== -1 && stage !== position) {
      position = stage;
      showStage(false);
    }
  }, true);
  showStage(false);
}
`;
