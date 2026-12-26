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
| Continuité à clé hors ligne, effet limité, commande de signature (D-073, NL-01/02) | P3 | unitaires, intégration | En attente d'audit | détention de la clé et procédure contractuelle à arrêter |
| Pages client FR/AR | P3 | navigateur, accessibilité | En attente d'audit | conditions de recette |
| Versions acquises et distributions dues (D-074, NL-03) | P3 | intégration | En attente d'audit | accès après échéance à confirmer |
| Contrôle unique des droits de la matrice (NL-04) | P3 | unitaires, intégration | En attente d'audit | aucune fonction Pro (P) encore livrée |
| Limitation des essais (D-075, NL-05) | P3 | intégration | En attente d'audit | appareil inconnu en attente pendant une attaque répartie |
| Comptes clients (D-076, NL-06) | P3 | navigateur, accessibilité | En attente d'audit | envoi réel de courriels non qualifié |
| Double authentification obligatoire des comptes clients, téléchargements après échéance, clé de continuité chiffrée (D-077) | P3 | navigateur, intégration, unitaires | En attente d'audit | Pro annuel échu : retéléchargement des versions obtenues à confirmer ; procédures de continuité à formaliser |
| Espace éditeur à double authentification (D-072) | P3 | navigateur, accessibilité | En attente d'audit | pas de rôles distincts ni de double validation |
| Distributions signées, assistance (D-071) | P3 | navigateur, intégration | En attente d'audit | aucun paquet réel |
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

Instance : `018`. Serveur de licences : `002` à `007`. Toutes additives.

- `35ebef6` feat(licences): éditions Gratuit/Pro, contrat v3 et activation par domaine
- `6fd2d59` feat(licences): bail de 7 jours renouvelé chaque jour, libération vérifiée et continuité (D-070)
- `7cbea37` feat(licences): pages client du portail en français et en arabe
- `40ed07e` fix(socle): absorber 50 requêtes simultanées et documenter les mesures de ressources
- `93f41e4` build: déclarer taskset utilisé par la mesure de ressources
- `b53ad77` feat(licences): distributions signées et assistance du portail (D-071)
- `3a11d97` feat(licences): espace web éditeur avec double authentification (D-072)
- `24df4bf` NL-01/02, `efc5d7c` NL-03, `835a039` NL-04, `ecf492f` NL-05, `cef7b20` NL-06

## Vérifications

Typecheck, lint, knip, build, `npm audit` (0 vulnérabilité), 29 tests unitaires, 65 tests d'intégration MariaDB et navigateur, contrôle des documents. La CI de GitHub se lit sur la PR #10.

## Auto-audit : points faibles

- Pendant une attaque répartie sur un compte, son titulaire sur un appareil inconnu attend un quart d'heure.
- La clé qui chiffre les seconds facteurs est celle de l'espace éditeur : la perdre ferme les comptes protégés.
- Les copies de la base et de la clé gardées hors ligne restent hors de portée d'un contrôle technique.
- Un seul paquet pour les deux éditions : la séparation repose sur le contrôle de licence côté serveur.
- Les conditions de vente sont une version de recette ; aucun prestataire de paiement.

## Restant

Clés et cérémonie de production (dont la clé de continuité), envoi réel de courriels, paiement en ligne, essai sur cPanel réel, scénarios A01 à A12 non tous couverts, fonctions Pro à développer.

## Registre P2/P3

Passe P0/P1 du 26 décembre 2026 (relecture du serveur de licences et du raccordement de l'instance, sans audit indépendant) : aucun P0 ni P1 relevé. Points à traiter avant ouverture de la production, qui reste fermée.

| Gravité | Point |
| --- | --- |
| P2 | Le serveur de licences ne déclare aucun relais de confiance : derrière un mandataire, toutes les connexions partagent une adresse et les limites d'essais peuvent bloquer des tiers. À régler avec l'hébergement. |
| P2 | La révocation d'un titre gratuit n'empêche pas le compte d'en commander un nouveau ; après expiration, l'ancien titre et le nouveau peuvent tous deux rester actifs. Règle à fixer par le porteur. |
| P2 | Une adresse non vérifiée permet à un tiers de créer le compte et d'y enrôler son second facteur ; le titulaire réel doit passer par un opérateur. |
| P2 | La confirmation du mot de passe en session (client et éditeur) n'est limitée que par la limite de débit de la route. |
| P3 | L'inscription révèle qu'une adresse a déjà un compte et n'est limitée que par adresse réseau. |
| P3 | Un Pro annuel échu ne reçoit pas le remplacement d'une version retirée qu'il avait obtenue. |
| P3 | Liste de confiance : la séparation des clés de continuité compare le texte des clés publiques, pas leur matériel. |

## Ordre de fusion recommandé

L'ordre d'intégration est tenu par le fil d'intégration ; #10 après audit indépendant et accord du porteur.
