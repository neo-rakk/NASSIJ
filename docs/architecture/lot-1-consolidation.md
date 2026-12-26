# Consolidation du lot 1 — rapport de correction

Périmètre de la [PR #3](https://github.com/neo-rakk/NASSIJ/pull/3), à partir du commit audité `92446eacd001be860c9b634852fcff17f03c1a6c`. La migration [005](../../apps/nassij/migrations/005-identity-consolidation.sql) préserve les quatre migrations antérieures.

## N1-07 — Récupération indépendante des mutations métier

**Comportement initial et risque.** L’émission d’un billet de récupération et la validation du nouveau facteur dépendaient du même contrôle que les mutations métier. Une licence expirée ou une publication indisponible pouvait priver un titulaire encore habilité de l’accès à ses archives.

**Correction.** Une récupération exige un compte déjà enrôlé, une preuve de vérification du titulaire, une référence de dossier et une émission par l’opérateur local habilité. Un billet distinct lie la procédure au compte et à l’installation. L’émission invalide le mot de passe, le facteur, les sessions et les invitations précédents. Un nouveau facteur doit être vérifié avant la réactivation. Un compte suspendu administrativement reste exclu. Une invitation initiale reste soumise au contrôle métier. La procédure ne modifie aucune habilitation ni publication. L’accès aux archives vérifie toujours le mandat actif et le MFA. Le CLI peut traiter les opérations strictement limitées à la récupération et aux archives sans charger les publications.

**Preuves.** Les scénarios MariaDB couvrent les licences valide, expirée et invalide, le secours local avec publications inaccessibles, la récupération refusée via HTTP, le rejet de l’ancien accès et la consultation et l’export après récupération. Le processus métier conservant un checkpoint obsolète reste bloqué. Voir [enrôlement](../../apps/nassij/src/identity/enrol.ts), [CLI](../../apps/nassij/src/identity/operate.ts) et [recette N1-07](../../tests/integration/identity-consolidation.ts).

## N1-08 — Représentation dans tous les périmètres concernés

**Comportement initial et risque.** Le dépôt et l’application contrôlaient l’origine et la destination, tandis que la lecture par le représentant pouvait se satisfaire de la destination. Un ancien représentant pouvait encore consulter une demande après retrait partiel.

**Correction.** La demande mémorise les preuves de représentation pour chaque famille concernée. Ces mêmes preuves sont contrôlées côté serveur à chaque lecture par le représentant, au complément et avant la décision ou l’application. Une preuve expirée, révoquée ou remplacée ferme ces accès. Le départ révoque les autorisations liées au périmètre quitté. Un retour requiert de nouvelles preuves, sans réactivation automatique. Une consultation explicite permet de voir le dossier familial minimal sans exercer la représentation. Le paiement seul n’accorde aucun de ces droits. La personne conserve l’accès à son propre dossier et au suivi de ses demandes.

**Preuves et reprise.** La recette vérifie le retrait côté origine, l’expiration côté destination, les demandes déjà approuvées, la nouvelle connexion, le retour, la consultation, le paiement et deux représentants de périmètres différents. Les parcours FR et arabe RTL vérifient le retrait de l’affichage. La migration conserve les historiques antérieurs. Les anciennes demandes sans preuves enregistrées restent accessibles à la personne et au décideur habilité pour traitement et exigent une nouvelle demande lorsqu’une représentation est nécessaire. Les droits anciens associés à un périmètre déjà quitté sont préventivement révoqués à la migration, faute de pouvoir prouver leur réémission. Toute nouvelle attribution exige un justificatif. Voir [représentation](../../apps/nassij/src/identity/representation.ts) et [demandes](../../apps/nassij/src/identity/families.ts).

## N1-09 — Fondements complets de chaque décision

**Comportement initial et risque.** Une transition ne conservait que le premier identifiant d’habilitation. À l’application, la présence de cet identifiant pouvait masquer le remplacement d’une autre habilitation nécessaire.

**Correction.** La transition conserve un instantané versionné par son schéma, avec permission, périmètres requis et toutes les habilitations utilisées. Une délégation conserve les références et la période du mandat parent. Le moteur vérifie que les habilitations originales couvrent encore exactement la décision, sans substitution silencieuse. La disparition ou la modification d’un fondement impose le réexamen explicite. Les décisions historiques restent exportables, y compris lorsque leurs habilitations ont expiré ou été retirées. Les transitions antérieures qui ne disposent que de la référence historique unique ne sont pas transformées artificiellement en preuves complètes et leurs approbations en cours doivent être réexaminées. Un décideur habilité peut réunir plusieurs mandats ou délégations. Les organes collectifs et les décisions à plusieurs personnes restent des mécanismes distincts des lots suivants.

**Preuves.** Scénarios avec mandat global, plusieurs mandats, mandat et délégation, périmètre incomplet, expiration et remplacement, retrait, réexamen et concurrence. L’export garde les instantanés des décisions d’origine et de réexamen. Voir [primitives d’habilitation](../../apps/nassij/src/identity/access.ts), [journal et application des transitions](../../apps/nassij/src/identity/families.ts) et [recette N1-08/N1-09](../../tests/integration/identity-consolidation.ts).

## Conditions de revue

Le lot 1 est resoumis dans la PR existante. La qualification des profils et preuves juridiques, l’enrôlement des ancres de production, les essais H01–H12, les audits ASVS et WCAG complets, la restauration sur infrastructure réelle avec fichiers privés et les conditions commerciales restent ouverts. Les résultats synthétiques de recette ne qualifient pas la production.
