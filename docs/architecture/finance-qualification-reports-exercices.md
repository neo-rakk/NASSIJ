# ED-035 — Qualification des engagements et reports inter-exercices

## Constat et correction ciblée

Le contrôle d'autorisation dans `finance/spending.ts` sélectionnait l'exercice avec `UTC_DATE()`. Les autres opérations comptables emploient le jour civil de l'Algérie via `civilToday()`. Entre 23 h UTC et minuit UTC, les deux dates diffèrent : une autorisation le 1er janvier civil pouvait donc ignorer l'enveloppe de la nouvelle année.

Le correctif transmet le jour civil aux deux bornes de l'exercice. Aucun droit, montant, état, seuil, date de paiement ni historique n'est modifié. La recette d'intégration utilise une connexion MariaDB dédiée dont l'horloge SQL est temporairement fixée au 31 décembre 23:30 UTC, et le même instant pour le jour civil ; l'année suivante est applicable pour l'enveloppe approuvée. L'exercice n'est pas encore applicable une heure auparavant. La connexion est ensuite détruite. La règle existante (absence d'enveloppe correspondante ne bloque pas au titre de ce contrôle) n'est pas modifiée.

## Limite indépendante — affectation, engagement, report

Le modèle existant ne lie pas `finance_expense` approuvée à un exercice. Pour sélectionner l'enveloppe, le moteur utilise le jour d'autorisation et, pour l'utilisation de cette enveloppe, l'ensemble des dépenses approuvées non encore payées du compte/section et les dépenses payées pendant l'exercice. Les écritures de paiement sont datées de leur propre date, contrôlée par le moteur comptable. Une dépense autorisée à la fin d'un exercice et payée dans le suivant pose donc une question d'affectation et de contrôle des enveloppes, sans nécessairement constituer une erreur d'écriture.

Ne pas déduire une obligation juridique de cette observation technique. L'affectation initiale, le maintien ou le report d'un engagement, la révision de l'enveloppe et l'éventuelle nouvelle autorisation doivent être qualifiés à partir du référentiel applicable, des statuts, du mode budgétaire et de la décision de l'acteur compétent. Ne pas imposer silencieusement une nouvelle règle commune aux associations et CSA.

## Contrat proposé à qualifier (non implémenté)

- Identifier et conserver l'exercice et l'enveloppe de l'autorisation, identifiant de la décision, date, montant, compte, périmètre et fonds affecté ; préserver le lien vers les actes et preuves historiques.
- Établir explicitement les règles de report d'un engagement non payé au changement d'exercice ; conserver l'origine, la décision de report ou de régularisation, le lien vers l'enveloppe de destination lorsque le régime le prévoit. Un report n'est ni une nouvelle dépense ni un deuxième règlement.
- Distinguer réalisé comptable, paiement effectif, engagements autorisés non payés, engagements reportés et disponible budgétaire ; éviter doubles décomptes ou enveloppes omises. Un paiement ne contourne pas les contrôles d'autorisation dûment applicables.
- Traiter les données historiques dépourvues d'exercice d'autorisation par une procédure de régularisation tracée, sans inférer une preuve ou réécrire les écritures.

## Recette de qualification attendue

| Cas fictif | Invariant à démontrer | Question à qualifier |
|---|---|---|
| Autorisation et paiement dans le même exercice | Un engagement, un règlement, écritures exactes, pas de double décompte | Ventilation analytique applicable |
| Autorisation en N, non payée à clôture ; paiement en N+1 | Origine et éventuel report visibles, contrôle conforme au régime retenu, jamais de double paiement | Effet du report et enveloppe applicable, compétence |
| Enveloppe remplacée/révisée alors que des engagements existent | Historique initial conservé, engagements visibles et traçables | Règles de révision et de traitement de l'écart |
| Engagement associé à un financement affecté | Destination, disponibilité et justificatifs préservés | Conditions du financeur / décisions applicables |
| Reprise historique sans exercice d'autorisation | Pas de date ni preuve inventée ; régularisation habilitée | Données et preuve minimale disponibles |

La qualification métier et réglementaire de ces cas, puis les migrations et tests correspondants, restent ouverts avant pilote. Cette note ne déclare pas ED-035 achevée.
