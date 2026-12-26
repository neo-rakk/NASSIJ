# Rapport : licences, éditions et activation

26 décembre 2026. Branche `socle/editions-activation`, PR #10 (brouillon, dépend de #9). Données fictives, recette seulement. Rien n'est fusionné, déployé ni vendu.

## État initial

Licences v1 et v2 hors ligne, émises par une route de recette. Ni client, ni offre, ni activation par domaine, ni édition appliquée.

## Réalisé

| Élément | Priorité | Tests | Statut | Réserve |
| --- | --- | --- | --- | --- |
| N2-16 (autorité sur chaque organe au réexamen), PR #5 `4bfe780` | P1 | intégration | En attente d'audit | aucune fusion sans accord |
| Éditions Gratuit et Pro, contrat v3, contrôle serveur | P2 | unitaires, intégration | En attente d'audit | fonctions Pro à raccorder au moteur à leur livraison |
| Activation par domaine avec preuve HTTPS | P3 | intégration | En attente d'audit | preuve DNS non faite |
| Bail 7 jours, renouvellement quotidien, avis de révocation, libération vérifiée ou forcée (D-070) | P3 | unitaires, intégration | En attente d'audit | copie hors ligne valable jusqu'à la fin de son bail |
| Continuité des licences permanentes | P3 | unitaires | Développé | séquestre, condition et commande de signature à définir |
| Pages client FR/AR | P3 | navigateur, accessibilité | En attente d'audit | pas de double authentification client ni de courriels |
| Espace éditeur à double authentification (D-072) | P3 | navigateur, accessibilité | En attente d'audit | pas de rôles distincts ni de double validation |
| Distributions signées, assistance (D-071) | P3 | navigateur, intégration | En attente d'audit | aucun paquet réel ; droit aux versions à décider |
| Mesures de ressources | P10 | [mesures](mesures-ressources.md) | Testé hors cPanel | hébergement gratuit visé non qualifié |

## Gratuit et Pro

Gratuit (0 DZD, un an renouvelable) : fonctions communes, associations. Pro (35 000 DZD par an ; 250 000 DZD permanent, non mis en vente) : obligatoire pour les CSA. Détail par fonction : [EDITIONS-001](../cdc/EDITIONS-001.md).

## Anomalies trouvées et corrigées

| Anomalie | Preuve | Correction |
| --- | --- | --- |
| Fin de bail refusée par MariaDB, activation impossible | test d'activation | requête corrigée |
| Après un changement de domaine, le bail d'un autre titulaire remplaçait le titre | test d'activation | titulaire comparé au bail précédent |
| Reprise d'un domaine libéré possible avec une autre clé | test d'activation | limitée à la même clé |
| À 50 requêtes simultanées, erreurs internes | script de mesure | file SQL à 200, débordement en 503 |

## Migrations et commits

Instance : `018`. Serveur de licences : `002` à `005`. Toutes additives.

- `35ebef6` feat(licences): éditions Gratuit/Pro, contrat v3 et activation par domaine
- `6fd2d59` feat(licences): bail de 7 jours renouvelé chaque jour, libération vérifiée et continuité (D-070)
- `7cbea37` feat(licences): pages client du portail en français et en arabe
- `40ed07e` fix(socle): absorber 50 requêtes simultanées et documenter les mesures de ressources
- `93f41e4` build: déclarer taskset utilisé par la mesure de ressources
- `b53ad77` feat(licences): distributions signées et assistance du portail (D-071)
- `3a11d97` feat(licences): espace web éditeur avec double authentification (D-072)

## Vérifications

Typecheck, lint, knip, build, `npm audit` (0 vulnérabilité), 26 tests unitaires, 44 tests d'intégration MariaDB et navigateur, contrôle des documents. La CI de GitHub se lit sur la PR #10.

## Auto-audit : points faibles

- Le compteur d'essais de l'éditeur permet à un tiers de bloquer un compte un quart d'heure.
- Les copies de la base et de la clé gardées hors ligne restent hors de portée d'un contrôle technique.
- Un seul paquet pour les deux éditions : la séparation repose sur le contrôle de licence côté serveur.
- Les conditions de vente sont une version de recette ; aucun prestataire de paiement.

## Restant

Clés et cérémonie de production, double authentification et notifications des clients, paiement en ligne, essai sur cPanel réel, scénarios A01 à A12 non tous couverts, fonctions Pro à raccorder.

## Ordre de fusion recommandé

#5, puis #7, #8, #9, #10, chacune après audit et accord du porteur.
