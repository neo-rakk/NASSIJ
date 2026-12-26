# Rapport du chantier configuration (NC-01, NC-02)

26 décembre 2026. Branche `config/administration-regles` (PR #8, empilée sur le lot 3). Point de départ `4069539`. Commit de réalisation `01ee589` ; lot 3 synchronisé jusqu’à `4d95116`. Aucune fusion, aucun déploiement, données fictives.

| Identifiant | Solution | Tests | Commit | Statut |
| --- | --- | --- | --- | --- |
| NC-01 entrée en vigueur différée | État « programmée », validation humaine à échéance avec réexamen complet, `framework.record` sans date future, migration 016 | `governance-consolidation.ts` (date non atteinte, droits, limites, approbation caduque, concurrence, référentiel réécrit, décision remplacée ou invalidée), `configuration-migration.ts` | `01ee589` | Réalisé en recette, audit attendu |
| NC-02 hiérarchie et interfaces | Six niveaux ordonnés, page `/configuration` FR/AR, API, quotas configurables, niveaux imposés verrouillés côté serveur | `governance-consolidation.ts` (refus, bornes, concurrence, axe et 360 px FR/AR) | `01ee589` | Réalisé en recette, audit attendu |

| Suite : échéances et alertes | `/governance/agenda` FR/AR et API, alerte dans l'espace de responsable, délais réglables sans nouvelle migration | `agenda.test.ts`, `governance-consolidation.ts` (droits, lecture sans effet, axe et 360 px) | branche à jour | Réalisé en recette, audit attendu |
| Suite : historique réglementaire | `/governance/history` FR/AR et API : versions, publication, limites, décision citée, valeurs changées | mêmes fichiers | branche à jour | Réalisé en recette, audit attendu |

Détail des règles : [administration des règles](configuration-regles.md). Décisions D-050 à D-055.

## Contrôles locaux

Typecheck, lint, knip, docs:check, audit des dépendances (0 vulnérabilité), 22 tests unitaires et de contrat, 22 tests d'intégration sur MariaDB et Chromium. La CI et GitGuardian sont à lire sur la PR.

## Réserves

- La majorité civile à 19 ans reste à confirmer par une relecture juridique.
- Aucune valeur votée en assemblée autre que les paramètres statutaires n'est lue par cette version.
- Les limites publiées sont listées sur `/configuration` avec leurs identifiants techniques ; leur libellé traduit n'existe que sur `/governance/rules`.
- Les rappels ne sont visibles que dans l'application : ni courriel ni notification.
- L'historique compare les paramètres statutaires ; les autres changements d'un référentiel sont seulement signalés.
- Les traductions arabes et les écrans n'ont pas eu de relecture humaine.
- Une restauration des paramètres depuis l'export n'est pas fournie (CFG-09 partiel).

## Changement d'un moteur du lot 2 à vérifier : une personne n'est jamais comptée deux fois

Décision du porteur (26 décembre 2026). Le lot 3 (N3-12, N3-13) refuse déjà une convocation ou un vote quand deux votants peuvent être la même personne, et un nouveau mandat pendant un litige d'identité. Ce commit isolé, sans migration, couvre le reste avec les mêmes définitions (doublon confirmé, ou numéro partagé non départagé ; un simple homonyme n'est pas concerné) :

- quorum enregistré à la clôture et décompte affiché : une personne compte une fois ;
- élection et désignation : deux dossiers d'une personne ne sont pas deux candidats ;
- sièges et mandats consécutifs : les dossiers confirmés d'une personne sont comptés ensemble ;
- nul ne s'attribue ni ne désigne une fonction par un second dossier (tout dossier rapproché, comme pour l'ajout d'un membre).

Aucun membre ni mandat existant n'est modifié.

Limites à vérifier :

- doublon confirmé en réunion ouverte ou après : traitement D-056 (`governance/recount.ts`), sans migration ;
- le dossier de preuve (`dossier.ts`) garde un décompte par dossier pour ne pas invalider les preuves déjà approuvées ;
- les sièges, les mandats consécutifs et la désignation par un titulaire n'ont pas de test d'intégration propre pour ce cas.

Registre P2/P3 de ce traitement :

| Niveau | Contexte et conséquence | Traitement prévu |
| --- | --- | --- |
| P2 | Le réexamen `resolution.recount` n'a pas d'écran : seul l'opérateur l'enregistre, comme le réexamen des preuves | Écran d'administration avec les réexamens |
| P2 | Un mandat déjà créé sur une décision suspendue reste en place ; il est visible par l'alerte mais n'est pas signalé sur sa fiche | Signalement sur la fiche du mandat |
| P3 | L'alerte du tableau recalcule chaque décision adoptée à la lecture | Mémoriser les doublons si le volume l'exige |

