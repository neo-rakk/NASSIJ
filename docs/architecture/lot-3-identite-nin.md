# Lot 3 — Identité, numéro national et consentement (D-IDENTITE-001, N3-06, N3-05)

26 décembre 2026, branche `lot-3/activites` (PR #7). Données fictives. Aucun audit indépendant ni qualification juridique : rien n'est ouvert en production. Référence : [IDENTITE-001](../cdc/IDENTITE-001.md), décisions D-044 à D-049. Un audit indépendant de `f4155f0` a relevé N3-07 à N3-11, corrigés ci-dessous ; les corrections n'ont pas encore été réauditées.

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

## Anomalies de l'audit (N3-07 à N3-11)

| Anomalie | Correction | Recette (`auditScenarios`, `tests/integration/identity-nin.ts`) |
| --- | --- | --- |
| N3-07 version du consentement | Formulaires publics et connectés liés à la version affichée (`NIN_POLICY_CHANGED`) ; changement substantiel ou rédactionnel ; nouvel accord `nin.consent` ; historique version, finalités, texte, date, auteur | Finalité changée entre l'ouverture et l'envoi, rédactionnel, substantiel, réacceptation |
| N3-08 retrait et bases | Un motif par ligne, avec sa base et sa personne ; retrait par accord, demandeur et représentant séparés ; suppression seulement sans autre motif ; opération journalisée | Accords multiples, retrait partiel, passage à une base légale, licence invalide, obligation seule |
| N3-09 majorité et représentation | Code de suivi sans effet après la majorité ou la fin d'une représentation ; représentation revérifiée avant confirmation ; accord à confirmer par la personne majeure | Majorité, retrait de représentation, revérification |
| N3-10 collision non vérifiée | Confirmation et adhésion refusées (`NIN_COLLISION_UNRESOLVED`) ; contester libère le numéro ; conflit d'intérêts étendu au titulaire | Déclaré identique, titulaire erroné, référence sans effet, décideur concerné |
| N3-11 contradictions transitives | Contrôle sur tout le groupe au rapprochement, à la vérification et avant confirmation | Chaîne, cycle, contradiction, deux numéros vérifiés |

Étapes d'un dossier avec numéro : demande provisoire, instruction, détection d'un numéro déjà porté, vérification sur pièce, résolution (conclusion sur la paire et correction ou retrait du numéro contesté), confirmation.

Finalités possibles, sous réserve de qualification : identification fiable, prévention des doublons, sécurisation des inscriptions, continuité des dossiers, conflits d'intérêts. Aucune finalité commerciale, publicitaire ou centralisée n'est configurable. L'accord de la personne et l'hébergement en Algérie ne dispensent pas des formalités auprès de l'ANPDP.

## N3-12, N3-13 et litiges (audit de `902fa38`)

| Point | Correction | Tests (`tests/integration/admission.ts`) |
| --- | --- | --- |
| N3-12 moteur d'admission | `identity/admission.ts`, seul écrivain de `identity_membership`, utilisé par l'acte enregistré et la confirmation | Déjà adhérent, autre fiche, chaîne de doublons, homonymes, renouvellement, admissions concurrentes, mineur, soi-même, familles |
| N3-13 affectations | Un seul contrôle pour affectation, transfert et confirmation ; nouveau critère « inscription confirmée obligatoire » | Externe, refus et dérogation sans effet, encadrant, parcours confirmé, transfert, activité conservée |
| Litige d'identité | Blocage des seuls nouveaux droits ([IDENTITE-001](../cdc/IDENTITE-001.md)) | Fonction, encadrement, compte en double, voix comptée deux fois |

Changements visibles : la vérification d'homonymie saisie à l'admission est supprimée (il faut un verdict « personnes distinctes ») ; l'admission enregistrée dans un club sportif demande le justificatif de cotisation ; les moteurs de gouvernance du lot 2 refusent un nouveau mandat en litige et une voix comptée deux fois (à vérifier, lot 2 non rouvert).

## Clés locales

- **Génération**, sur la machine de l'installation, hors du dépôt et de la base : `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Une clé par installation, placée dans `NASSIJ_NIN_KEYS`. Le chiffrement et l'index emploient deux sous-clés distinctes dérivées (HKDF) de cette clé.
- **Sauvegarde** : conserver une copie chiffrée des clés, avec leurs identifiants, séparée des sauvegardes de la base. Les vidages ne contiennent aucun numéro en clair ; leur propre chiffrement est à la charge de l'exploitant.
- **Restauration** : restaurer la base, puis les mêmes clés sous les mêmes identifiants, et lancer le diagnostic.
- **Rotation** : ajouter la nouvelle clé, la désigner active, lancer `nin.rotate`, vérifier par `nin.diagnose` qu'aucun numéro ne reste sous l'ancienne, puis la retirer. Garder l'ancienne tant qu'une sauvegarde à restaurer en dépend.
- **Clé manquante** : `nin.diagnose` (mode `identifiers` de `identity:operate`) nomme les identifiants absents et le nombre de numéros concernés, sans rien déchiffrer. Les nouvelles déclarations sont refusées.
- **Clé perdue** : les numéros scellés sont irrécupérables. Les fiches et dossiers restent ; les numéros concernés sont à retirer puis à déclarer et vérifier à nouveau, sous une nouvelle clé. Aucune commande de purge en masse n'existe.

## Majorité

19 ans révolus, article 40 du Code civil (ordonnance 75-58 modifiée), texte consolidé publié par le [Premier ministère](https://premier-ministre.gov.dz/fr/document/ordonnance-n0-75-58-portant-code-civil-modifiee-et-completee) et référencé par [WIPO Lex](https://www.wipo.int/wipolex/en/legislation/details/14774). Le texte officiel n'a pas été relu pour ce rapport : la relecture juridique doit le confirmer. Cette majorité est sans rapport avec les catégories sportives (définies par groupe) et ne traite pas les incapacités ou capacités particulières (interdiction, émancipation), que NASSIJ n'enregistre pas.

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
- Après un changement substantiel, le numéro reste traité sous l'ancien accord ; le nouveau texte ne s'applique qu'après réacceptation, et rien ne l'impose à la personne.
- La personne majeure sans compte s'adresse à la structure ; le code de suivi ne suffit plus.
- La finance et la gouvernance ne sont pas bloquées par un litige de numéro ; seules la confirmation d'inscription et l'adhésion le sont. Une affectation directe à un groupe par un responsable ne l'est pas.
- Le test d'absence de connexion sortante de l'instance devra être revu avec l'activation de licence.
- Les numéros d'un dossier refusé ou retiré restent chiffrés jusqu'à la purge complète du dossier ou au retrait de l'accord.
- La liste des identifications est limitée à 100 fiches, sans recherche.
- La sauvegarde n'est pas planifiée par NASSIJ : l'exploitant la programme et conserve les clés à part. Le test emploie l'outil standard, pas un service de sauvegarde.
- Aucun antivirus réel essayé.
- La consommation par la finance appartient au lot 4 (PR #9).
