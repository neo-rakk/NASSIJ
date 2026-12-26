# Lot 3 — Organisation, activités et inscriptions

Statut : développé sur la branche `lot-3/activites`, dépendante du lot 2 (PR #5). Audit indépendant attendu. Rien n'est qualifié pour la production par ce document.

## Ce qui est utilisable

| Parcours | Écran | Habilitation |
| --- | --- | --- |
| Offres ouvertes et dépôt d'un dossier avec pièces | `/inscriptions` | public |
| Suivi, réponse à une demande de complément, retrait, autre membre de la famille | `/inscriptions/suivi` | code de suivi |
| Sections, groupes, affectations, transferts, encadrants, archivage | `/activities` | `activities.manage` |
| Planning, annulation, présences | page du groupe | `activities.manage` ; présences aussi par l'encadrant du groupe |
| Campagnes : questions, pièces, capacité, âges, conditions | `/activities/offers` | `activities.manage` |
| Instruction : complément, acceptation, liste d'attente, refus, confirmation | `/activities/applications` | `registration.decide` ; l'adhésion demande aussi `membership.manage` |
| Grades (CSA seulement) | `/activities/grades` | `activities.manage` |
| Groupes, séances, présences et grades personnels ou représentés | `/activities/mine` | compte individuel |

Les habilitations sont attribuées par les mandats du lot 1 (commande locale `mandate.record`).

## Distinctions maintenues

Compte, dossier de personne, adhésion, demande d'inscription, affectation à un groupe, paiement et grade sont des objets séparés.

- Un dépôt ne crée ni personne, ni adhésion, ni compte.
- Une acceptation rattache le dossier à une personne. Elle n'affecte à aucun groupe.
- La confirmation affecte au groupe prévu. Pour une campagne d'adhésion, elle crée l'adhésion avec la référence de la décision saisie.
- Aucun paiement n'est demandé ni simulé. Quand l'offre prévoit des frais, ou pour l'adhésion à un CSA (JURIDIQUE-002, Q04-02 : cotisation), la confirmation exige la référence d'un justificatif **déclaré** par l'agent. Le lot finance devra le vérifier.
- Un examen de grade est une campagne ; le grade s'enregistre séparément avec l'autorité qui l'a attribué.

## Sécurité

- Code de suivi aléatoire de 128 bits, conservé sous forme d'empreinte, transmis seulement dans le corps des requêtes.
- Pièces : PDF, PNG ou JPEG reconnus à leur contenu, 2 Mo par fichier, 5 par envoi ; servies en téléchargement au seul agent d'instruction, avec trace de la consultation.
- Origine vérifiée, débit limité, champ piège, bornes de 30 dossiers par famille et 2 000 par campagne.
- Dernière place : décisions sérialisées par le verrou d'installation et celui de l'offre.
- Personne ne décide d'un dossier qui le concerne ou concerne une personne qu'il représente.

## Choix d'interprétation

1. Les pièces sont stockées dans MariaDB : une seule sauvegarde cohérente, aucun chemin de fichier exposé. À mesurer face à l'objectif Essentiel (10 Go).
2. L'âge est apprécié au jour du dépôt. Aucune tranche d'âge ou catégorie sportive n'est codée.
3. Une personne sans dossier d'inscription n'a pas de date de naissance connue : la limite d'âge d'un groupe ne s'applique alors pas à son affectation manuelle.
4. Une campagne publiée n'est pas modifiable ; on la ferme et on en crée une autre.
5. L'export d'identité contient les dossiers et l'empreinte des pièces, pas leur contenu. La restauration complète relève de la sauvegarde de la base.

## Limites et points à qualifier

- Données personnelles (loi 18-07 modifiée 25-11) : base légale, information, durée de conservation, effacement des dossiers refusés ou abandonnés, données de santé des certificats médicaux et formalités restent à qualifier. **Aucune purge n'existe** ; l'ouverture au public en production ne doit pas précéder cette qualification.
- Le représentant d'une personne mineure est déclaré, non vérifié.
- Le code de suivi perdu ne peut pas être récupéré ; aucun courriel n'est envoyé.
- Pas d'analyse antivirale des pièces.
- Pas d'annulation d'une inscription confirmée : l'affectation peut être terminée, les conséquences financières relèvent du lot 4.
- Le site public (contenu, actualités, présentation) relève du lot 5.

## Preuves

`tests/integration/activities.ts`, exécuté sur MariaDB pour un CSA et une association fictifs : droits refusés, concurrence sur la dernière place, pièces refusées, cloisonnement entre familles, archives, contrôle axe FR/AR à 360 px et dépôt réel par navigateur.
