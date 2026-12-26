# Rapport consolidé après audit

26 décembre 2026. Destiné à l'audit indépendant. Sommet de pile : `socle/editions-activation` (PR #10), qui contient les PR #5, #7, #8 et #9. **Rien n'est fusionné dans `main`, rien n'est déployé, aucune donnée réelle, aucune vente.** Aucun des correctifs ci-dessous n'a encore reçu d'audit indépendant.

## État initial

`main` en `f832223` (lot 1). PR #5 (lot 2) ouverte avec N2-15, QJ-01 puis N2-16 à traiter ; lots 3, 4 et configuration développés en partie, avec les anomalies N3, NC et N4 ; ni éditions, ni activation, ni serveur commercial.

## Tableau de suivi

| Identifiant | Origine | Objet | Priorité | Solution et tests | Commit | PR | Statut | Réserve principale |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N2-15, QJ-01 | audit lot 2 | mandats différés, citation du décret 15-74 | P1 | [consolidation lot 2](lot-2-consolidation.md) | `c374638` | #5 | En attente d'audit | qualification juridique |
| N2-16 | audit lot 2 | autorité sur chaque organe au réexamen | P1 | [audit et synchronisation](lot-2-audit-synchronisation.md) | `4bfe780` | #5 | En attente d'audit | aucune fusion sans accord |
| Offres | mandat P2 | Gratuit et Pro | P2 | [rapport licences](rapport-licences.md) | `35ebef6` | #10 | En attente d'audit | fonctions Pro à raccorder |
| Licences | mandat P3 | activation, bail, portail, éditeur, distributions, assistance | P3 | [rapport licences](rapport-licences.md) | `35ebef6` à `3a11d97` | #10 | En attente d'audit | production fermée |
| N3-01, N3-02, N3-03 | audit lot 3 | doublons, critères de groupe, mineurs | P4 | [rapport activités](lot-3-consolidation.md) | `1702226`, `a64e6fc` | #7 | En attente d'audit | majorité à confirmer ; pas de rapprochement arabe et latin |
| N3-05 | audit lot 3 | pièces | P4 | idem | idem | #7 | Développé en partie | aucun antivirus réel essayé |
| N3-04 | audit lot 3 | inscription et paiement | P4 | [rapport finance](lot-4-consolidation.md) | `9db9626` | #9 | En attente d'audit | dossier annulé avec créance : alerte seulement |
| NC-01, NC-02 | audit configuration | entrée en vigueur différée, hiérarchie et interfaces | P5 | [rapport configuration](rapport-configuration.md) | `01ee589` | #8 | En attente d'audit | aucun rappel à échéance |
| N4-01, N4-02, N4-03 | audit finance | conflits d'intérêts, fonds affectés, écritures manuelles | P6 | [rapport finance](lot-4-consolidation.md) | `9db9626` | #9 | En attente d'audit | tiers sans fiche détecté au nom identique seulement |
| N4-04 | audit finance | cycles de créances | P6 | idem | `9db9626`, `eacba33` | #9 | Développé en partie | états officiels et fiscalité absents |
| Ressources | mandat §10 | mesures pour l'hébergement visé | P7 | [mesures](mesures-ressources.md) | `40ed07e` | #10 | Testé hors cPanel | Node.js non annoncé par l'offre visée |

## Décisions d'architecture

[Registre](../06-DECISIONS.md) : D-037 (N2-16), D-038 à D-040 puis D-041 à D-043 (licences et activités), D-050 à D-053 (configuration), D-060 à D-064 (finance), D-070 à D-072 (bail, distributions, espace éditeur). D-070 est une décision du porteur.

## Serveur de licences et matrice Gratuit / Pro

Application distincte, base et clés séparées, aucune donnée d'adhérent. Recette seulement : la production reste fermée. Contrat de bail v3 ; bail de 7 jours (1 à 30) renouvelé toutes les 24 heures. Gratuit (0 DZD, un an renouvelable) : fonctions communes, associations. Pro (35 000 DZD par an, ou 250 000 DZD permanent non mis en vente) : obligatoire pour les CSA. Matrice par fonction : [EDITIONS-001](../cdc/EDITIONS-001.md) ; activation : [ADR-006](ADR-006-activation-baux.md).

## Migrations

Instance : jusqu'à `018` (`012` et `013` lot 3 et règles, `014` finance, `015` activités, `016` configuration, `017` contrôles financiers, `018` éditions). Serveur de licences : `001` à `005`. Toutes additives, avec contrôle d'empreinte. La `015` a été complétée avant toute fusion : une base de recette ayant appliqué son ancienne version doit être recréée. `014` et `017` sont des numéros distincts appliqués dans l'ordre des noms.

## Vérifications au sommet de pile

Après la dernière fusion montante : typecheck, lint, knip, build, `npm audit` (0 vulnérabilité), contrôle des documents, 26 tests unitaires et de contrat, 46 tests d'intégration sur MariaDB et Chromium (français et arabe). Ressources remesurées au même point : 97 Mo au repos, 211 Mo au maximum, aucun échec à 50 requêtes simultanées, sauvegarde et restauration de 83 tables en moins d'une seconde. La CI et GitGuardian sont à lire sur chaque PR.

Non couvert : endurance, volume d'une association réelle, cPanel et Passenger, restauration des fichiers privés en intégration continue.

## Anomalies trouvées en route

Celles de chaque chantier sont dans son rapport. Pour le serveur de licences : activation impossible sur MariaDB (requête de fin de bail), remplacement d'un titre par celui d'un autre titulaire après changement de domaine, reprise de domaine avec une autre clé, erreurs internes à 50 requêtes simultanées. Toutes corrigées et couvertes par un test ou une mesure.

## Auto-audit

- Les travaux ont été menés par plusieurs fils en parallèle : les règles de doublons (lot 3) et de conflits d'intérêts (finance) se rejoignent et méritent une relecture croisée.
- Les traductions arabes n'ont eu aucune relecture humaine.
- Un tiers peut bloquer un compte éditeur un quart d'heure en multipliant les essais.
- Une copie de la base et de la clé gardée hors ligne fonctionne jusqu'à la fin de son bail.
- Les commits `931282e` et `ffcd691` du lot 2, antérieurs à la consigne, portent encore une mention d'IA. L'historique n'a pas été réécrit. Le proxy GitHub ajoute aussi un pied de page aux descriptions de PR.

## Réserves juridiques

Majorité civile à 19 ans, plan de comptes, fiscalité, format des reçus, compétences statutaires en matière d'avoir et de budget, conditions de vente, loi 18-05 et domaine transactionnel : à qualifier par un professionnel. Aucune conformité n'est affirmée.

## Décisions attendues du porteur

1. Versions auxquelles un achat définitif donne droit.
2. Détention de la clé de continuité, condition de publication, et levée ou non de la liaison au domaine.
3. Hébergeur : réponse écrite de Hostarts sur Node.js 22 et MariaDB.

## Restant

Clés et cérémonie de production, double authentification et notifications des clients, paiement en ligne, essai cPanel réel, scénarios A01 à A12, fonctions Pro, états comptables officiels, cosignature CSA, notifications, relecture arabe.

## Ordre de fusion recommandé

#5, puis #7, #8, #9, #10, chacune après audit et accord du porteur, sans écraser les commits (les branches suivantes en dépendent).

## Commits

| Commit | Objet |
| --- | --- |
| `8a42fba` | feat: réaliser le lot 2 gouvernance associative |
| `931282e` | fix: imposer les règles d'attribution, de convocation et de preuve de la gouvernance (N2-04 à N2-09) |
| `ffcd691` | test: couvrir les anomalies N2-04 à N2-09 et documenter la consolidation du lot 2 |
| `150a071` | fix: suspendre tous les droits liés à une fonction, compléter les réceptions et exiger les preuves avant exécution |
| `c3186c1` | fix: réexaminer les preuves et les habilitations à la prise d'effet d'un mandat |
| `224d159` | fix: rejouer les contrôles d'attribution à la prise d'effet et migrer les mandats différés (N2-13, N2-14) |
| `c374638` | fix(gouvernance): neutraliser les mandats différés commencés sans vérification (N2-15) et corriger la citation du décret 15-74 (QJ-01) |
| `688676b` | feat(activites): ajouter le lot 3, organisation, activités et inscriptions |
| `a31cfe3` | feat(gouvernance): proposer et appliquer les paramètres statutaires |
| `66c0543` | feat(finance): créances, règlements rapprochés, dépenses et partie double |
| `4bfe780` | fix(gouvernance): exiger l'autorité sur chaque organe concerné et l'absence d'intérêt pour réexaminer (N2-16) |
| `35ebef6` | feat(licences): éditions Gratuit/Pro, contrat v3 et activation par domaine |
| `1702226` | fix(activites): contrôler doublons, critères de groupe, mineurs et pièces (N3-01, 02, 03, 05) |
| `6fd2d59` | feat(licences): bail de 7 jours renouvelé chaque jour, libération vérifiée et continuité (D-070) |
| `7cbea37` | feat(licences): pages client du portail en français et en arabe |
| `01ee589` | feat(configuration): valider à échéance les règles programmées et ordonner la hiérarchie des règles (NC-01, NC-02) |
| `a64e6fc` | fix(activites): appliquer les doublons à toutes les règles de décision, vérifier catégorie, niveau et conditions, tracer les pièces (N3-01, 02, 03, 05) |
| `ee609cd` | docs(configuration): rapport du chantier NC-01 et NC-02 |
| `4d95116` | docs(lot-3): consolidation par anomalie, décisions D-041 à D-043 |
| `9db9626` | feat(finance): conflits d'intérêts, fonds en déficit, écritures manuelles, encaissement des inscriptions et cycles de créances |
| `943ec2d` | docs(configuration): noter la synchronisation du lot 3 |
| `40ed07e` | fix(socle): absorber 50 requêtes simultanées et documenter les mesures de ressources |
| `93f41e4` | build: déclarer taskset utilisé par la mesure de ressources |
| `b53ad77` | feat(licences): distributions signées et assistance du portail (D-071) |
| `eacba33` | test(finance): concurrence, montée depuis 016, reçu FR/AR ; rapport et décisions D-060 à D-064 |
| `3a11d97` | feat(licences): espace web éditeur avec double authentification (D-072) |
| `45f1b64` | docs: rapport du chantier licences et activation |
