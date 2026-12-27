# Reprise de l'existant — imports et ouvertures

Organisations déjà en activité : reprendre ce qui existe sans rien inventer. La gouvernance, la traçabilité des origines
et le centre de reprise relèvent du socle de reprise ; ce document couvre les fichiers importés et l'inventaire par
domaine. Données fictives en recette.

## Vérification d'un fichier

Écran `/takeover/import` (français et arabe). La personne choisit un domaine relevant de ses fonctions, télécharge le
modèle (en-têtes seuls), dépose un fichier CSV ou `.xlsx`, puis lit les points relevés à l'écran ou en CSV. La
vérification n'enregistre rien.

- Lecture sans dépendance nouvelle : UTF-8, Windows-1256 ou Windows-1252 ; séparateur `;`, `,` ou tabulation ; première
  feuille d'un classeur ; aucune formule évaluée ; `.xls` binaire refusé ; 2 Mo, 5000 lignes, 40 colonnes, contenu
  décompressé borné, DTD refusée.
- Dates en jour/mois/année ou ISO ; montants avec deux décimales au plus, sans séparateur de milliers ambigu.
- Contrôles : colonnes obligatoires, valeurs, doublons dans le fichier, comparaison avec l'existant (moteur d'identité,
  sections, grades, créances, plan de comptes) et équilibre des soldes d'ouverture.
- Droits : `people.manage` (adhérents), `activities.manage` (sections, grades), `finance.record` (créances, soldes,
  budgets), à l'échelle de l'organisation ; fonction commune aux deux éditions (ED-011) ; licence valide exigée.
- Le fichier n'est pas conservé et aucune de ses valeurs n'entre dans les journaux.

## Enregistrement

Le même fichier est déposé à nouveau (son empreinte doit concorder), avec sa provenance. Les contrôles sont rejoués dans
la transaction qui écrit : **tout le fichier est enregistré, ou rien**. Il faut une reprise déclarée
(organisation existante) et le droit d'enregistrement du registre de reprise. Chaque élément créé y est tracé
« déclaré », à vérifier par une autre personne.

| Fichier | Écrit | Ce qui n'est pas fait |
| --- | --- | --- |
| Adhérents | fiche, date de naissance, adhésion à sa date réelle | aucun règlement exigé ni inventé ; aucun droit donné au représentant nommé |
| Sections et groupes | section, groupe et saison | critères d'âge et de places à saisir ensuite |
| Grades | grade, date et autorité (clubs, ED-030) | |
| Qualifications | catégorie, niveau ou condition, avec son échéance | une qualification expirée n'est pas reprise |
| Créances | écriture créance contre compte d'ouverture, échéance d'origine | aucun produit ni encaissement ; aucune relance automatique |
| Soldes d'ouverture | une écriture `opening` **proposée** | validation par une seconde personne dans les finances |
| Budgets | lignes **proposées** sur l'exercice en cours | approbation par une seconde personne |
| Patrimoine | bien inventorié, date et valeur si elles sont établies | aucune écriture, aucun amortissement |
| Documents | pièce inscrite au registre avec son lieu de conservation | aucun fichier stocké, aucune durée de conservation |
| Dettes envers des tiers | créancier, objet, reste dû et échéance d'origine | aucune écriture, aucun paiement |
| Rattachements familiaux | déclaration au registre de reprise | aucun rattachement, aucun droit ouvert |

Une adhésion reprise n'est admise que pour une organisation existante et à une date antérieure ou égale à la mise en
exploitation : elle ne contourne pas la cotisation obligatoire des nouvelles admissions. Une fois le domaine
« adhésions » clos (terminé ou sans objet), le fichier qui contient une date d'adhésion est refusé en entier, avant toute
écriture.

## Opérations qui attendent la vérification

- La clôture d'un exercice attend que les domaines « soldes d'ouverture » et « créances » soient clos.
- Une créance reprise n'est pas relancée tant qu'une autre personne ne l'a pas vérifiée.

Une organisation nouvelle n'est pas concernée. Une organisation existante sans solde ni créance à reprendre déclare ces
domaines « sans objet ».

## Inventaire par domaine

| Domaine | Fichier vérifié | Moteur existant pour l'enregistrement | Ce qui manque |
| --- | --- | --- | --- |
| Adhérents et adhésions | oui | fiches, moteur d'admission unique | droits de représentation des mineurs à enregistrer séparément |
| Familles et représentants | oui (déclarations) | registre de reprise, puis demandes familiales avec décision | rattachement direct : décision du porteur attendue |
| Sections et groupes | oui | commandes d'activités | — |
| Activités et séances | non | commandes d'activités | saisie manuelle seulement |
| Grades et qualifications | oui | enregistrement avec autorité, date réelle et échéance | |
| Créances non réglées | oui | créances et écritures | — (vérification au registre de reprise) |
| Dettes envers des tiers | oui | registre des dettes, sans écriture | le solde vient de l'ouverture des comptes, le règlement des dépenses |
| Soldes comptables d'ouverture | oui | écriture manuelle `opening`, validée à deux | — |
| Budgets | oui | proposition puis approbation | — |
| Patrimoine et inventaire | oui | registre d'inventaire (ED-040), sans écriture comptable | prêts, entretien (ED-041) |
| Documents et archives | oui | registre de ce qui est conservé et où (ED-005) | dépôt des fichiers numérisés ; durées de conservation (non établies) |
| Échéances et obligations | non | échéancier de gouvernance | reprise des obligations en retard à leur date d'origine |

Le numéro d'identification national n'est pas importé : il suit sa propre déclaration avec consentement.
