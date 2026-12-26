# Lot 3 — Identité, numéro national et consentement (D-IDENTITE-001, N3-06, N3-05)

26 décembre 2026, branche `lot-3/activites` (PR #7). Données fictives. Aucun audit indépendant ni qualification juridique : rien n'est ouvert en production. Référence : [IDENTITE-001](../cdc/IDENTITE-001.md), décisions D-044 à D-047.

## Réalisé

| Exigence | Réalisation | Preuve (`tests/integration/identity-nin.ts`) |
| --- | --- | --- |
| 18 chiffres, zéros initiaux, déclaré puis vérifié | Texte, chiffres arabes acceptés, états absent, déclaré, en vérification, vérifié, contesté | Format, vérification par un tiers, ressaisie différente refusée |
| Représentant distinct | Champ séparé, conservé avec le dossier, jamais copié sur la fiche de l'enfant | Deux numéros identiques refusés |
| Unicité transactionnelle | Index HMAC unique, écritures sérialisées par le verrou d'installation | Deux déclarations simultanées du même numéro |
| Doublons et rattachement | Signalement à un tiers, `NIN_MATCH` à l'acceptation, aucune fusion | Réinscription sous une autre orthographe |
| Consentement | Acte distinct non précoché, finalité versionnée, date, auteur ; retrait en ligne et au suivi du dossier | Représentant exigé pour un mineur, retrait |
| Provisoire et régularisation | Registre des identifications, personnes majeures sans compte signalées | Refus sans clé ni finalité |
| Protection | AES-256-GCM lié à la fiche, masquage, aucune valeur dans journaux, export ou sauvegarde en clair | Recherche des numéros dans le journal, l'archive et le vidage SQL |
| Rotation des clés | `identity:operate`, mode `identifiers`, action `nin.rotate` | Unicité conservée après retrait de l'ancienne clé |
| N3-06 | Rapprochements transitifs (conclusions et collisions), contradiction refusée, `interestSet` partagé | Chaîne A = B = C |
| N3-05 | Catégorie par pièce, durée enregistrée par catégorie, purge des seules pièces échues ou de tout le dossier | `tests/integration/activities.ts` |
| Sauvegarde et restauration | `mariadb-dump --single-transaction --hex-blob`, restauration dans une base vide, à chaque exécution des tests | Empreintes des pièces et déchiffrement avec les seules clés locales |

Aucun numéro ne va au serveur de licences : le moteur n'a aucune dépendance au contrat de licence. Le retrait, la rotation, la règle de conservation et la purge restent possibles sans droit d'exploitation, avec les mêmes habilitations.

## Réglages

| Variable | Effet | Sans valeur |
| --- | --- | --- |
| `NASSIJ_NIN_KEYS` | Objet JSON `{"identifiant":"clé base64url de 32 octets"}` | Aucun numéro collecté |
| `NASSIJ_NIN_ACTIVE_KEY` | Identifiant de la clé d'écriture | Démarrage refusé si des clés sont fournies sans elle |

`NASSIJ_DOCUMENT_RETENTION_DAYS` n'existe plus. Migration d'instance `019-identity-nin.sql`, additive.

## Réserves

- Un numéro bien formé ne prouve ni son authenticité ni son titulaire. Aucun accès à un registre national.
- La base de la collecte, le texte de la finalité, les durées et les formalités de la loi 18-07 modifiée restent à qualifier par la structure et un juriste. Le chiffrement ne vaut pas conformité.
- Pas de parcours dédié de récupération : une collision se traite par la liste des doublons. Pas de fusion de fiches.
- Une nouvelle version de la finalité ne redemande pas l'accord déjà donné.
- Les numéros d'un dossier refusé ou retiré restent chiffrés jusqu'à la purge complète du dossier ou au retrait de l'accord.
- La liste des identifications est limitée à 100 fiches, sans recherche.
- La sauvegarde n'est pas planifiée par NASSIJ : l'exploitant la programme et conserve les clés à part. Le test emploie l'outil standard, pas un service de sauvegarde.
- Aucun antivirus réel essayé.
- La consommation par la finance appartient au lot 4 (PR #9).
