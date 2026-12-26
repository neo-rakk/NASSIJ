# Rapport consolidé d'intégration

26 décembre 2026. Destiné au porteur et à l'audit indépendant. Données fictives, rien n'est déployé ni vendu.

## 1. État du dépôt

| Référence | Commit | CI |
| --- | --- | --- |
| `main` | `0bbd243fdab86316865dfd279de6c1da87692635` | [verte](https://github.com/neo-rakk/NASSIJ/actions/runs/51984233556) |
| Fusion PR #5 (lot 2) | `f14e057c6e2ee065df400d9078ca3bb59201c612` | [verte](https://github.com/neo-rakk/NASSIJ/actions/runs/51983271846) |
| Fusion PR #12 (ROADMAP) | `0bbd243` | idem `main` |

La PR #5 a été synchronisée avec `main` `3c74de5` (commit `cded6f5`). L'écart avec la tête auditée `4bfe780` ne portait que sur des documents. La branche `lot-2/gouvernance` est conservée. L'issue #4 reste à clore.

## 2. Têtes à auditer, dans l'ordre

| PR | Contenu | Base | Tête exacte | CI |
| --- | --- | --- | --- | --- |
| [#7](https://github.com/neo-rakk/NASSIJ/pull/7) | activités, inscriptions, moteur d'identité | `main` | `f4155f047eead08a14d0373d8bbbe9d5645220b4` | [verte](https://github.com/neo-rakk/NASSIJ/actions/runs/51987090792) |
| [#8](https://github.com/neo-rakk/NASSIJ/pull/8) | configuration, échéances | #7 | `6d230f1825d7c5d4095d25dd6bcd11e42254cbd8` | [verte](https://github.com/neo-rakk/NASSIJ/actions/runs/51988013361) |
| [#9](https://github.com/neo-rakk/NASSIJ/pull/9) | finance | #8 | `53b08ff6b9223955aa66c9a3ee778608d0c33c67` | [verte](https://github.com/neo-rakk/NASSIJ/actions/runs/51988013331) |
| [#10](https://github.com/neo-rakk/NASSIJ/pull/10) | éditions et licences | #9 | `05f9250de3079b8f82e8ad1e3ef72eac5b42c5f3` | [verte](https://github.com/neo-rakk/NASSIJ/actions/runs/51988633314) |

Aucune n'est fusionnée. Après chaque fusion, la suivante sera reciblée sur `main`, resynchronisée et revérifiée.

Recette locale au sommet de la pile (avant le dernier commit, documentaire) : typecheck, lint, knip, documents, 32 tests unitaires et 65 tests d'intégration MariaDB et navigateur.

## 3. Modifications d'intégration à relire en priorité

Personne d'autre ne les a relues.

- `activities/commands.ts`, `activities/http.ts`, `activities/public.ts` : réunion des imports et des types entre lots 3, configuration, finance et éditions.
- `identity/context.ts` : `requireFeature` refuse désormais toute fonction optionnelle à un contexte obtenu sans licence (cas de la purge et de la conservation).
- `identity/archive.ts`, `view.ts` : union des exports et des messages.
- `tests/integration/database.test.ts` : listes de migrations et scénarios réunis.
- `b8ae318` sur `lot-3/activites` contient des marqueurs de conflit dans ROADMAP.md, corrigés par `ee185ee`. L'historique n'est pas réécrit.

## 4. Anomalies

| Anomalie | Chantier | État |
| --- | --- | --- |
| N2-01 à N2-16, QJ-01 | lot 2 | intégrées ; qualification juridique ouverte |
| N3-01, N3-06, D-IDENTITE-001 | #7 | développé et testé, à auditer |
| Purge bloquée par une licence échue (trouvée à l'intégration) | #7 | corrigée et testée, à auditer |
| N3-02, N3-03 | #7 | corrigées, à auditer |
| N3-05 | #7 | partielle : antivirus réel non essayé, durées à qualifier |
| NC-01, NC-02 | #8 | développées, à auditer ; rappels visibles dans l'application seulement, CFG-09 partiel |
| N3-04, N4-01 à N4-03 | #9 | corrigées, à auditer |
| Deux règles d'intéressés (trouvée à l'intégration) | #9 | unifiées dans `interestSet`, à auditer |
| N4-04 | #9 | partielle : états officiels, fiscalité |
| NL-01 à NL-06 | #10 | développées, à auditer |

Les lignes NC et NL de ROADMAP.md sur les branches sont en retard sur ce tableau.

## 5. Dépendances et migrations

`main` ← #7 ← #8 ← #9 ← #10. Contrats partagés : voir la [feuille de route V1](feuille-de-route-v1.md).

| Base | Dans `main` | Dans les PR | Prochain numéro libre |
| --- | --- | --- | --- |
| Instance | `001` à `011` | #7 : `012`, `015`, `019` ; #8 : `013`, `016` ; #9 : `014`, `017` ; #10 : `018` | `020` |
| Serveur de licences | `001` | #10 : `002` à `007` | `008` |

L'ordre des numéros ne suit pas l'ordre de fusion : `015` et `019` arrivent avec #7, avant `013`, `014`, `016` à `018`. Les migrations sont appliquées une par une selon leur nom et la montée est testée en recette. Aucune base réelle n'existe.

## 6. Organisation et suite

Un fil par PR (identité, configuration, finance, licences) et un fil d'intégration, seul à synchroniser et fusionner. Plan jusqu'à la V1 : [feuille de route](feuille-de-route-v1.md). Le tag `nassij-foundations-consolidated` n'est pas créé.

## 7. Documentation

Décisions D-037 à D-076, D-IDENTITE-001, rapports par chantier sur chaque branche. `main` porte ROADMAP à jour du lot 2.

## 8. Réserves avant production

- Qualification juridique : majorité à 19 ans, ANPDP et loi 18-07, comptabilité, fiscalité, commerce électronique, conditions de vente.
- Hébergement en Algérie et compatibilité cPanel non qualifiés.
- Clés de production, clé de continuité, courriels et paiement réels absents.
- Traductions arabes et écrans sans relecture humaine.
- Les commits `931282e` et `ffcd691`, désormais dans `main`, portent une ancienne mention d'IA. Les descriptions de PR reçoivent un pied automatique ajouté par l'accès GitHub.

## 9. Décisions attendues du porteur

- Détenteur de la clé de continuité, condition de publication et levée ou non du domaine.
- Accès après échéance ; double authentification client obligatoire ou non ; adresse d'expédition.
- Confirmation du choix D-074 sur les versions d'un achat définitif.
- Hébergeur : réponse écrite sur Node.js 22 et MariaDB.
