# WORKFLOW-001 — Moteur transversal de demandes et validations

Statut : principe et réutilisation transversale validés par le porteur (D-019), le 25 décembre 2026. Spécification des circuits à consolider, aucun code.

## Objectif

Un seul moteur de gestion des demandes et décisions réutilisable par les modules métier, pour éviter les circuits codés en dur ou dupliqués. Il soutient les responsables dans leurs missions et permet le suivi des usagers. Les circuits correspondent au profil de l'association, aux statuts et fonctions disponibles ainsi qu'aux contraintes réglementaires applicables.

## Cas d'usage validés comme périmètre de conception

- Rattachements et mutations familiales (FAMILLE-001, approbation humaine obligatoire D-018).
- Changement de section ou de groupe.
- Modification de données d'identité.
- Radiation, suspension d'une activité.
- Changement de formule de cotisation.
- Demande d'attestation.
- Autres demandes pertinentes, selon module (notamment inscription, à articuler avec INSCRIPTION-001).

Les exemples ne fixent pas à eux seuls le décideur, la procédure, les délais ni les obligations légales de chaque cas. L'ajout d'autres cas se fait par cadrage fonctionnel, pas en attribuant d'office une validation humaine à toute opération.

## Proposition de fonctionnement

Catalogue des types de demandes : libellé, objet ciblé, demandeurs autorisés, données et pièces requises, règles d'éligibilité, périmètre, étapes, responsables par fonction et délégation valide, seuils ou conditions applicables, notifications, délais éventuels et conséquences de la décision. Versionner le paramétrage pour conserver le circuit applicable à la demande.

Cycle possible : brouillon → soumise → en instruction → complément demandé → soumise à nouveau → approuvée/refusée → exécutée ou échec d'exécution à traiter ; annulation selon droits, recours/réexamen à définir. Toutes les étapes ne sont pas obligatoires pour tous les types. Distinguer décision, effet et preuve d'application. Maintenir la demande si le traitement échoue, ne pas annoncer une mutation non réalisée. Une nouvelle demande ne contourne pas un refus ou une procédure en cours.

Demandeur : formulaire, pièces nécessaires, historique, statut, compléments, notifications appropriées. Responsable : boîte de demandes, périmètre autorisé, instruction, demande de complément, motif, décision dans les limites de ses compétences. Pour les étapes multiples, préciser ordre, approbateurs et règle d'achèvement (proposition, non exigence de double validation universelle).

## Contrôles et traçabilité

- Moteur central orchestre les étapes ; module métier conserve ses données et contrôles, revalide lors de l'application, prévient incohérences, duplications et conflits de concurrence.
- Ne jamais permettre au demandeur de s'octroyer lui-même des droits, ni contourner une approbation obligatoire par configuration/API. Pour D-018, aucune mutation familiale sans décision d'un responsable habilité.
- Accès par fonction, mandat/délégation valide et périmètre ; séparer validation d'une demande, décision statutaire collective, autorité parentale, signature légale et autorisation financière.
- Journal horodaté des actions, acteurs, décisions, motifs, version de circuit, changements d'état et preuve d'exécution ; minimisation/confidentialité des pièces. Notification ne signifie pas autorisation d'accès au dossier.
- Transfert de tâches si départ du responsable, relance/escalade selon règles, sans approbation implicite par expiration d'un délai. Les droits et mesures de protection immédiate sont traités selon le domaine, indépendamment du délai de traitement d'une demande.
- Si un circuit est modifié, préciser le sort des demandes en cours, sans réécriture rétroactive des décisions ; réexamen en procédure tracée.

## Recette proposée

Tester plusieurs profils et types : mutation familiale ; transfert de groupe ; demande d'attestation. Un usager soumet, un responsable compétent instruit, un responsable hors périmètre est refusé. Demande de complément, acceptation, refus, exécution unique et historisée, échec d'application visible, changement de responsable et préservation des demandes en cours. Vérifier que l'approbation familiale obligatoire n'est pas contournable et qu'aucun groupe ou famille non concerné n'est affecté.

## À préciser

Matrice types/acteurs/règles par profil, formulaires, délais, recours et notifications, délégations et incompatibilités, droits sur pièces, motifs, modèles documents, étapes multiples, automatiques autorisées ou interdites, traitement des erreurs, sécurité et tests d'acceptation. Aucun framework ni moteur technique choisi.

## Application de D-022

Les arbitrages fonctionnels de [REGLES-001](REGLES-001.md) complètent cette fiche et priment sur les propositions historiques incompatibles. Distinguer obligation juridique applicable, statut, standard et configuration. Les textes consolidés, cas limites, matrices granulaires et critères de recette restent à établir ; aucune décision de conception ne vaut certification.

## Premier circuit opérationnel

Le moteur v1 distingue la soumission, le complément, la décision et l’application. Il est utilisé pour les mutations familiales, avec revalidation des droits et du lien à la prise d’effet. Les autres usages restent dans leur lot de réalisation. Voir [le lot 1](../architecture/lot-1-identite.md).
