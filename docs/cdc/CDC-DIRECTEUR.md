# NASSIJ — Cahier des charges directeur (version 1.0 de cadrage)

25 décembre 2026. Référence de conception documentaire. Aucune autorisation de développer. La Règle 0 D-022 prime. Les exigences sont arrêtées comme base de réalisation ; les contrôles juridiques, fiscaux, techniques et contractuels nécessitant des preuves externes ne sont pas certifiés. Distinguer le gel du besoin et la recette de son implémentation.

## Objet et limites
Plateforme autonome pour une seule association ou CSA algérien, multisections, disciplines et groupes. Aide à la gestion quotidienne et aux missions statutaires. Vitrine publique personnalisable et espaces individuels, famille, opérationnels et administratifs. Vente, distribution, assistance et licences via serveur indépendant dans le même dépôt. Exclusion ligues, fédérations, clubs professionnels. NASSIJ Connect facultatif reporté ; identifiants et contrats préparés, aucune fédération d'identité centrale obligatoire.

## Exigences de V1 et preuves
| Lot | Exigences et référence | Recette minimale |
| --- | --- | --- |
| 0 | Socle, contrats et profil : SOCLE-001, INSTALL-PROFIL-001, JURIDIQUE-001, DEPLOIEMENT-001 | Installation multi-profils, isolation, diagnostic prérequis, règles versionnées |
| 1 | Identité et accès : RBAC-001, FAMILLE-001, SECURITE-001 | Comptes nominatifs, permissions négatives, fin mandat, transfert famille et dette individuelle |
| 2 | Gouvernance : ADMIN-GOUV-001, WORKFLOW-001 | AG/exécutif, quorum et PV selon profil, échéances, délégations, validation et passation |
| 3 | Sections, groupes, activités et inscriptions : GROUPES-001, INSCRIPTION-001 | Parcours football/culture/judo/omnisports, liste d'attente, renouvellement, changement historisé |
| 4 | Finance : FINANCE-001 | Partie double, budget, cotisations, paiements partiels, affectation subvention, rapprochement, clôture et audit |
| 5 | Communication : WEB-PUBLIC-001 | CMS, charte, publication par audience, inscription, FR/AR RTL, accès mobile et consentements médias |
| 6 | Commerce : COM-LICENCE-001, COMMERCIAL-002, LICENCE-SRV-001, ACTIVATION-001 | Achat confirmé, licence signée, téléchargement, renouvellement, migration, expiration avec export, panne centrale |
| 7 | Industrialisation et recette : SECURITE-001, DEPLOIEMENT-001 | Sauvegarde/restauration, migrations, cPanel et VPS, charge, sécurité, accessibilité, documentation et preuve |
 
Dépendances : lots 0 et 1 avant moteurs spécialisés, moteur workflow avant actes sensibles, identité/inscription avant finance, contrat licence et infrastructure dès socle ; serveur licence développé en parallèle logique avec les contrats partagés lorsque le code est autorisé. Aucun lot ne doit contourner les obligations juridiques même en démo ; données de recette fictives, cas juridiques clairement identifiés.

## Invariants
- Identité permanente par personne et NIN personnel vérifié comme référence prioritaire lorsque licite et disponible ; moteur commun des deux éditions, consentement et rapprochement contrôlés, aucune remontée au serveur de licences : [IDENTITE-001](IDENTITE-001.md) (D-IDENTITE-001).
- Données locales, aucune dépendance au portail central pour opérations autorisées par licence valide, pas de serveur externe payant supplémentaire obligatoire. Deux applications indépendantes ; mêmes contrats et un référentiel de versions.
- Configuration plutôt que forks : aucun cas particulier EGCSO ou MIHWAR codé en dur. Les moteurs transversaux sont réutilisés, aucun module incompatible avec le profil ne s'active. La licence commerciale n'ôte pas les contrôles réglementaires.
- Identité, adhésion, inscription, personne, représentant, payeur, créance, mandat et groupe distincts ; pas de perte d'historique.
- Données privées protégées, autorisations vérifiables et journalisation, sauvegarde/restauration, export et accès archives.
- Interface FR/AR RTL et mobile, cible WCAG 2.2 AA, OWASP ASVS niveau 2 ; tests CI unitaires, intégration, end-to-end, contrats, permissions et sécurité. Ni certification automatique ni fausse garantie.

## Exigence transverse — accessibilité économique et sobriété (D-ACCESS-001)

Concevoir et recetter les lots avec la cible mutualisée algérienne (objectif 1 cœur CPU, 1 Go RAM, 10 Go disque pour l'instance associative, sans promesse de capacité avant mesures). Distribution précompilée, pas de service tiers payant obligatoire, traitement par lots et export borné, gestion des médias et quotas. Les offres associatives gratuites compatibles sont une cible de qualification, non un prérequis ni une exclusivité de fournisseur. Les configurations supérieures utilisent le même logiciel et une migration sans perte. Qualifier H01–H13, dont localisation Algérie et charge/stockage/continuité, avant promesse commerciale. La sécurité, le droit et le socle statutaire priment sur le budget de ressources. Voir [DEPLOIEMENT-001](DEPLOIEMENT-001.md) et [principes directeurs](../03-PRINCIPES-DIRECTEURS.md).

## Matrice des éditions — D-OFFRE-003

[EDITIONS-001](EDITIONS-001.md) fixe le catalogue des exigences identifiées C/P/S/H, les limites commerciales et la recette par lot : Essentiel complète pour les associations de droit commun prises en charge ; Pro pour les CSA et associations demandant les extensions facultatives. La licence attribue l'édition, le profil réglementaire et les habilitations restent indépendants. Les extensions sont planifiées, non déclarées déjà livrées. Le contrat actuel de licence nécessite une évolution versionnée et auditée ; aucune limite commerciale ne doit neutraliser le socle ou une obligation applicable.

## Activation, domaine et acquisition définitive (D-OFFRE-006, D-ACTIVATION-001)

[ACTIVATION-001](ACTIVATION-001.md) fixe l'activation de toutes les éditions sur un seul domaine et une seule instance de production à la fois ; titre signé, bail opérationnel borné, renouvellement gratuit de l'autorisation, transfert/libération contrôlés, accès aux données préservé. Le titre Pro Achat définitif (250 000 DZD) concerne un exemplaire de la version acquise, sans échéance commerciale ni cession des droits d'auteur, à qualifier contractuellement avant vente. Le format de licence v2 sera adapté avec migration auditée ; lot 6 pour l'activation/portail complet, lot 7 pour la recette réelle. Aucun blocage instantané à distance promis pour un bail hors ligne valide. La politique commune des versions reste D-OFFRE-005.

## Hors V1
Connexion globale facultative NASSIJ Connect, annuaire central et synchronisation inter-instances, application mobile native non obligatoire, gestion ligues/fédérations produit futur séparé. Prestataires externes facultatifs et interchangeables, signature qualifiée intégrée si requise et service habilité.

## Conditions de passage au code et à la vente
- Cahier de conception adopté sous D-022, matrices détaillées des exigences versionnées et référentiels juridiques qualifiés pour les profils développés ; arbitrages externes suivis séparément. Autorisation du porteur de démarrer le code toujours requise.
- Recette sur environnement cPanel et VPS autorisé, données de test, rapport H01–H12. Ne déclarer aucun support réel avant résultats. Détails de pile à figer selon preuve.
- Avant mise en vente : validation juridique et comptable (textes consolidés, plan, taxes, contrats et données), statut vendeur, domaine et hébergement conformes, moyens de règlement, coûts et tarifs/SLA, conditions de support, contrôle sécurité et recette fonctionnelle. Sans preuves, aucune promesse de conformité exhaustive ni de compatibilité universelle.

## Extension V1.1

Les [cartes et contrôles](CARTES-001.md) suivent l’[issue #47](https://github.com/neo-rakk/NASSIJ/issues/47). Les qualifications V1 et V1.1 restent distinctes.
