// Bilingual editorial starting points, not published content or organisation facts.
export const pageTemplateIds = ['presentation', 'participation', 'practical'] as const;
export type PageTemplateId = typeof pageTemplateIds[number];

type PageTemplate = { titleFr: string; titleAr: string; bodyFr: string; bodyAr: string };
export const pageTemplates: Record<PageTemplateId, PageTemplate> = {
  presentation: {
    titleFr: 'Notre organisation', titleAr: 'منظمتنا',
    bodyFr: '## Notre mission\n\n[Présenter la mission de la structure.]\n\n## Nos activités\n\n[Présenter les activités et publics concernés.]\n\n## Nous contacter\n\n[Indiquer les coordonnées publiques autorisées.]',
    bodyAr: '## رسالتنا\n\n[التعريف برسالة المنظمة.]\n\n## أنشطتنا\n\n[التعريف بالأنشطة والفئات المعنية.]\n\n## الاتصال بنا\n\n[إدراج بيانات الاتصال المسموح بنشرها.]',
  },
  participation: {
    titleFr: 'Participer aux activités', titleAr: 'المشاركة في الأنشطة',
    bodyFr: '## Activités proposées\n\n[Décrire les activités accessibles.]\n\n## Publics et conditions\n\n[Préciser les conditions applicables et les modalités d’accueil.]\n\n## Informations et démarches\n\n[Indiquer comment obtenir des renseignements et effectuer les démarches.]',
    bodyAr: '## الأنشطة المقترحة\n\n[وصف الأنشطة المتاحة.]\n\n## الفئات والشروط\n\n[توضيح الشروط المطبقة وكيفية الاستقبال.]\n\n## المعلومات والإجراءات\n\n[توضيح كيفية الحصول على المعلومات واستكمال الإجراءات.]',
  },
  practical: {
    titleFr: 'Informations pratiques', titleAr: 'معلومات عملية',
    bodyFr: '## Lieux et horaires\n\n[Indiquer les lieux et horaires validés.]\n\n## Accès et accueil\n\n[Décrire les modalités d’accès et d’accueil.]\n\n## Contact\n\n[Indiquer les coordonnées publiques autorisées.]',
    bodyAr: '## الأماكن والمواعيد\n\n[إدراج الأماكن والمواعيد المعتمدة.]\n\n## الوصول والاستقبال\n\n[وصف طرق الوصول والاستقبال.]\n\n## الاتصال\n\n[إدراج بيانات الاتصال المسموح بنشرها.]',
  },
};
