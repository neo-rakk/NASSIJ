# Stratégie de tests, CI et recette — NASSIJ

Stratégie de référence. Le [workflow du lot 0](.github/workflows/lot-0.yml) applique le périmètre disponible. Les résultats et les portes restent suivis dans [ROADMAP](ROADMAP.md). Sources : [CDC directeur](docs/cdc/CDC-DIRECTEUR.md), [architecture](ARCHITECTURE.md), [RBAC](docs/cdc/RBAC-001.md), [règles](docs/cdc/REGLES-001.md), [déploiement](docs/cdc/DEPLOIEMENT-001.md).

## 1. Responsabilité et preuves

Une exigence porte un ID stable (fiche/section ou ID précis), source/condition d'applicabilité, module, test et résultat. Chaque PR de développement indique exigences couvertes, changements, risques, tests exécutés (commande/CI/lien), régression et limites. Un test ne peut prouver une interprétation légale non validée ; vérifier le texte et statut par professionnel, puis tester le comportement. Maintenir dans ROADMAP une preuve par lot. Les données réelles, secrets ou pièces mineurs sont interdits dans fixtures/CI.

### Deux axes de décision (D-133)

La recette logicielle inclut obligatoirement les tests statiques/unitaires/intégration/contrats/E2E pertinents, leur réussite et la CI verte sur code intégré : T, P ou N dans EDITIONS-001. Les simulations, MariaDB/Chromium, émulation HID, tests de migrations/sauvegardes et contrôles des paquets restent des preuves logicielles, pas des essais terrain. Les qualifications externes sont suivies séparément dans [#86](https://github.com/neo-rakk/NASSIJ/issues/86) et le [registre](docs/architecture/qualification-v1.md) : hébergements algériens réels, matériel, exercice métier, prestataires, validation légale et revue manuelle. Un Q ouvert ne déclasse pas T ; une lacune de tests automatisés empêche T. Toute anomalie terrain qui révèle un défaut du logiciel fait l'objet d'une correction et d'une recette de non-régression. Les portes juridiques, de sécurité, de collecte et de production restent impératives.

## 2. Pyramide et niveaux

| Niveau | Portée | Fréquence |
| --- | --- | --- |
| Statique | format, lint, typecheck, imports/dependances, secrets, dépendances vulnérables, liens docs, code inutilisé | PR |
| Unitaire | règles déterministes : état, éligibilité, prix, calculs exacts, droits, date/versions | PR |
| Intégration DB réelle | migrations, contraintes, transactions, permissions, écritures équilibrées, idempotence, concurrence, outbox | PR |
| Contrats | API, formats licence, signatures, compatibilité versions et artefacts ; pas de couplage base | PR |
| Parcours E2E | UI + API + DB, profils, workflows, finance, public/privé, offre/paiement licence | PR selon lots, complet release |
| Exploitation | installation propre, migration, sauvegarde/restauration et export, panne, mise à jour, cPanel/VPS | candidats release ; tests réels sur cibles |
| Sécurité et accessibilité | ASVS v5 niveau 2 cible, tests permissions négatifs, fichiers privés, sessions/MFA, FR/AR RTL et WCAG 2.2 AA cible | PR ciblée + revue release |
| Charge/robustesse | transactions concurrentes, files, limites, accès, mémoire, CPU, quotas ; mesures reproductibles | candidat release et régression ciblée |

Pas de seuil magique de couverture globale. Couverture utile par module, branches métier critiques et régressions, couverture diff et audit du code inutilisé. Un taux élevé ne suffit pas ; pas de tests fictifs, TODO masqués ou désactivation silencieuse. Outils de test et versions choisis au lot 0 selon stack et cPanel. Simulations explicitement étiquetées ; confirmation réelle seule pour intégration fournisseur et recette d'hébergement.

## 3. Profils de recette indépendants (fictifs)

| Jeu | Profil | Parcours distinctif |
| --- | --- | --- |
| P1 Culture | Association communale culturelle | atelier, adhésion, statuts propres, publication |
| P2 Social | Association de wilaya sociale | subvention affectée, bénévoles, droits spécifiques statutaires |
| P3 Football | CSA unisport | groupes U17/U18, sessions, saison, adhésion et présence |
| P4 Judo | CSA unisport | groupes par niveau/grade, demande d'évaluation, attribution distincte |
| P5 Omnisports | CSA omnisports | disciplines/sections, budgets analytiques, accès limités et consolidation |

Tester aussi portées inter-wilayas/nationale, profils non qualifiés refusés, transition légale de profil, plusieurs saisons et exercices, petit bureau avec cumuls licites, mandat sortant, non-adhérent, famille et majeur. Pas de référence à un club réel ni de statut inventé présenté comme règle officielle. Les scénarios légalement hypothétiques sont identifiés et ne deviennent pas valeurs de production.

## 4. Registre des scénarios minimaux

| ID | Exigence / scénario | Attendu |
| --- | --- | --- |
| T01 | INSTALL/JURIDIQUE — cinq profils, territoire, pièces, objet, modules | interface et API cohérentes, profil non qualifié non activé, règles versionnées et historique |
| T02 | RBAC — acteur autorisé/interdit, accès section/groupe, IDOR | refus côté serveur même en modifiant ID/body/URL, aucun champ sensible exposé |
| T03 | RBAC/ADMIN — mandat, délégation, fin mandat et sessions | droits ajoutés/retirés dans périmètre, passation conserve auteur historique |
| T04 | ADMIN — AG, électorat, quorum, décision collective, PV et échéances | règle applicable, pas de remplacement par admin, preuve de transmission distincte du clic |
| T05 | FAMILLE — individuel et famille de trois, un impayé | seul membre/opération concerné selon règle, autres accès et paiement intact |
| T06 | FAMILLE/WORKFLOW — transfert soumis/refusé/approuvé, demande concurrente, majorité | aucune mutation sans décision habilitée, droits revus, identité/dettes historiques conservées |
| T07 | FAMILLE — représenter mineur, accès contesté/fin d'autorité | minimisation et protection immédiate justifiée, aucun nouvel accès illégitime |
| T08 | GROUPES — pluralité groupes, transferts, archive, changement saison | pas de doublon ou perte d'historique, capacité/éligibilité |
| T09 | INSCRIPTION/CMS — dépôt public pour soi/enfant, dossier incomplet, non-adhérent | statut correct, aucune adhésion automatique, pièces privées, campagne non autorisée invisible/inaccessible |
| T10 | INSCRIPTION — deux demandes pour dernière place, liste attente/annulation | transaction, pas de surréservation ni double engagement |
| T11 | FINANCE — créances positives, paiement partiel/groupé, doublon | allocation exacte par personne, solde réconcilié et idempotence |
| T12 | FINANCE — crédit/débit, période clôturée et correction | rejet déséquilibre, aucune réécriture de passé, correction traçable |
| T13 | FINANCE — fonds affectés, dépenses/autorisation, espèces sans preuve | rejet de contournement, séparation des tâches, justificatif et rapprochement |
| T14 | FINANCE — tarif/règle fiscale versionnés, non qualifiée, changement période | anciens engagements intacts, aucun taux implicite, contrôle concerné bloqué |
| T15 | Documents/CMS — numéros concurrents, audiences, média mineur, accès pièces | unicité, version, confidentialité, publication par habilitation, preuve requise |
| T16 | Workflow — complément, changement décideur, refus, exécution échouée/reprise | état décision distinct d'effet, exécution unique et revalidation |
| T17 | Licence — paiement navigateur seul, webhook répété/altéré, délivrance | aucune émission non confirmée, une émission après confirmation fiable |
| T18 | Licence — signature falsifiée, incompatibilité, rotation clé, transfert | rejet contrôlé, paquet authentifié, conservation des données, pas de clé privée locale |
| T19 | Licence — panne centrale, renouvellement et expiration | instance licence valide continue, pas d'effacement, archives/export selon contrat |
| T20 | Sécurité — injection, CSRF, sessions, brute force, upload malveillant, fuite secret | refus et audit minimisé, correctif bloquant selon gravité |
| T21 | Exploitation — création vierge, migration N-1, retour et restauration | conservation relations/montants/pièces, preuve export et intégrité |
| T22 | UI — FR/AR RTL, clavier, contraste, mobile | fonctions clés accessibles, traduction cohérente, rapport WCAG |
| T23 | Reporting — consolidé et par section à date historique | total réconcilié sans double compte, accès autorisé |
| T24 | Distribution — CI build les deux paquets, versionnés, compatibilité | build reproductible, vérification et tests de contrat, aucun secret ou donnée métier dans artefact |

Tests H01–H12 du [contrat de déploiement](docs/cdc/DEPLOIEMENT-001.md) restent exigés, y compris tests sur cPanel réel et VPS. Catalogue évolutif avec ID conservé et lien vers contrôles juridiques J01–J14. Cas limites : doublons, refus, erreurs externes, entrelacement des transactions, changement d'état pendant instruction, date/heure, arrondis, perte de connexion, retour de sauvegarde.

### Non-régression du mandat n°002

Les tests unitaires couvrent les quatre classes de fonctionnalités, le refus d'une option réglementaire dans le contrat commercial, la vérification de la signature et des ancres, les fenêtres de rotation, les transitions de licence et les conflits de référentiels. La recette MariaDB exerce une activation v2 sans option, un exercice obligatoire et une saison interdite, le refus d'une qualification SQL seule, les lectures et exports après expiration ou invalidation, le renouvellement, le retrait de profil et l'historique conservé. Elle vérifie également une limitation persistante de connexion et la reprise après interruption d'une nouvelle migration. Les cinq installations fictives, les contrats v1 et v2, les deux paquets autonomes et le parcours navigateur restent couverts.

Les clés et publications utilisées ici sont synthétiques. La [qualification sur hébergement](docs/architecture/qualification-hebergement.md) distingue les tests déjà réalisés et les essais réels.

## 5. Contrôles GitHub Actions

Noms de jobs indicatifs, à enregistrer en contrôles requis après disponibilité des workflows et permission de configurer le dépôt.

1. docs-and-policy : validation Markdown/liens, références exigences/roadmap, format, détection secrets et inspection de la liste des fichiers.
2. quality : lockfile reproductible, lint, types, imports/dépendances et rapport code inutilisé ; vérifier usages dynamiques avant suppression.
3. unit : tests métier déterministes.
4. integration-db : instance MySQL/MariaDB de référence réelle en CI, migration depuis vide et version antérieure, transactions/concurrence/permissions.
5. contracts : vérification schémas communs et licences/signatures, compatibilité des deux applications et artefacts.
6. e2e : parcours des profils affectés ; matrice complète avant release.
7. security : scan secrets et dépendances, contrôles d'accès critiques et tests de sécurité, blocage pour vulnérabilité critique exploitable/non corrigée selon politique documentée ; aucune dérogation implicite.
8. build-package : deux builds propres, manifestes/hash/signatures selon procédure, aucun secret ; test démarrage des artefacts en environnement CI.
9. release-qualification : tests complets et rapports réels H01–H12, sauvegarde/restauration, charge, accessibilité et preuve de conformité (revue compétente). Déploiement uniquement avec autorisation et environnements/secrets spécifiques.

Les jobs applicatifs apparaissent progressivement avec leur périmètre ; une CI documentaire seule ne vaut pas test applicatif. Pas de secret long terme en code, pas de production appelée par test ; clés de test distinctes de production. Un job non exécuté est "non exécuté" et non "vert".

## 6. Portes de validation

- G0 : qualification de stack et preuves préflight, ADR, CI de base, modèle et jeux fictifs, autorisation de code et exigences juridiques qualifiées pour le lot.
- G1 : PR intégrable = tests du périmètre et non-régression exécutés, CI verte, revue, trace et pas de défaut critique ouvert.
- G2 : lot utilisable = scénario vertical complet, tests permissions et invariants, migration et docs/roadmap, limites explicites.
- G3 : candidate V1 = matrice complète, sécurité, restauration, export, performance mesurée et qualification cPanel/VPS ; anomalies restantes classées et non masquées.
- G4 : commercialisation = G3 + vérification juridique, comptable, fiscale, contrats et pièces réels, statut vendeur, domaine/hébergeur, paiement, SLAs et prix réels ; ne pas déclarer conformité universelle. Preuves à conserver et réévaluation à chaque changement de réglementation ou de cible technique.

Le statut de chaque contrôle est à documenter dans ROADMAP : non lancé, en cours, bloqué, réussi avec preuve, échec, reporté justifié. Voir [AGENTS](AGENTS.md) pour DoD.

## Validation du lot 1

L’issue de suivi [#2](https://github.com/neo-rakk/NASSIJ/issues/2) et les [critères du lot 1](docs/architecture/lot-1-recette.md) complètent T02–T07. Les tests du lot 0 restent exécutés. Les périmètres de paiement de T05 et les traitements financiers sont réservés au lot 4, avec la distinction des autorisations testée dès le lot 1.

Les [tests de consolidation N1-07 à N1-09](docs/architecture/lot-1-consolidation.md) couvrent les sauvegardes de preuve et leur revalidation en contexte dégradé, les retraits de représentation côté origine et destination, et la migration 005 depuis des données historiques du lot 1. La CI conserve les recettes des cinq profils fictifs, les parcours FR/AR et les deux applications indépendantes.

## Recette logicielle V1.1 — cartes, E-billets et participants (#47)

La [recette CARTES-001](docs/cdc/CARTES-001.md) relie les blocs de #47 aux scénarios existants et à B19 (association Gratuit et Pro, CSA Pro, transition signée locale). Le test de sauvegarde/restauration NASSIJ compare les tables et fichiers privés, y compris provenance d'invitation, rapprochement et allocations, titres, présence et journal de contrôle ; aucun code brut en archive lisible, aucune session rétablie. La recette navigateur simule la panne et un corps HTTP 503 avec verdict positif ancien ; ni succès ni répétition automatique. Les pages du participant, du guichet et du scanner sont contrôlées en FR/AR, sur viewport mobile, par axe et navigation clavier. CI B19 [PR](https://github.com/neo-rakk/NASSIJ/actions/runs/52469447955) et [main](https://github.com/neo-rakk/NASSIJ/actions/runs/52470284103) vertes : 103 tests d'intégration, aucun échec ni ignoré. Les qualifications physiques ou réelles (Q05/Q06/Q07/Q08/Q11/Q12) demeurent dans [#86](https://github.com/neo-rakk/NASSIJ/issues/86), sans changer ce verdict logiciel.

### S1 / ED-028 — configuration et annuaire sportifs (#106)

La recette d'intégration `tests/integration/sport-catalogue.ts` installe un CSA omnisport fictif (deux disciplines déclarées), vérifie les deux circuits, les droits globaux et les refus de rattachement/classification croisée. Elle interroge l'annuaire et l'historique via leurs API réelles, vérifie pagination stable sur 51 résultats, recherche littérale FR/AR et sélection ciblée au-delà de 500 catégories, historique après archivage, lecture après expiration et refus après retrait du mandat. Les scénarios d'activités existants vérifient le CSA unisport, le refus en association et l'accessibilité des pages (Chromium, Axe, clavier, FR/AR mobile). Les données de volume sont des fixtures isolées ; aucune qualification d'une discipline, d'une association ou d'un équipement réel n'est déduite de cette recette (D-133, #86).

### S2 / ED-029 — justificatifs sportifs (#106)

`tests/integration/sport-dossiers.ts` exerce la migration 056, l’applicabilité par discipline, le dépôt physique ou numérique, la vérification par un autre acteur, l’expiration, le retrait et le renouvellement. Les accès sont testés pour le sportif, les personnes habilitées à le représenter ou à consulter son dossier, le payeur seul et l’archiviste. Le scénario contrôle le cloisonnement des pièces, les exports et la continuité après expiration du bail. Les tests Activités couvrent également le refus en association et les pages FR/AR sur mobile. Les pièces sont fictives et la qualification reste suivie dans #86.

### S3 / ED-030 — examens et attributions (#106)

`tests/integration/sport-exams.ts` exerce le paramétrage d’une campagne sportive, les candidats confirmés, un grade préalable dans la bonne discipline et un justificatif sportif vérifié. Le procès-verbal de résultat et la décision d’attribution sont contrôlés séparément. Le scénario vérifie aussi le refus d’un conflit d’intérêts, les doublons, le retrait du grade avant correction du résultat, l’historique individuel et la lecture après expiration du bail. La migration 057 rejoint la chaîne de mise à niveau.

### S4 / ED-031 — compétitions et déplacements (#106)

`tests/integration/sport-competitions.ts` contrôle le calendrier, le formulaire en heure d’Algérie, le refus d’une preuve manquante, la double inscription et le chevauchement de compétitions. Le scénario couvre le résultat et sa correction, la liste imprimable, le cloisonnement des convocations et déplacements, les références d’accord pour une compétition à l’étranger et l’annulation. Le cas d’expiration vérifie la consultation de l’historique sans nouvelle mutation. La migration 058 participe à la recette de mise à niveau.
