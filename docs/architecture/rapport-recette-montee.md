# Rapport après l'audit de la PR #7

État antérieur à la fusion ; la [ROADMAP](../../ROADMAP.md), section 13, fait foi.

26 décembre 2026. Complète le [rapport d'intégration](rapport-consolidation-integration.md). Données fictives. Rien n'est fusionné ni déployé.

## Têtes exactes

| PR | Base | Tête | CI |
| --- | --- | --- | --- |
| #7 | `main` | `9716558a84b909f94accaf5ea19cf2c7803d041d` | verte |
| #8 | #7 | `31cc897469798551a436bbffc4d1a8c2e04fbf5a` | verte |
| #9 | #8 | `4dd85ee8924aa3e01821e61de80c116e941b106e` | verte |
| #10 | #9 | `7938315a64491b9afdf546d7dd0732f1311f1848` | verte |

`main` reste à `0bbd243`. Les quatre PR sont en brouillon et mergeables. #7 attend un nouvel audit et l'accord du porteur.

## N3-12 et N3-13 (PR #7, audit de `902fa38`)

| Anomalie | Correction |
| --- | --- |
| N3-12 moteur d'admission | `identity/admission.ts`, seul écrivain de `identity_membership`, pour l'acte enregistré et la confirmation de dossier |
| N3-13 affectation directe | un seul contrôle pour affectation, transfert et confirmation ; critère « inscription confirmée obligatoire » |

La finance (#9) y raccorde sa condition : à la confirmation, le règlement rapproché est relu, sans référence déclarée.

## À soumettre à l'audit

- **Gouvernance (lot 2, déjà dans `main`)** : le commit `31cc897` de #8 ne compte plus deux fois une personne (organe, quorum, vote, élection). Il modifie un moteur intégré, sans migration ni réouverture du lot 2, et n'est pas couvert par les audits précédents.
- Conséquence connue : un doublon confirmé apparu sur une réunion déjà ouverte bloque toute résolution, la liste étant figée.

## N3-07 à N3-11 (PR #7)

Preuves : `tests/integration/identity-nin.ts` et `docs/architecture/lot-3-identite-nin.md` sur `lot-3/activites`.

| Anomalie | Correction | Recette |
| --- | --- | --- |
| N3-07 version du consentement | accord lié à la version affichée, réacceptation après changement substantiel | finalité changée entre affichage et envoi |
| N3-08 retrait et bases | motifs distincts par personne, retrait possible sous licence invalide | accords multiples, base légale, retraits partiels |
| N3-09 majorité et représentation | code de suivi sans effet après majorité ou fin de représentation | majorité, retrait de représentation |
| N3-10 collision de numéro | confirmation et adhésion bloquées tant que le litige dure | titulaire erroné, conflit d'intérêts |
| N3-11 contradictions transitives | contrôle sur tout le groupe rapproché | chaînes et cycles |

## Recette des migrations

Ordre : `main` (`001` à `011`), #7 (`012`, `015`, `019`), #8 (`013`, `016`), #9 (`014`, `017`), #10 (`018`).

| Contrôle | Résultat |
| --- | --- |
| Numéro inférieur arrivant après un supérieur | accepté : le moteur applique tout fichier absent de l'historique |
| Interruption : chaque début de chaque migration `012` à `019` rejoué avant la reprise | réussi |
| Seconde exécution | aucune réapplication, historique et schéma inchangés |
| Équivalence avec une installation vierge au sommet (colonnes, index, contraintes) | identique ; l'ordre physique des colonnes n'est pas comparé |
| Bases laissées par les suites de `main`, #7, #8, #9 et #10, montées jusqu'au sommet | 107 sur 107 (rejoué sur les têtes ci-dessus) |
| Valeurs des colonnes antérieures, table par table | aucune modifiée |
| Sauvegarde `mariadb-dump` puis restauration dans une base vide | 107 sur 107 identiques |

Les trois premiers contrôles et l'équivalence sont dans `tests/integration/upgrade-chain.test.ts` (PR #10, exécuté par la CI). La montée des bases et leur restauration ont été faites une fois, en local, avec un script non versionné. Au sommet, 68 tests d'intégration sur 68 passent. Les fichiers privés ne sont pas couverts par ce dernier essai.

## Modifications d'intégration à relire

- `tests/identity-egress.test.ts` (#10) : le test interdisait toute connexion sortante. Il n'autorise plus que `activate.ts`, et vérifie que ce module n'accède à aucune donnée de personne.
- `activities/commands.ts` : imports réunis (deux fois) ; `docs/06-DECISIONS.md` et ROADMAP : sections réunies.

## Réserves

- `016` annule ou repasse en attente une règle statutaire enregistrée avec une date future. C'est voulu (D-050), mais une installation venant de `main` doit en être prévenue. Couvert par `configuration-migration.ts`, pas par les bases montées ci-dessus, qui n'ont montré aucun changement.
- La migration `019` a été complétée avant fusion : une base de recette qui avait l'ancienne version doit être recréée.
- En litige d'identité, les droits existants sont préservés et les nouveaux droits incohérents bloqués (décision du porteur) ; l'argent n'est pas arrêté (D-067).
- `membership.admit` hors dossier accepte encore une preuve de paiement déclarée.
- Aucune base réelle, aucun cPanel, aucune qualification juridique.

## Documents

Issue #11 mise à jour et laissée ouverte. ROADMAP à jour sur les branches ; celle de `main` le sera avec la fusion de #7.
