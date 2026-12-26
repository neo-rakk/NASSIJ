# Feuille de route jusqu'à la V1 opérationnelle

26 décembre 2026. Les fondations (PR #5 à #10) sont intégrées ; le porteur autorise le développement en autonomie jusqu'à la V1 ([D-078](../06-DECISIONS.md)). L'état de `main` et le registre des anomalies sont dans la [ROADMAP](../../ROADMAP.md), section 13. Références : [CDC directeur](../cdc/CDC-DIRECTEUR.md), [stratégie de tests](../../TEST-STRATEGY.md), [ROADMAP](../../ROADMAP.md).

## 1. Règles communes à tous les chantiers

- Partir d'un commit identifié de `main`, sur une branche dédiée, avec une PR de taille raisonnable.
- Réutiliser les moteurs existants (identité, permissions, gouvernance, workflow, configuration, activités, finance, éditions). Aucun doublon local.
- Réserver chaque migration auprès du coordinateur avant de la créer. Prochains numéros libres : instance `022`, serveur de licences `008`.
- Chaque migration a un propriétaire, une dépendance, un test d'installation vierge, un test de mise à niveau, une reprise après interruption et une note d'exploitation.
- Une PR fusionne par commit de fusion quand la CI est verte, les tests pertinents passent et aucune anomalie P0 ou P1 n'est ouverte sur son périmètre. Les P2 et P3 vont au registre.
- Données fictives uniquement. Aucun service externe payant obligatoire.

## 2. Contrats transversaux à versionner

| Contrat | Propriétaire actuel | Consommateurs |
| --- | --- | --- |
| Identité et personnes | identité (intégré) | familles, activités, finance, documents |
| Permissions et périmètres | lot 1 | tous |
| Gouvernance et mandats | lot 2 | configuration, finance, documents |
| Workflow de décision | lots 1 et 2 | inscriptions, dépenses, documents |
| Configuration réglementaire | PR #8 | tous les moteurs paramétrables |
| Activités et inscriptions | PR #7 | finance, site public, communication |
| Finance | PR #9 | inscriptions, site public, rapports |
| Licences et éditions | PR #10 | tous les contrôles commerciaux |
| Documents | à créer (chantier C1) | inscriptions, finance, gouvernance |
| Communication | à créer (chantier C2) | gouvernance, finance, configuration, portail |

Un changement de contrat est annoncé au coordinateur, versionné et livré avant ses consommateurs.

## 3. Chantiers restants

### C1. Documents et pièces

- Objectif : un moteur unique pour les modèles, la numérotation, les pièces privées et leur conservation.
- Exigences : lot 5, SECURITE-001, INSCRIPTION-001, solde de N3-05 ; T15.
- Dépend de : identité et PR #7. Réutilise : permissions, workflow, audit.
- Branche : `lot-5/documents`. Migration d'instance à réserver.
- Acceptation : numéros uniques sous concurrence, droits de consultation contrôlés côté serveur, quotas et formats, conservation par catégorie avec purge, sauvegarde et restauration des fichiers.
- Tests : concurrence, accès croisés, restauration, fichiers refusés.
- Parallèle : oui, avec C3 et C4. S'intègre avant C2 et C5.
- Réserves : durées de conservation à qualifier, aucune signature électronique qualifiée, analyse antivirus sans service payant à éprouver sur l'hébergement.

### C2. Communication et notifications

- Objectif : notifications locales et SMTP avec file durable et preuve de transmission.
- Exigences : lot 5, ADMIN-GOUV-001, rappels de CONFIG-REGLES-001 ; T04, T15.
- Dépend de : C1 pour les pièces jointes. Réutilise : permissions, échéances de la configuration, audit.
- Branche : `lot-5/communication`. Migration d'instance à réserver.
- Acceptation : envoi idempotent, reprise après panne, aucune donnée sensible dans les journaux, fonctionnement sans tâche permanente (cron cPanel).
- Tests : reprise, doublons, refus de destinataire non autorisé.
- Parallèle : oui après le contrat documents. 
- Réserves : hébergement et transfert des données, consentement aux communications.

### C3. États comptables, fiscalité et signatures

- Objectif : solder N4-04 (états officiels, fiscalité versionnée, cosignature CSA, import de relevés).
- Exigences : FINANCE-001, lot 4 ; T11 à T14, T23.
- Dépend de : PR #9 et qualification comptable E02. Réutilise : finance, configuration, documents pour l'édition.
- Branche : `lot-4/etats`. Migration d'instance à réserver.
- Acceptation : états réconciliés avec la balance, taux et formats sourcés et datés, contrôle bloqué tant que la règle n'est pas qualifiée.
- Tests : clôture, correction, changement de taux, double signature.
- Parallèle : oui, avec C1 et C4.
- Réserves : plan de comptes, fiscalité et formats à valider par un professionnel.

### C4. Production du serveur commercial

- Objectif : terminer les clés de production, la succession de la clé de continuité, le paiement confirmé et l'exploitation du portail.
- Exigences : LICENCE-SRV-001, ACTIVATION-001, COMMERCIAL-002, lot 6 ; T17 à T19, T24.
- Dépend de : PR #10, décisions du porteur, E05 et E06. Réutilise : contrat de licence, portail existant.
- Branche : `lot-6/production`. Migration du serveur de licences à réserver.
- Acceptation : cérémonie de clés documentée et répétée, aucun droit émis sans paiement confirmé, distributions signées et retéléchargeables.
- Tests : webhook répété ou altéré, rotation de clé, panne centrale.
- Parallèle : oui, base et dépôt de clés séparés.
- Réserves : vendeur, commerce électronique (loi 18-05), prestataire de paiement, conditions de vente.

### C5. Site public et parcours en ligne

- Objectif : CMS configurable, publications par audience, parcours d'inscription et espace famille.
- Exigences : WEB-PUBLIC-001, INSCRIPTION-001, lot 5 ; T09, T15, T22.
- Dépend de : C1, C2, PR #7 et PR #9. Réutilise : inscriptions, créances, identité, permissions.
- Branche : `lot-5/site-public`. Migration d'instance à réserver.
- Acceptation : publication par habilitation, inscription payante jamais confirmée sur simple déclaration, FR et AR, mobile, WCAG 2.2 AA visé.
- Tests : accès public, médias de mineurs, parcours navigateur et accessibilité.
- Parallèle : partiel. S'intègre après C1 et C2.
- Réserves : droit à l'image, ANPDP, relecture arabe humaine.

### C6. Industrialisation et recette V1

- Objectif : qualifier une installation réelle et la mise à niveau.
- Exigences : DEPLOIEMENT-001, TEST-STRATEGY, lot 7 ; H01 à H12, T20 à T22, G3 et G4.
- Dépend de : C1 à C5 et d'un environnement réel autorisé (E04).
- Branche : `lot-7/recette-v1`. Aucune migration fonctionnelle.
- Acceptation : installation vierge et mise à niveau sur cPanel et VPS, sauvegarde et restauration base et fichiers, documentation d'exploitation, aucune anomalie bloquante non documentée.
- Tests : charge mesurée, sécurité, accessibilité, restauration.
- Parallèle : la préparation oui, la recette finale non.
- Réserves : hébergement et données exclusivement en Algérie, à prouver chez l'hébergeur.

## 4. Ordre et parallélisme

Les chantiers du mandat regroupent les précédents :

| Chantier du mandat | Contenu ci-dessus | Ordre |
| --- | --- | --- |
| A. Site public et communication | C2, C5 | après le contrat documents |
| B. Administration et exploitation | tableau de bord, espaces des responsables, tarifs, présences, calendriers, C1, C3 | immédiat |
| C. Espaces adhérents et familles | comptes, dossiers, paiements, parcours, majorité ; part « famille » de C5 | immédiat |
| D. Éditions, licences et distribution | C4, installateur, mise à jour, sauvegarde ; C6 | immédiat, recette finale en dernier |

Cible de qualification à mesurer pour l'édition gratuite : mutualisé de 1 cœur, 1 Go de mémoire, 10 Go de disque.

Audits indépendants aux jalons : `main` consolidé, fonctions essentielles opérationnelles, première V1 installable, avant commercialisation.

## 5. Décisions attendues du porteur

- Versions auxquelles un achat définitif donne droit.
- Détention et succession de la clé de continuité.
- Hébergeur algérien, avec confirmation écrite de Node.js 22 et MariaDB.
- Professionnels chargés des qualifications juridique, comptable et données personnelles (E01 à E03).
