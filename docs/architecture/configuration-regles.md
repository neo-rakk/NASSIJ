# Administration des règles — première tranche

Statut : branche `config/administration-regles`, dépendante du lot 3. Audit indépendant attendu. Mise en œuvre partielle de [CONFIG-REGLES-001](../cdc/CONFIG-REGLES-001.md), sur le moteur de gouvernance existant.

## Parcours

1. `/governance/rules` : règles en vigueur, source et article, état de qualification, limites publiées, versions.
2. Une personne habilitée (`governance.manage`) propose une valeur, avec motif, date d'effet et résolution adoptée par l'assemblée dont le procès-verbal est approuvé.
3. Une autre personne habilitée approuve ou refuse.
4. L'opérateur applique la proposition approuvée (commande locale `rule.apply`, comme `framework.record`). Décision, preuves, limites et version de base sont revérifiées ; une nouvelle version du référentiel est créée et les actes en attente sont à réexaminer.

## Paramètres couverts

Préavis ordinaire et extraordinaire, quorum, procurations, délai de seconde convocation, durée de mandat et nombre de sièges.

## Choix et limites

- L'application reste locale : le tableau de CONFIG-REGLES-001 demande que l'opérateur exécute après preuve.
- La majorité requise pour modifier des statuts n'est pas qualifiée : l'application exige une résolution adoptée par l'assemblée, sans affirmer que sa majorité suffit.
- L'application ne compare pas le texte de la résolution à la valeur proposée : c'est le rôle de la personne qui approuve, qui voit les deux.
- Restent à faire : versions des statuts et annexes, paramètres métier (M) et préférences (C), valeurs hors gouvernance.
