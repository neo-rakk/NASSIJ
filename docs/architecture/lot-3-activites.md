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

## Contrôles ajoutés après audit (N3-01 à N3-05, 26 décembre 2026)

| Point | Règle appliquée côté serveur |
| --- | --- |
| N3-01 doublons | Nom normalisé (casse, accents, ordre, variantes arabes) et date de naissance. Un dossier qui ressemble à une fiche ou à un dossier déjà accepté, et une adhésion dont l'homonyme est déjà membre, exigent une vérification motivée. Le conflit d'intérêts est apprécié sur toutes les fiches semblables, y compris pour vérifier, refuser ou purger. Rien n'est fusionné. |
| N3-02 critères de groupe | Âge, grade, adhésion et capacité vérifiés. Sans date de naissance connue, un critère d'âge n'est jamais réputé rempli. La dérogation n'existe que si la structure a déclaré l'âge indicatif, avec motif tracé. |
| N3-03 mineurs | Majorité civile à 19 ans (code civil, art. 40 — à confirmer par la relecture juridique ; le code retenait 18 auparavant). Preuve de représentation et autorisation enregistrées avant acceptation. La représentation inscrite pendant la minorité cesse à la majorité ; la responsabilité de paiement reste distincte. |
| N3-04 lien avec la finance | Traité sur `lot-4/finance` : la confirmation exige un montant rapproché ([consolidation](lot-4-consolidation.md)). |
| N3-05 pièces | 2 Mo par fichier, 20 Mo par famille, 1 Go par installation (`NASSIJ_DOCUMENT_QUOTA_MB`) ; PDF à contenu actif refusés ; purge manuelle et motivée des dossiers refusés ou retirés, avec conservation de l'empreinte. |

Compléments et réserves détaillés dans la [consolidation du lot 3](lot-3-consolidation.md). Restent ouverts : fusion des doublons existants ; antivirus réel à installer et essayer (le refus des contenus actifs n'en est pas une analyse et ne lit pas les flux compressés) ; durées de conservation à fixer par la structure après qualification ; la sauvegarde et la restauration des pièces suivent celles de la base.

## Sécurité

- Code de suivi aléatoire de 128 bits, conservé sous forme d'empreinte, transmis seulement dans le corps des requêtes.
- Pièces : PDF, PNG ou JPEG reconnus à leur contenu, 2 Mo par fichier, 5 par envoi ; servies en téléchargement au seul agent d'instruction, avec trace de la consultation.
- Origine vérifiée, débit limité, champ piège, bornes de 30 dossiers par famille et 2 000 par campagne.
- Dernière place : décisions sérialisées par le verrou d'installation et celui de l'offre.
- Personne ne décide d'un dossier qui le concerne ou concerne une personne qu'il représente.

## Choix d'interprétation

1. Les pièces sont stockées dans MariaDB : une seule sauvegarde cohérente, aucun chemin de fichier exposé. À mesurer face à l'objectif Essentiel (10 Go).
2. L'âge est apprécié au jour du dépôt. Aucune tranche d'âge ou catégorie sportive n'est codée.
3. La date de naissance vient du dossier accepté ou d'un enregistrement motivé (`person.birth-date`).
4. Une campagne publiée n'est pas modifiable ; on la ferme et on en crée une autre.
5. L'export d'identité contient les dossiers et l'empreinte des pièces, pas leur contenu. La restauration complète relève de la sauvegarde de la base.

## Limites et points à qualifier

- Données personnelles (loi 18-07 modifiée 25-11) : base légale, information, durée de conservation, effacement des dossiers refusés ou abandonnés, données de santé des certificats médicaux et formalités restent à qualifier. **Aucune purge n'existe** ; l'ouverture au public en production ne doit pas précéder cette qualification.
- La preuve de représentation est une référence saisie par l'agent : sa valeur juridique reste à qualifier.
- Le code de suivi perdu ne peut pas être récupéré ; aucun courriel n'est envoyé.
- Aucune analyse antivirale sans commande configurée (voir N3-05).
- Pas d'annulation d'une inscription confirmée : l'affectation peut être terminée, les conséquences financières relèvent du lot 4.
- Le site public (contenu, actualités, présentation) relève du lot 5.

## Dossiers sportifs (ED-029)

Dans un CSA Pro, ouvrir **Activités → Configuration sportive → Dossiers sportifs**. Le responsable d’activités peut définir les justificatifs requis pour chaque discipline avec la référence de la décision applicable. Enregistrer l’affiliation, la licence sportive ou l’assurance déjà délivrée, avec l’organisme émetteur, la période de validité et la copie privée ou le lieu de conservation. La vérification revient à un autre responsable. La date civile d’Algérie détermine le statut affiché. Un renouvellement ajoute une nouvelle preuve et un retrait conserve l’historique.

Seules les personnes qui cumulent la gestion globale des activités et celle des personnes accèdent aux détails des justificatifs d’aptitude côté gestion. Conserver une preuve limitée à l’aptitude, sans diagnostic. Le sportif et ses représentants ou lecteurs autorisés retrouvent leurs preuves dans **Mes activités → Mes dossiers sportifs**. Le paiement ne confère aucun droit de consultation. Les pièces sont conservées en base et accessibles depuis le dossier sportif privé. L’export filtré restitue les métadonnées accessibles et l’historique, tandis que la sauvegarde de la base conserve les pièces pour la restauration.

L’expiration du bail suspend les mutations et conserve les lectures et exports autorisés. La validité réelle des documents et les règles de chaque discipline relèvent de la structure et de #86.

## Examens de grade (ED-030)

Créer la campagne d’examen dans les activités puis ouvrir **Grades → Examens de grade**. Choisir la discipline, le grade visé, la date de l’examen et les prérequis applicables. Renseigner l’autorité, la référence qui établit sa compétence et celle des conditions de passage. Les conditions restent disponibles dans l’historique et sont figées à partir du premier résultat.

Pour un candidat confirmé, consigner la réussite, l’échec ou l’absence avec le procès-verbal. Une réussite exige le grade préalable de la bonne discipline et les justificatifs requis, vérifiés et valides à la date de l’examen. Enregistrer ensuite le grade sur la décision distincte de l’autorité. En cas de correction, retirer d’abord le grade actif, puis le résultat, et consigner le résultat corrigé avec sa référence. Le registre conserve les grades externes déjà enregistrés. Les candidats et les lecteurs autorisés consultent les résultats depuis leur dossier sportif. La preuve de compétence réelle suit #86.

## Compétitions et déplacements (ED-031)

Le responsable du CSA ajoute la compétition au calendrier du club, choisit une discipline déclarée et inscrit les sportifs existants. NASSIJ vérifie les justificatifs requis par la structure pendant toute la période de compétition et détecte les doubles inscriptions et chevauchements pour un sportif. La liste se consulte et s’imprime depuis la compétition. Après la fin, consigner les résultats en mentionnant la preuve disponible. Une correction ajoute une version à l’historique.

Renseigner le point de départ, les horaires et le transport prévu. Pour une compétition à l’étranger, saisir les références des deux accords préalables avant de confirmer le déplacement et publier la convocation. La preuve de ces accords et les autres obligations restent à qualifier sur les dossiers réels. [Décret exécutif 15-74, annexe, article 4](https://www.joradp.dz/FTP/jo-francais/2015/F2015011.pdf)

La convocation est visible aux sportifs inscrits et aux personnes qui peuvent les représenter ou consulter leurs dossiers. Elle donne l’heure et le lieu de rendez-vous et des consignes FR/AR. Une nouvelle publication conserve la référence et le contenu de la précédente. L’annulation reste visible dans le calendrier et retire l’itinéraire et la convocation de l’espace personnel.

## Preuves

`tests/integration/activities.ts`, exécuté sur MariaDB pour un CSA et une association fictifs : droits refusés, concurrence sur la dernière place, pièces refusées, cloisonnement entre familles, archives, contrôle axe FR/AR à 360 px et dépôt réel par navigateur.
