# Rapport après l'audit de la PR #7

26 décembre 2026. Complète le [rapport d'intégration](rapport-consolidation-integration.md). Données fictives. Rien n'est fusionné ni déployé.

## Têtes exactes

| PR | Base | Tête | CI |
| --- | --- | --- | --- |
| #7 | `main` | `902fa380ec284d44b788a90147b05dc7a194a257` | [verte](https://github.com/neo-rakk/NASSIJ/actions/runs/51992629936) |
| #8 | #7 | `4b28a1fbeb0f7ef66cee0f4ef0f5d4cbc132596b` | [verte](https://github.com/neo-rakk/NASSIJ/actions/runs/51994580991) |
| #9 | #8 | `2b3c5631b42be509fe151939dca6eb2ca6f94808` | [verte](https://github.com/neo-rakk/NASSIJ/actions/runs/51996784622) |
| #10 | #9 | `1e0c4fd03fcd6a5d9e86b55e7b376579674f5751` | [verte](https://github.com/neo-rakk/NASSIJ/actions/runs/51996784938) |

`main` reste à `0bbd243`. Les quatre PR sont en brouillon. #7 attend un nouvel audit et l'accord du porteur.

## N3-07 à N3-11 (PR #7)

Preuves : `tests/integration/identity-nin.ts` et `docs/architecture/lot-3-identite-nin.md` sur `lot-3/activites`, commit `902fa38`.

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
| Bases laissées par les suites de `main`, #7, #8, #9 et #10, montées jusqu'au sommet | 107 sur 107 |
| Valeurs des colonnes antérieures, table par table | aucune modifiée |
| Sauvegarde `mariadb-dump` puis restauration dans une base vide | 107 sur 107 identiques |

Les trois premiers contrôles et l'équivalence sont dans `tests/integration/upgrade-chain.test.ts` (PR #10, exécuté par la CI). La montée des bases et leur restauration ont été faites une fois, en local, avec un script non versionné. Les bases de `main`, #7, #8 et #9 viennent des têtes ci-dessus ou de commits que les synchronisations suivantes n'ont pas changés en schéma. Les fichiers privés ne sont pas couverts par ce dernier essai.

## Modifications d'intégration à relire

- `tests/identity-egress.test.ts` (#10) : le test interdisait toute connexion sortante. Il n'autorise plus que `activate.ts`, et vérifie que ce module n'accède à aucune donnée de personne.
- `activities/commands.ts` : imports réunis ; `docs/06-DECISIONS.md` et ROADMAP : sections réunies.

## Réserves

- `016` annule ou repasse en attente une règle statutaire enregistrée avec une date future. C'est voulu (D-050), mais une installation venant de `main` doit en être prévenue. Couvert par `configuration-migration.ts`, pas par les bases montées ci-dessus, qui n'ont montré aucun changement.
- La migration `019` a été complétée avant fusion : une base de recette qui avait l'ancienne version doit être recréée.
- Un litige de numéro bloque la confirmation et l'adhésion, pas la finance, la gouvernance ni une affectation directe à un groupe.
- Aucune base réelle, aucun cPanel, aucune qualification juridique.

## Documents

Issue #11 mise à jour et laissée ouverte. ROADMAP à jour sur les branches ; celle de `main` le sera avec la fusion de #7.
