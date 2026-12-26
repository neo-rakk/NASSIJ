# Administration des règles

Statut : branche `config/administration-regles`, dépendante du lot 3. Audit indépendant attendu. Mise en œuvre partielle de [CONFIG-REGLES-001](../cdc/CONFIG-REGLES-001.md), sur le moteur de gouvernance existant.

## Parcours

1. `/governance/rules` : règles en vigueur, source et article, état de qualification, limites publiées, versions.
2. Une personne habilitée (`governance.manage`) propose une valeur, avec motif, date d'effet et résolution adoptée par l'assemblée dont le procès-verbal est approuvé.
3. Une autre personne habilitée approuve ou refuse.
4. L'opérateur applique la proposition approuvée (commande locale `rule.apply`). Date du jour : nouvelle version du référentiel. Date future : la proposition est seulement **programmée**.
5. À la date d'effet ou après, rien ne change tant qu'une personne habilitée, autre que l'auteur de la proposition, n'a pas validé l'entrée en vigueur (`rule.take-effect`, à l'écran ou en local). `rule.cancel` clôt une proposition non entrée en vigueur.

## Réexamen à l'entrée en vigueur (NC-01)

| Contrôle | Refus |
| --- | --- |
| Date atteinte | `RULE_NOT_DUE` |
| Résolution d'assemblée toujours adoptée, procès-verbal approuvé, preuves inchangées, non invalidée | `DECISION_REQUIRED` et refus de preuve existants |
| Décision issue d'un mandat non vérifié non réexaminée | `DEPENDENCY_REVIEW_REQUIRED` |
| Approbateur toujours habilité (`governance.manage`) | `APPROVAL_LAPSED` |
| Aucune décision plus récente sur le même paramètre | `DECISION_SUPERSEDED` |
| Statuts non réenregistrés, valeur de départ toujours en vigueur | `GOVERNANCE_REVIEW_REQUIRED` |
| Limites publiées, qualification et contexte réglementaire du jour | refus existants |

La version créée prend effet le jour de la validation, sans rétroactivité. `framework.record` refuse une date future. La migration 016 remet en attente les versions que le code antérieur avait enregistrées en avance.

## Hiérarchie (NC-02)

`/configuration` présente, du plus fort au plus faible : loi impérative, réglementation publiée, libertés statutaires, décisions d'assemblée, administration ordinaire, technique. Les deux premiers niveaux et le dernier sont en lecture seule, y compris par l'API (`CONFIGURATION_LOCKED`). Un paramètre statutaire est refusé ici (`DECISION_REQUIRED`). L'administration ordinaire (`activities.manage`) règle les quotas de pièces jointes par foyer (10 à 200 Mo) et pour l'installation (sous le plafond `NASSIJ_DOCUMENT_QUOTA_MB` de l'opérateur) ; chaque changement est versionné, référencé, journalisé et exporté avec les archives.

## Échéances, rappels et historique

`/governance/agenda` classe ce qui attend une personne : en retard, à traiter, bientôt, prévu. Sources : règles programmées ou sans décision, approbations non enregistrées ou dépassées, obligations, fins de mandat, prises d'effet à vérifier, procès-verbaux, actes à réexaminer, conditions de fonction. Chacun ne voit que ce que ses droits et sa fonction lui ouvrent. L'espace de responsable signale le nombre d'éléments à suivre.

Les rappels sont affichés à la consultation : aucun message n'est envoyé, aucune tâche de fond n'est requise et la lecture ne change rien. Les deux délais (rappel 30 jours, alerte 14 jours par défaut) sont une préférence réglable par `governance.manage` dans `/configuration` ; ils ne déplacent aucune échéance, et une date passée reste en retard.

`/governance/history` liste les versions du référentiel : dates d'effet et d'enregistrement, référence, profil et publication réglementaires, nombre de limites imposées, décision citée et valeurs changées.

## Paramètres couverts

Préavis ordinaire et extraordinaire, quorum, procurations, délai de seconde convocation, durée de mandat et nombre de sièges.

## Choix et limites

- L'enregistrement d'une proposition approuvée reste local (`rule.apply`) : CONFIG-REGLES-001 demande que l'opérateur exécute après preuve. La validation à la date d'effet est faite par l'organisation.
- La majorité requise pour modifier des statuts n'est pas qualifiée : l'application exige une résolution adoptée par l'assemblée, sans affirmer que sa majorité suffit.
- L'application ne compare pas le texte de la résolution à la valeur proposée : c'est le rôle de la personne qui approuve, qui voit les deux.
- Restent à faire : versions des statuts et annexes, préférences (C) comme la charte, envoi des rappels hors de l'application.
