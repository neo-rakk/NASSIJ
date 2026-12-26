# REGLES-001 — Règle 0 et arbitrages de conception

Date : 25 décembre 2026. Statut : base fonctionnelle retenue par application de D-022 ; aucun code, aucune certification. En cas de contradiction, le texte applicable et les statuts licites priment. Les règles ci-dessous sont des défauts métier, sauf obligation explicitement référencée. Sources : [cadre juridique](../04-CADRE-JURIDIQUE.md), fiches liées. Les détails granulaires et les preuves restent à produire.

## Réponses aux 19 travaux de cadrage

| Domaine | Arbitrage de base | Preuve/détail restant |
| --- | --- | --- |
| 1. Droit et profils | Droit algérien versionné ; association de droit commun par portée territoriale (communale, wilaya, inter-wilayas, nationale), objet(s) distinct(s), CSA unisport/omnisports et régimes particuliers qualifiés. Pas de ligues, fédérations, clubs professionnels. | État consolidé des textes, régimes particuliers, habilitations et territorialité. |
| 2. Matrice d'installation | Identité légale, récépissé/agrément selon cas, siège, statuts, organe, mandats, sections, activités, groupes, finances, charte, comptes. Contrôler la configuration avant exploitation ; profil non qualifié indisponible. | Matrice profil × exigence × source × preuve, exceptions et changements. |
| 3. Licence et offres | D-OFFRE-004 : Essentiel gratuit 12 mois renouvelable ; Pro Annuel 35 000 DZD/12 mois ; Pro Achat définitif 250 000 DZD en paiement unique pour la version acquise, sous réserve de qualification. Logiciel seul, sans prestation périphérique incluse ; une entité/instance de prod et un domaine canonique à la fois, test non productif séparé, transfert autorisé selon [ACTIVATION-001](ACTIVATION-001.md). | Contrats, fiscalité, durée à vie, versions maintenues, statut vendeur. |
| 4. Serveur de licences | Deux applications, mêmes contrat/API/versionnement et tests ; portail transactionnel conforme D-023, licence signée vérifiable localement, téléchargement sécurisé, confirmation paiement idempotente. | Hébergeur/domaine, prestataire, tests compatibilité et sécurité. |
| 5. Accompagnement | Tableau par mandat avec missions, procédures guidées, échéances, modèles et preuves ; dossier de passation, tâches, alertes et aide référencée. | Scénarios de bénévoles et validation juridique des procédures. |
| 6. Gouvernance | AG et exécutif selon statuts ; CSA suit statut-type applicable. Président, SG, trésorier et autres fonctions statutaires, commissions ; mandat/délégation/permission séparés, vote, quorum, PV, dépôt et suivi. | ADMIN-GOUV-001, effectifs/délais exacts, matrices, validité des signatures et votes. |
| 7. Sections | Une seule entité, une comptabilité consolidée ; section = périmètre opérationnel et analytique, budget délégué sous autorité statutaire, responsables et délégations datés. CSA omnisports au moins 2 sections sportives ; création/suppression statutaire lorsque requise. | Statuts propres, seuils et autorisations, transition de profil. |
| 8. Groupes | Critères âge, niveau, grade, genre si pertinent, saison ou horaires ; plusieurs groupes compatibles ; historique des affectations, capacité et liste d'attente, groupes archivés s'ils ont un historique. | Règles d'éligibilité et de changement propres à discipline et saison. |
| 9. Adhérents/familles | Personne, compte, adhésion, représentation, payeur et dette distincts ; responsable autorisé gère membres liés, pas de sanctions croisées pour impayés ; transfert sur dossier et validation habilitée. | Preuve de représentation, contestation, passage majorité et durée de conservation. |
| 10. Campagnes et inscriptions | Formulaires et pièces par profil/activité ; stages, formations, renouvellement, passage de grade, événements selon objet/compétence. Brouillon → soumis → contrôle → complément/acceptation/refus → inscription selon éligibilité et paiement éventuellement exigible. | Pièces obligatoires/légitimes, capacité, règles sportives, remboursements. |
| 11. Finance | FINANCE-001 : partie double, journal, pièces, budget, rapprochement, créances individualisées, restrictions de fonds, séparation des rôles, contrôle CAC et états ; espèces uniquement si règle applicable satisfaite. | Plan de comptes, textes fiscaux, espèces, pièces et états à vérifier. |
| 12. Activités et documents | Calendrier, sessions, présences, parcours, encadrants, équipements/lieux nécessaires, attestations versionnées, communication ciblée ; droit d'accès par membre/groupe/section. | Modèles et exigences spécifiques, autorisations, sécurité des données. |
| 13. CMS | Charte complète configurable, logo/couleurs/polices/layout par thèmes et blocs sûrs, navigation, pages, actualités, médias, brouillon/validation/publication, public ou audience autorisée ; formulaire accessible et FR/AR RTL. | WCAG 2.2 AA cible, droits éditoriaux, consentements médias. |
| 14. Sécurité/déploiement | SECURITE-001 : isolation, contrôle d'accès côté serveur, MFA dirigeants, minimisation, sauvegardes chiffrées, restauration, mises à jour et tests ; cPanel, VPS, serveur propre. | Contraintes de l'hébergeur, ANPDP, tests sécurité et reprise. |
| 15. Workflows | Un moteur, états, versions, acteurs, compétences/délégations, preuves, échéances, audit, relecture et exécution idempotente ; aucun contournement légal ni auto-approbation sensible. | Matrice type × profil × acteur × état × preuve ; scénarios de conflits et de concurrence. |
| 16. Socle | Moteurs communs SOCLE-001 ; responsabilités et contrats explicites, modularité sans duplication et sans dépendance payante obligatoire. | Modèle conceptuel, dépendances, tests multi-profils, compatibilité. |
| 17. V1 | Installation/profils validés, gouvernance, membres/familles, sections/groupes, activités/inscriptions, finance/comptabilité, CMS, moteur documentaire/notifications/audit, sécurité/exploitation, serveur licence. | Critères de recette par module ; pas de réduction des obligations légales avec une formule. |
| 18. CDC directeur | Document directeur, fiches stables, règles/obligations traçables, matrices, décisions, tests et feuille de route. | Consolider les exigences détaillées sans contradictions. |
| 19. Stratégie | Même produit paramétrable ; monolithe modulaire envisagé par application plutôt que microservices contraignants sur mutualisé ; API et contrats versionnés ; migrations, CI, tests installation/recette, dépendances maîtrisées. | Pile précise après test cPanel, plan technique et autorisation du code. |

## Invariants complémentaires

- Identité stable : pas de dossier recréé lors d'un changement de groupe, section, famille, saison ou mandat. Distinguer cotisation statutaire, frais d'activité et dons ; ne pas assimiler une adhésion payée à un droit de vote automatique.
- Les obligations légales et l'accès aux archives/export ne sont pas une option premium. Paramétrer la tarification selon services/volume/assistance, pas la possibilité d'être conforme.
- Les paiements peuvent être partiels, échelonnés, groupés ou faits par tiers ; allocation par créance et membre, reliquat explicite. Une remise/exonération doit être autorisée et justifiée. Aucun paiement présumé sur un retour navigateur.
- Contester une décision, faire compléter le dossier et historiser la décision selon compétence. Tracer les changements d'état et conserver la preuve ; aucune auto-approbation pour actes exigeant séparation ou autorité distincte.
- Le changement de famille ne modifie pas rétroactivement les dettes ni la représentation légale. Un responsable de l'association instruit les preuves mais ne tranche pas un conflit de garde judiciaire. Accès contestés restreints et traitement confidentiel.
- Site public : actualités, agenda et activités éligibles publiques ; documents et médias privés selon audience. Prévisualisation, publications datées, inscriptions séparées des articles et droit à l'image. Pas d'injection de scripts personnalisés non fiables.
- NASSIJ Connect reste un horizon facultatif (identifiants locaux stables, interfaces futures, aucun transfert de dossiers aujourd'hui). Gestion de ligues et fédérations hors périmètre.
- Aucun modèle, taux, plafond, délai ou régime d'une structure de test ne devient une loi ou une règle commune ; jeux de test distincts : association culturelle, sociale, CSA football, CSA arts martiaux, CSA omnisports.

## Critères de gel et preuve

Matrice Règle → référence officielle/version → profil et statut → exigence → configuration autorisée → acteur → validation → test → preuve. Classer : obligation vérifiée, règle statutaire, standard, configuration, incertitude à lever. Aucune activation d'une règle juridique incertaine ni promesse de conformité d'un profil non validé. Validation compétente et revue documentaire avant le développement des contrôles concernés, recette avant livraison. Tarifs, contraintes commerciales, infrastructure et formalités réelles ne peuvent être déduits de standards. Voir feuille de route.

## Mise à jour D-024

Le [CDC-DIRECTEUR](CDC-DIRECTEUR.md) consolide l'ensemble. D-024 fixe les six spécifications de base et laisse les preuves externes distinctes.
