# GROUPES-001 — Gestion dynamique des groupes d'adhérents

Statut : besoin validé (D-015), spécification à consolider.
Sources : discussion avec le porteur du projet, 25 décembre 2026 ; INSTALL-PROFIL-001 et INSCRIPTION-001.

## Exigences exprimées

- Gérer des groupes d'adhérents en complément des différentes activités.
- Adapter l'organisation aux disciplines et au profil choisi à l'installation : ex. CSA football avec groupes U17/U18, CSA judo ou aïkido par grade.
- Permettre de créer/configurer les groupes durant l'installation.
- Permettre aux responsables habilités d'ajouter, modifier et supprimer des groupes pendant l'exploitation.

## Modèle proposé

- Association/club, section, discipline, activité, catégorie/critère de classement et groupe opérationnel : notions distinctes ; relations configurables selon le profil.
- Un critère peut porter sur l'âge, le grade, le niveau, la pratique, un créneau ou une autre dimension appropriée. Plusieurs critères peuvent être combinés si nécessaire.
- Une catégorie peut compter plusieurs groupes (ex. U17 A et U17 B). Un groupe peut réunir plusieurs grades si les règles et besoins le permettent.
- Configuration possible : nom, code, description, section/discipline ou périmètre, catégories/conditions, période ou saison, capacité, responsable et encadrants, créneaux et statut.
- Les modèles d'installation doivent être adaptables, non obligatoires hors exigences réglementaires validées. Les catégories et grades illustratifs ne constituent pas un règlement sportif officiel.
- Un adhérent peut appartenir à plusieurs groupes compatibles (disciplines, ateliers ou périodes). Prévenir les doublons et conflits d'affectation selon les règles à définir.
- Affectations manuelles ou assistées par critères à étudier ; conserver date de début, fin, motif et historique des changements. Une promotion/changement de catégorie ne modifie pas l'identité ni les anciennes présences ou inscriptions.
- Gestion du cycle de vie : créer, renommer, reconfigurer, transférer des membres, archiver/désactiver, supprimer si aucune dépendance. Suppression d'un groupe avec historique : retrait opérationnel par archivage proposé afin de ne pas perdre les données ; modalités à valider.
- Utilisations transversales : planning, présences, convocations, communications ciblées, encadrement, affectation lors d'inscriptions, reporting. Tarifs ou cotisations par groupe seulement si configurés et justifiés, sans doublonner les paiements.

## Exemples illustratifs

| Structure/discipline | Critère de regroupement | Groupes possibles |
| --- | --- | --- |
| CSA football | Catégorie d'âge/saison | U17 A, U17 B, U18 |
| CSA judo/aïkido | Grade, niveau, âge ou créneau selon besoin | Débutants, groupe grades intermédiaires, avancés |
| Association culturelle | Niveau et activité | Théâtre débutants, théâtre avancés, musique groupe A |
| Association scientifique | Atelier ou progression | Robotique initiation, robotique avancée |

Aucune catégorie, tranche d'âge, nomenclature de grade ni progression réglementaire exacte n'est fixée par ces exemples.

## Recette proposée

- Créer les groupes initiaux dans un assistant d'installation pour deux profils distincts.
- Ajouter et modifier un groupe après mise en service sans changement de code ni perte historique.
- Affecter un adhérent à deux groupes compatibles, puis le transférer ; ne pas dupliquer son dossier et conserver les présences passées.
- Retirer un groupe utilisé sans effacer ses inscriptions, présences ou paiements historiques.
- Filtrer et adresser une communication/planning aux personnes autorisées du groupe concerné.

## Questions ouvertes

Règles de catégories d'âge et de saisons selon disciplines et sources, grades et organismes compétents, groupes transversaux, cumul/exclusivité, affectation automatique ou manuelle, liste d'attente, capacité, transferts/répartition, permissions, gestion de modifications rétroactives. Aucun code avant cadrage.

## Application de D-022

Les arbitrages fonctionnels de [REGLES-001](REGLES-001.md) complètent cette fiche et priment sur les propositions historiques incompatibles. Distinguer obligation juridique applicable, statut, standard et configuration. Les textes consolidés, cas limites, matrices granulaires et critères de recette restent à établir ; aucune décision de conception ne vaut certification.

## Contrôles d'affectation (N3-13)

Affectation directe, transfert et confirmation d'un dossier appliquent les mêmes contrôles.

| Groupe ou rôle | Condition |
| --- | --- |
| Ouvert aux externes (défaut) | Critères du groupe seulement ; aucune inscription publique imposée |
| Réservé aux adhérents | Adhésion en cours de la fiche affectée |
| Inscription confirmée obligatoire | Dossier confirmé de cette personne pour une campagne du groupe ; aucune dérogation |
| Encadrant | Pas les conditions d'entrée du groupe ; identification sans litige ouvert |
| Activité déjà autorisée | Conservée quand une règle est ajoutée ; un transfert est un nouvel acte contrôlé |

## Planification avancée — ED-026, tranche F1b

Le planning hebdomadaire simple (ED-021) reste commun. Le formulaire Pro propose une série à intervalle configurable ; le même moteur vérifie avant toute insertion les chevauchements du groupe, du lieu (comparaison du libellé enregistré) ou d'un encadrant affecté entre des séances non annulées. Les intervalles contigus ne sont pas des chevauchements. La série entière est refusée en cas de conflit ; aucun remplacement ou déplacement automatique. En Pro, les deux commandes de planification vérifient les conflits ; les nouvelles affectations et les transferts d'encadrants ne peuvent en introduire. Gratuit conserve le planning simple. Le contrôle ne corrige pas rétroactivement les conflits historiques ni ne garantit les disponibilités physiques. Le catalogue d'équipements/locaux, les disponibilités particulières, les substitutions et les récurrences complexes restent à réaliser sous ED-026.

## Catalogue sportif — ED-028, S1

Dans une installation CSA Pro, le responsable d'activités disposant du mandat global accède à la configuration sportive. Le catalogue distingue les disciplines candidates des disciplines effectivement rattachées à la déclaration du club ; seules ces dernières sont opérationnelles. Aucune catégorie d'âge, de grade ou de saison réglementaire n'est imposée par NASSIJ.

- Depuis Activités → Configuration sportive → Annuaire sportif, choisir disciplines, catégories, saisons, sections ou groupes/équipes. La recherche porte sur les libellés et codes et reste littérale (aucun caractère générique). La liste comporte au plus 50 résultats par page, avec navigation précédente/suivante.
- Dans un CSA omnisport, ouvrir « Parcourir cette discipline » puis sélectionner la vue souhaitée : le périmètre de discipline est conservé dans la recherche et la pagination ; retirer le filtre permet de revenir au club entier. Les sections/groupes non rattachés restent visibles dans l'annuaire général ; les liens de configuration sélectionnent le dossier ciblé plutôt que la liste initiale limitée. Dans un groupe ciblé, rechercher une catégorie par son code ou libellé permet d’atteindre également les catégories au-delà des 500 premières du formulaire.
- Pour chaque groupe ou équipe, y compris archivé, l'historique montre les décisions de classement : catégorie, saison, type, référence, compte auteur et date, dans l'ordre décroissant, sans réécriture des anciennes décisions. Les affectations et présences restent dans le moteur d'activités.
- L'API applique les mêmes restrictions que l'interface : mandat global actif, installation CSA ; les données et décisions restent consultables après expiration de licence, mais les modifications requièrent ED-028 et une licence valide. Un utilisateur sans mandat ou une association ne peut contourner ces conditions par accès direct.

La recette logicielle du parcours omnisport est indépendante de la qualification de la déclaration, des règles sportives et des documents officiels d'une structure réelle (#86 Q06). Voir [ROADMAP](../../ROADMAP.md) et [EDITIONS-001](EDITIONS-001.md).
