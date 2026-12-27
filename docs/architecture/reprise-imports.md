# Reprise de l'existant — imports et ouvertures

Organisations déjà en activité : reprendre ce qui existe sans rien inventer. La gouvernance, la traçabilité des origines
et le centre de reprise relèvent du socle de reprise ; ce document couvre les fichiers importés et l'inventaire par
domaine. Données fictives en recette.

## Première tranche : vérification d'un fichier

Écran `/takeover/import` (français et arabe). La personne choisit un domaine relevant de ses fonctions, télécharge le
modèle (en-têtes seuls), dépose un fichier CSV ou `.xlsx`, puis lit les points relevés à l'écran ou en CSV.
**Rien n'est enregistré** : l'enregistrement fera l'objet d'une tranche suivante, sur le socle de reprise.

- Lecture sans dépendance nouvelle : UTF-8, Windows-1256 ou Windows-1252 ; séparateur `;`, `,` ou tabulation ; première
  feuille d'un classeur ; aucune formule évaluée ; `.xls` binaire refusé ; 2 Mo, 5000 lignes, 40 colonnes, contenu
  décompressé borné, DTD refusée.
- Dates en jour/mois/année ou ISO ; montants avec deux décimales au plus, sans séparateur de milliers ambigu.
- Contrôles : colonnes obligatoires, valeurs, doublons dans le fichier, comparaison avec l'existant (moteur d'identité,
  sections, grades, créances, plan de comptes) et équilibre des soldes d'ouverture.
- Droits : `people.manage` (adhérents), `activities.manage` (sections, grades), `finance.record` (créances, soldes,
  budgets), à l'échelle de l'organisation ; fonction commune aux deux éditions (ED-011) ; licence valide exigée.
- Le fichier n'est pas conservé et aucune de ses valeurs n'entre dans les journaux.

## Inventaire par domaine

| Domaine | Fichier vérifié | Moteur existant pour l'enregistrement | Ce qui manque |
| --- | --- | --- | --- |
| Adhérents et adhésions | oui | fiches, moteur d'admission unique | admission reprise à sa date réelle sans exiger un règlement postérieur, représentation des mineurs |
| Familles et représentants | non | demandes familiales avec décision | reprise d'un rattachement existant sans fabriquer une décision |
| Sections et groupes | oui | commandes d'activités | — |
| Activités et séances | non | commandes d'activités | saisie manuelle seulement |
| Grades et qualifications | oui (grades) | enregistrement avec autorité et date réelle | qualifications |
| Créances non réglées | oui | créances et écritures | écriture d'ouverture sans produit ni encaissement, validée à deux |
| Dettes envers des tiers | par solde de compte | écriture d'ouverture validée à deux | registre détaillé des dettes (absent) |
| Soldes comptables d'ouverture | oui | écriture manuelle `opening`, validée à deux | — |
| Budgets | oui | proposition puis approbation | — |
| Patrimoine et inventaire | non | **aucun** | registre à concevoir |
| Documents et archives | non | pièces rattachées à un dossier ou une dépense | registre documentaire général (absent) |
| Échéances et obligations | non | échéancier de gouvernance | reprise des obligations en retard à leur date d'origine |

Le numéro d'identification national n'est pas importé : il suit sa propre déclaration avec consentement.
