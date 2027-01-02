# Feuille de route de réalisation — NASSIJ V1

Référence : [CDC directeur](docs/cdc/CDC-DIRECTEUR.md). Cette feuille suit la réalisation, tandis que [docs/07-FEUILLE-DE-ROUTE.md](docs/07-FEUILLE-DE-ROUTE.md) conserve le cadrage et les preuves externes. Date initiale : 25 décembre 2026. **Le mandat de clôture valide le lot 0 et autorise la réalisation du lot 1.** Ne pas confondre document rédigé avec implémentation, test réussi ou mise en production.

## Règle de suivi D-133 — 28 décembre 2026 (applicable à tous les lots)

Deux axes indépendants : **développement + recette logicielle** (T uniquement si code intégré, tests automatisés pertinents réussis et CI verte ; P si manque logiciel ou recette logicielle insuffisante ; N si non livré ; H hors périmètre) et **qualification réelle** (Q0/Q1/Q2/QX, voir [#86](https://github.com/neo-rakk/NASSIJ/issues/86)). Une réserve exclusivement terrain, matérielle, hébergement ou juridique ne déclasse pas T. Une CI verte ne vaut pas qualification. Le pilote CSA suit la finalisation fonctionnelle ; les autorisations et qualifications préalables nécessaires à toute collecte restent impératives. Les anciens comptes rendus gardent leur valeur historique ; leurs statuts ne prévalent pas sur la matrice actualisée.

Bilan 28/12 : **23 T / 21 P / 8 N / 2 H**, sur base `2dae2889` ([CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52254382779)), selon [EDITIONS-001](docs/cdc/EDITIONS-001.md). ED-049 T pour distribution historique ; #78 (nouvelle installation/activation/updates/SlickPay) reste ouvert en développement. #47 B1–B3 intégrés, compléments logiciels non présumés faits. Les tests réels sont centralisés dans #86, non dans le compteur de développement. Maintenir les références aux exigences et aux preuves dans chaque PR ; clôturer les issues de développement uniquement après leurs critères logiciels, avec lien vers #86 pour le solde externe.

## Périmètre et ordre de reprise en vigueur — décision du porteur du 29 décembre 2026

**Validation P1.** Ghemri M a validé la direction artistique de la [PR #110](https://github.com/neo-rakk/NASSIJ/pull/110). Le formulaire FR/AR conserve le registre SQLite de préinscription et son circuit de notification. La CI contrôle la vitrine et le lancement du ZIP éditeur extrait avec une base isolée et un collecteur fictif. La [notice AGT](docs/architecture/DEPLOIEMENT-AGT.md) accompagne le ZIP construit sur le commit intégré. AGT effectue la bascule publique après validation de Ghemri M. La mise en service commerciale reste fermée et P2 reprend sur les acquis de #109 après livraison du paquet P1. La qualification réelle relève de [#86](https://github.com/neo-rakk/NASSIJ/issues/86).

Les décisions [#78 §J/L/M](https://github.com/neo-rakk/NASSIJ/issues/78), [#77 §I](https://github.com/neo-rakk/NASSIJ/issues/77) et [#86](https://github.com/neo-rakk/NASSIJ/issues/86) remplacent les ordres et périmètres historiques contradictoires de D-122, notamment la poursuite immédiate du sport après B20 et l'exigence de livrer toutes les 52 lignes avant le pilote. Elles ne modifient ni les règles commerciales, ni l'architecture, ni D-133. Les comptes rendus précédents restent des preuves historiques.

**Référence logicielle stable :** 9a13d6e, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/53167906868), 130 tests d’intégration réussis. S1 à S4 validées dans #106 ; ED-019 (#136), ED-033 (#137) et ED-036 (#141, #142) et ED-035 (#144), ED-041 (#149), ED-047 (#151), ED-043 (#152), ED-038 (#154), ED-039 (#156, #157), ED-045 (#158, #160), ED-026 (#162), ED-044 (#164), ED-006 (#166, #167), ED-004 (#169), ED-012 (#171, #172) recettées ;

**Matrice de référence V1.1 (46 exigences) : 46 T / 0 P / 0 N**, soit 100 % développées et recettées logiciellement, et 46/46 au moins partiellement implémentées. Compteur des 54 lignes historiques : 46 T / 0 P / 6 N / 2 H. Six extensions Pro non livrées sont reportées V1.2 : ED-018 automatisation avancée, ED-027 pédagogie avancée, ED-037 paiement métier en ligne, ED-046 connecteurs communication, ED-048 rapports avancés, ED-050 API/intégrations externes. ED-002 (#178), ED-034 (#175, #176, #179) et ED-042 (#177) sont recettées depuis le 2 janvier 2027 ; vente, conformité et signatures restent à qualifier. La refonte UI/UX V1.1 (#78) est en cours : site public arabe par défaut (#181), accueil composé de blocs en brouillon puis publié (#182), agenda alimenté par les séances et campagnes (#183), images allégées et galerie (#184), favoris du visiteur (#185), captures de recette sur les deux profils fictifs (#186), corrections vues sur ces captures (#187). Voir [RECETTE-UX-V11](docs/cdc/RECETTE-UX-V11.md) pour les preuves et les écarts. La démonstration vient après. Les mandats additionnels #78 restent hors décompte ; aucune qualification réelle acquise, 46 Q0 sur le périmètre historique applicable, six QX V1.1/Q0 futur et deux H. Voir [EDITIONS-001](docs/cdc/EDITIONS-001.md).

**Objectif commercial.** Le porteur demande 39 fonctionnalités Gratuit et 60 Pro opérationnelles et recettées avant ouverture. La matrice de référence compte 31 exigences communes, 9 extensions Pro pour associations et CSA, et 6 exigences réservées aux CSA Pro. La consolidation rattachera chaque fonctionnalité commerciale à une exigence V1.1 et à sa preuve, avec le profil applicable. Les six reports restent en V1.2. L’écart de granularité est suivi dans [EDITIONS-001](docs/cdc/EDITIONS-001.md).

**Ordre séquentiel obligatoire :**
1. #47 et S1 déjà terminés ; conserver les acquis.
2. #78 P1 : vitrine premium FR/AR, portail client et éditeur sur nassij.org ; P2 : serveur de licences, éligibilité et SlickPay éditeur (vente de licences, distincte d'ED-037).
3. #78 P3, dans l’ordre : (A) tâches planifiées et SMTP sur hébergement mutualisé, (B) installation VPS guidée et vérifiable, (C) publications signées et mises à jour avec sauvegarde et restauration. Réutiliser les preuves HP-LAB de [#86](https://github.com/neo-rakk/NASSIJ/issues/86) (Q01/Q02/Q03/Q11/Q12 au niveau Q1 sur `04fe0a5`) et vérifier sur le candidat final les parcours modifiés.
4. Reprendre #106 S2–S4 (ED-029/030/031), ED-019 gouvernance CSA, ED-026 planification et autres exigences V1.1 P/N ; finance commune et spécifique CSA (ED-042), documents, CMS et communication. Les six reports sont exclus du mandat logiciel V1.1, sans supprimer de code ni réduire le socle commun.
5. Après la finalisation fonctionnelle, chantier UI/UX V1.1 planifié. Concevoir les tableaux de bord par rôle, simplifier les parcours guidés et décliner l’identité vert et or sur les espaces clients et leurs sites publics. Prévoir des maquettes puis une validation visuelle du porteur, avec contrôle FR/AR RTL, mobile, ordinateur et accessibilité. Préserver les droits, données et moteurs métier, ainsi que la vitrine publique gérée par AGT.
6. Consolidation et recette logicielle complète des 46 exigences sur Gratuit et Pro, sécurité, profils, droits, FR/AR, mobile, accessibilité et distributions. Aucun changement du tag V1.1.0 publié.
7. Seulement ensuite, dernière tranche logicielle : #78 K, démo Pro isolée et strictement non modifiable sur données fictives, preuves de non-mutation serveur et test des lectures, téléchargements et scans. Dans P1, uniquement CTA informatif non actif et illustrations identifiées ; aucune route, instance ni composant spécifique de démo avant clôture logicielle du produit.
8. Qualification réelle #86, autorisations et pilote CSA. Les qualifications spécifiques des six reports restent V1.2. Les obligations actuelles, sécurité, résidence, paiements de licences, fiscalité et procédures restent applicables. V1.2 #77 et V1.3 #120 restent gelées.

**P1 — Vitrine premium.** La vitrine du serveur de licences reprend les logos FR/AR, les polices locales et la charte NASSIJ. Elle propose les parcours association et CSA, les capacités recettées, les trois tarifs du catalogue, le comparateur, la FAQ et le guide par hébergement. Les commandes et téléchargements renvoient vers des destinations internes autorisées après connexion. L’espace éditeur conserve son accès protégé et les deux espaces utilisent le cadre visuel commun. La démonstration est annoncée sans lien actif. La préinscription actuelle de nassij.org relève d’un déploiement distinct.

**Recette P1.** [PR #108](https://github.com/neo-rakk/NASSIJ/pull/108) fusionnée à `66efc0e`, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52618368878). `tests/integration/portal.test.ts` couvre la navigation au clavier, les deux langues à quatre tailles, les contrôles axe, les parcours protégés, le manifeste de distribution et l’accès éditeur avec MFA. Pour produire les captures de recette, définir `NASSIJ_TEST_SCREENSHOTS` vers un dossier local et exécuter la recette avec une base fictive et Chromium selon la [stratégie de tests](TEST-STRATEGY.md). Le guide présente la distribution actuelle. La qualification cPanel/VPS et les mesures sur hébergement sont suivies dans [#86](https://github.com/neo-rakk/NASSIJ/issues/86).

**P2 — Éligibilité des nouvelles demandes Gratuit.** Le contrôle serveur de la dénomination déclarée ouvre un réexamen motivé lorsqu’elle évoque un CSA. Le signal est versionné et expliqué dans les espaces client et éditeur. Une nature CSA déclarée reste incompatible avec une délivrance Gratuit, y compris en réexamen. Les licences déjà émises conservent leur état. La migration 009 et le formulaire d’inscription enregistrent les dénominations officielles FR/AR déclarées lorsqu’elles sont renseignées. Chaque dénomination est examinée séparément et les valeurs sont affichées à l’éditeur lors du réexamen. Les tests ciblés MariaDB/Chromium couvrent notamment la migration des anciens comptes, le signal dans chacune des langues et le parcours du formulaire au réexamen. Le complément des dossiers existants, la politique de dénomination manquante, le reste du cycle de vie, la simplification des licences et SlickPay restent ouverts. La qualification des justificatifs relève de [#86](https://github.com/neo-rakk/NASSIJ/issues/86).

**P2 — SlickPay éditeur.** La [documentation d’authentification](https://developers.slick-pay.com/authentication) publie une clé de test. Le 30/12/2026, la sandbox officielle a répondu `401 Unauthenticated` avec cette clé à la consultation des comptes et contacts ainsi qu’à la création et la lecture de factures. Les opérations éditeur sont donc recettées avec un transport fictif isolé. Le connecteur crée une facture à partir du montant de la commande et ne délivre qu’après lecture indépendante d’une preuve concordante. Une réponse positive dépourvue de montant encaissé, devise, référence ou bénéficiaire passe en examen. Le retour navigateur ouvre le récapitulatif. Le format de notification reste à confirmer auprès du fournisseur. Le compte marchand, un accès sandbox valide et les preuves expurgées relèvent de [#86](https://github.com/neo-rakk/NASSIJ/issues/86).

**P2 — CSA confirmé sur justificatif.** Après [#111](https://github.com/neo-rakk/NASSIJ/pull/111), [#112](https://github.com/neo-rakk/NASSIJ/pull/112) a intégré le constat éditeur et sa rectification motivée sur `82e18ec` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52690188128). Un CSA confirmé ne peut plus obtenir Gratuit, recevoir de clé ou de bail Gratuit, ni renouveler ce titre après décision. La libération et l’historique restent accessibles.

**P2 — Dossiers Gratuit incomplets ou rectifiés.** Une attribution ou prolongation automatique exige une déclaration d’identité complète ou un examen documenté. Le titulaire peut compléter les champs manquants. L’éditeur peut rectifier les dénominations sur justificatif, avec historique, réauthentification et contrôle de version du dossier. La rectification remet en examen les nouvelles demandes dont les dénominations restent ambiguës ou incomplètes. Un renouvellement en cours d’examen conserve le titre et son échéance antérieure. Les contrôles locaux à la reprise et au changement de profil restent à compléter.

**P2 — Liaison du profil au bail.** [#113](https://github.com/neo-rakk/NASSIJ/pull/113) a intégré l’examen des dossiers sur `4a8fea0`, avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52707963448). [#114](https://github.com/neo-rakk/NASSIJ/pull/114) a intégré sur `7e9c309` la signature de la nature du titulaire lorsque l’instance la demande dans sa requête authentifiée, avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52711065406). L’installation, les transitions de titre et les mutations métier, y compris l’import de reprise, vérifient la compatibilité du profil avec ce bail. Les baux historiques restent lisibles. Un bail lié au profil ne peut être remplacé localement par un bail dépourvu de cette liaison. La qualification réelle des identités reste dans #86.

**P2 — Accès à la clé de licence.** [#115](https://github.com/neo-rakk/NASSIJ/pull/115) a intégré la récupération de la clé sur `bf6e085`, avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52714741075). Le titulaire retrouve la même clé après mot de passe et second facteur. L’éditeur doit rouvrir l’accès par son mot de passe dans une session à double facteur. Les consultations et remplacements sont tracés. La migration 012 conserve l’empreinte des clés historiques, utilisables jusqu’à un remplacement explicite par leur titulaire. Les clés récupérables sont chiffrées sur le serveur éditeur. La recette MariaDB et Chromium vérifie l’accès, la copie, le remplacement et la préservation des anciens titres.

**P2 — Délivrance et transfert de domaine.** [#116](https://github.com/neo-rakk/NASSIJ/pull/116) a intégré la délivrance motivée sur `c52acd7`, avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52717668260). L’éditeur peut délivrer une licence Pro sur une commande initiale du titulaire après confirmation de son mot de passe. Le rapprochement des paiements et le renouvellement gardent leur circuit. La fiche de licence affiche l’échéance, l’état et le mode de délivrance. Le transfert réutilise la même clé après la libération et la désactivation vérifiée ou la fin du bail. La recette couvre le rejeu d’une décision, la séparation des encaissements, le refus d’un renouvellement par cette voie et le parcours en double authentification.

**P2 — Activation dans l’assistant.** [#117](https://github.com/neo-rakk/NASSIJ/pull/117) a intégré l’activation guidée sur `134328f`, avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52760856797). Avec un serveur de licences configuré, l’assistant FR/AR demande la clé commerciale et applique le bail signé en arrière-plan lors de la finalisation. L’accès initial reste protégé par le secret de configuration existant. L’éditeur confirme la compatibilité du profil signé par l’instance avant de valider la liaison. L’assistant conserve le circuit de licence signée sur les serveurs configurés pour ce circuit. L’état de renouvellement est enregistré dans le dossier privé. Le circuit d’installation sans terminal relève de P3.

**Paquet éditeur post-P1.** Les essais se déroulent sur des environnements isolés. La livraison définitive à AGT dépend de la réconciliation entre les retouches de la vitrine en service, le ZIP de référence `aa007b1` et `main`. Les détails des retouches seront fournis séparément. La collecte de préinscriptions, la base privée, la configuration et le routage du courrier sont à préserver lors de cette réconciliation.

**Clôture du périmètre logiciel P2 recettable.** [#118](https://github.com/neo-rakk/NASSIJ/pull/118) a intégré le rapprochement SlickPay éditeur sur `259e9c4`, avec [CI PR](https://github.com/neo-rakk/NASSIJ/actions/runs/52765225881) et [CI main](https://github.com/neo-rakk/NASSIJ/actions/runs/52766301230) vertes. La CI main a réussi à la relance après dépassement de délai de la suite MariaDB. Le refus HTTP 401 de la sandbox publique et la preuve attendue du compte marchand sont consignés dans [#86 Q03](https://github.com/neo-rakk/NASSIJ/issues/86#issuecomment-8222984857). L’ouverture commerciale reste fermée.

**P3 — Préparation guidée de MariaDB.** [#119](https://github.com/neo-rakk/NASSIJ/pull/119) a intégré le démarrage guidé sur `04fe0a5`, avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52772088930). Le fichier d’entrée du ZIP cPanel ouvre `/install` avant toute configuration de base. Un code individuel est créé dans un dossier privé accessible depuis le panneau d’hébergement. Le formulaire bilingue vérifie les coordonnées d’une base dédiée vide, applique les migrations et conserve un plan reprenable avant de démarrer l’assistant de licence. Le parcours historique avec fichier d’environnement reste disponible. La qualification réelle cPanel/VPS reste suivie dans #86.

**P3 — Administrateur et MFA dans l’assistant.** [#121](https://github.com/neo-rakk/NASSIJ/pull/121) a intégré l’enrôlement guidé sur `96a6c69`, avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52813801692). Après activation de l’installation guidée, le premier administrateur choisit son mot de passe et confirme un code de son application d’authentification. Il peut scanner un QR ou saisir la clé affichée. Le code privé de l’hébergeur permet de reprendre une invitation interrompue jusqu’au premier enrôlement. Les accès locaux historiques et le circuit de récupération documenté restent disponibles.

**P3 — SMTP dans l’assistant.** [#122](https://github.com/neo-rakk/NASSIJ/pull/122) a intégré la vérification TLS et authentification du relais client sur `01231a0` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52818771921). Les réglages sont enregistrés dans le dossier privé. La file conserve la distinction entre acceptation, refus et issue incertaine. Les remises anciennes incertaines sont marquées par livraison pour limiter la contention entre consommateurs concurrents.

**P3-A — Tâches planifiées.** Les commandes du paquet pour Cron chargent le dossier privé de l’assistant ou le fichier d’environnement historique. L’avis est remis par le transport configuré, avec une prise en charge atomique par livraison. La vérification horaire du bail utilise l’activation existante et exclut les renouvellements automatiques simultanés. La recette du ZIP arrête le processus web avant le lancement des commandes. La qualification Passenger, Cron et réception sur hébergement reste suivie dans #86 Q01/Q11.

**P3-B — Parcours VPS.** [#124](https://github.com/neo-rakk/NASSIJ/pull/124) a intégré le parcours guidé sur `e17f4a5` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52872839541). L’installateur contrôle le système et HTTPS, prépare un compte de service et une base dédiée, puis démarre l’assistant FR/AR sous systemd. La préparation peut reprendre avec le même paquet. La recette associe le démarrage du paquet extrait à la couverture existante du parcours clé unique, SMTP et MFA. Les publications de confiance de production et la qualification sur hébergement restent distinctes.

**P3-C — Publications.** [#125](https://github.com/neo-rakk/NASSIJ/pull/125) a intégré le manifeste signé des deux archives sur `cb9d3db` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52875959620). Le manifeste couvre les empreintes, les notes FR/AR et les prérequis de migration. Les droits du catalogue et le retrait de sécurité s’appliquent aux deux formats.

**P3-C — Notification.** [#126](https://github.com/neo-rakk/NASSIJ/pull/126) a intégré la notification signée sur `ae52389` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52910957997). La console technique présente les notes FR/AR et la version minimale de MariaDB si une version maintenue est accessible au titre. Le cache expire après deux jours.

**P3-C — Préparation du paquet.** [#127](https://github.com/neo-rakk/NASSIJ/pull/127) a intégré le préflight et le téléchargement vérifié sur `52132a7` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52914219363). L’action technique prépare le paquet autorisé dans un dossier privé. Une archive reçue altérée laisse la copie vérifiée disponible pour la reprise.

**P3-C — Point de reprise.** [#128](https://github.com/neo-rakk/NASSIJ/pull/128) a intégré le point de reprise chiffré sur `bbe10c4` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52916804978). Il associe la base, les pièces et photos, la configuration effective et les fichiers locaux d’identité et d’activation. La vérification authentifie les deux volets avant récupération.

**P3-C — Migration isolée.** [#129](https://github.com/neo-rakk/NASSIJ/pull/129) a intégré l’extraction privée et la reprise des migrations sur `4505230` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52964458940). Un reçu transactionnel distingue la restauration terminée des tentatives interrompues.

**P3-C — Bascule au redémarrage.** [#130](https://github.com/neo-rakk/NASSIJ/pull/130) a intégré la bascule sur `a2e6b06` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/53086807746). Le parcours guidé prépare à froid une copie dédiée. La recette Linux valide le retour au service précédent en cas d’échec de démarrage et la conservation des écritures et des droits après bascule. Le déclenchement et la planification depuis la console restent à intégrer. La qualification sur hébergeurs finaux relève de #86.

**P3-C — Planification.** [#131](https://github.com/neo-rakk/NASSIJ/pull/131) a intégré la console de maintenance FR/AR sur `43a4cfa` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/53089171989). Le VPS guidé demande le redémarrage et le parcours cPanel indique les étapes dans le panneau. La recette Linux enchaîne les deux formats compilés et vérifie l’annulation, le retrait du paquet et la préservation des écritures après mise à jour.

**P3 — Distributions.** Le build de recette protège les modules et le lanceur par minification en conservant leurs chemins. La CI contrôle le contenu des archives, leur reproductibilité et l’exécution des paquets. Les archives des instances sont récupérables avec leurs sommes et leur notice. L’usage en production relève des preuves externes de #86 et, pour le paquet éditeur, de la réconciliation des retouches AGT.

**Reprise métier.** [#132](https://github.com/neo-rakk/NASSIJ/pull/132) est intégrée sur `ca98aa5` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/53091099800). P1 à P3 sont livrés côté logiciel. Reprise de [#106 S2](https://github.com/neo-rakk/NASSIJ/issues/106) depuis le patch conservé sur `a78739d4`, puis ED-030 et ED-031 avant la gouvernance CSA et les autres exigences V1.1. La qualification terrain suit #86 et AGT gère la réconciliation de la vitrine.

**S3 / ED-030.** Reprise sur le registre des grades et les campagnes d’examen existants. Les conditions de passage rattachent la campagne à une discipline et documentent la compétence de l’autorité, le grade préalable et les justificatifs nécessaires. L’intégration vérifie les droits et la conservation du résultat d’examen, puis la décision d’attribution du grade. S4 démarre après validation de S3 sur main.

**S4 / ED-031.** [#135](https://github.com/neo-rakk/NASSIJ/pull/135) est intégrée sur `b677681` avec [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/53162702336). Le calendrier du club, les inscriptions, les convocations, les résultats et le plan de déplacement s’appuient sur le catalogue et les preuves de S1/S2. ED-019 suit, en commençant par la recette de gouvernance du CSA omnisport.

## Décision transversale du 26 décembre 2026 — D-IDENTITE-001

Identité unique, NIN et consentement validés par le porteur : [IDENTITE-001](docs/cdc/IDENTITE-001.md), [issue #11](https://github.com/neo-rakk/NASSIJ/issues/11). Intégration et recette à réaliser dans les chantiers actifs des lots identité, inscriptions et finance ; N3-01, N3-06, N4-01. Aucun statut de lot ni mandat de fusion n'est modifié par cette décision documentaire.

## 1. Tableau de pilotage

| ID | Lot et objectif | Dépendances | État initial | Exigences / preuves |
| --- | --- | --- | --- | --- |
| P0 | Cadrage, CDC, Règle 0, socle fonctionnel | — | Documenté | docs/06-DECISIONS.md, CDC-DIRECTEUR, JURIDIQUE-001, RBAC-001, FINANCE-001 |
| P1 | Préparation Codex : instructions, architecture, modèle conceptuel, tests, roadmap | P0 | Documenté | AGENTS, ARCHITECTURE, DATA-MODEL, TEST-STRATEGY, ROADMAP |
| 0 | Socle et qualification technique | Autorisation code, P1, qualification des règles du lot | Terminé et audité (recette technique) | INSTALL-PROFIL, SOCLE, DEPLOIEMENT ; G0, T01, T21, T24 |
| 1 | Identité, accès, adhérents/familles | 0 | Terminé, audité et intégré (PR #3) | RBAC, FAMILLE, WORKFLOW, SECURITE ; T02–T07 |
| 2 | Gouvernance et accompagnement statutaire | 0,1 | Intégré dans `main` après avis d’audit favorable (PR #5, `f14e057`) ; qualification juridique et production ouvertes | ADMIN-GOUV, WORKFLOW, JURIDIQUE ; T03–T04,T16 |
| 3 | Organisation, groupes, activités et inscriptions | 0,1, socle workflow | Intégré dans `main` (voir section 13) | GROUPES, INSCRIPTION ; T08–T10 |
| 4 | Finance, comptabilité et recouvrement | 0,1,3, règles financières qualifiées | Première version intégrée (section 13) | FINANCE, RBAC ; T05,T11–T14,T23 |
| 5 | Site public, documents, communication | 0,1,3, services financiers pour inscription payante | Non lancé | WEB-PUBLIC, INSCRIPTION, SECURITE ; T09,T15,T22 |
| 6 | Serveur commercial et licences | 0, contrat partagé ; essais intégrés quand application disponible | Intégré, production non ouverte (section 13) | LICENCE-SRV, COM-LICENCE, COMMERCIAL ; T17–T19,T24 |
| 7 | Industrialisation, recette V1 | 0–6 | Non lancé | TEST-STRATEGY, DEPLOIEMENT ; H01–H12, G3/G4 |

La numérotation suit le CDC directeur. Les fondations transversales sont intégrées dès leur premier besoin et pas recréées dans les lots suivants. Le développement du serveur licence peut progresser en parallèle dès que le contrat et lot 0 sont stabilisés ; publier une version compatible seulement après essais intégrés. L'ordre détaillé respecte les dépendances, sans microservices ni construction spéculative. Les premiers parcours d'inscriptions publiques peuvent être construits avec CMS minimal, avant finition complète lot 5, en utilisant les interfaces du domaine existant.

## 2. Livrables et portes par lot

### Lot 0 — Socle, profil et qualification
- Qualifier Node.js 22 ou runtime maintenu compatible, cPanel et VPS selon capacités disponibles, DB transactionnelle et accès, stockage et cron. ADR framework/ORM/outillage, versions exactes lockées, raison et tests ; ne prétendre aucune compatibilité réelle sans environnement.
- Initialiser les deux applications autonomes et packages nécessaires seulement, contrats versionnés (licence et API), configuration/secrets, pipeline qualité et tests, démarrage local documenté.
- Modèle détaillé initial (identité organisation, profil, règles, statut, audit, temps), migrations et fixtures indépendantes. Diagnostic et assistant d'installation ; modes et preuves de profils vérifiés.
- Démontrer installation vierge et deux profils, tests de règles, architecture sans dépendance obligatoire payante. G0/G1/G2 ; l'absence d'un hébergeur réel n'autorise pas à promettre la compatibilité.

### Lot 1 — Identité, permissions, familles
- Auth nominative, sessions, rôles/attributions, mandats et délégations, contrôles API, MFA sensibles, révocation et journal ; modèle stable personne, adhésion, famille et accès.
- Workflow minimal versionné réutilisable pour demande de mutation ; approbation habilitée et exécution contrôlée ; liens payeur/représentant distincts, visibilité limitée, historique.
- Recette individuel/famille, refus croisés, mandat, transfert et conflit ; T02–T07. Ne pas fabriquer de compétences légales non qualifiées.

### Lot 2 — Gouvernance
- Organes et fonctions par profil/statuts, réunions, électorat, convocations, preuve, quorum, résolutions/PV et échéances, documents et passation.
- Tableau par responsable montrant mission, tâche/échéance, référence et preuve requise. Co-signature/décision collective distincte d'approbation individuelle.
- T03/T04/T16 sur droit commun et CSA, textes et statuts de test documentés. Pas de vote électronique prétendument juridiquement qualifié.

### Lot 3 — Activités
- Sections, disciplines, groupes et catégories, saisons, historique et affectations ; catalogue/éligibilité, campagnes et formulaires, dossiers/inscriptions, capacités, demandes et résultats.
- Agenda/sessions, présences, progression, passage de grade distinct de l'attribution. Premier parcours public minimal connecté au domaine, droit d'audience et pièces privées.
- P1/P3/P4/P5 sans fork ; T08–T10. Préparer engagement financier via contrat, jamais une fausse confirmation de paiement.

### Lot 4 — Finance
- Référentiel comptable validé pour profil concerné, tarification versionnée, créances distinctes, paiement/allocations, reçus, rapprochement et écritures exactes.
- Budget et analytique, dons/subventions/fonds, contrôle dépenses, clôture/corrections et droits CAC ; moteur fiscal avec sources et période, espèces conditionnelles.
- Paiement partiel/groupé, dette isolée, doublons et concurrence, restrictions fonds, clôture et rapports, T05/T11–T14/T23. Pas d'encaissement réel si qualification/autorisation manque.

### Lot 5 — Site public, communication et documents
- CMS configurable (charte, pages, blocs, navigation, articles et agenda), publication et audiences ; connexion, inscriptions et parcours famille opérationnels.
- Modèles versionnés et numérotation, notifications locales/SMTP et file durable, preuves et confidentialité. Français/arabe RTL, mobile et accessibilité.
- T09/T15/T22, compléments de sécurité. Pas de simple façade faisant semblant de fonctionner.

### Lot 6 — Serveur commercial
- Catalogue/offres et tarifs versionnés, clients habilités, commande/contrat, confirmation fiable du paiement, registre licence et téléchargement.
- Signatures et clé privée séparée, droits et compatibilité version/paquet, transfert, renouvellement, indisponibilité, lecture/export en fin de licence selon contrat. Support et traces. Licence longue non activée sans validation juridique.
- Tests croisés et idempotence T17–T19/T24 ; portails et paiements simulés clairement en test. Pas d'activation de service commercial sans G4.

### Lot 7 — Industrialisation
- Qualification H01–H12 cPanel/VPS réel, CI complète, migration N-1 et sauvegarde/restauration, documentation installation/administration, réversibilité, qualité et sécurité, accessibilité, charge mesurée.
- Matrice de recette multi-profils, anomalie/régression, conformité réglementaire et preuve. G3 puis G4 distinctes ; pas de release commerciale sans les conditions.

## 3. Registre des preuves externes (non résolues par la documentation)

| ID | Condition | État | Jalon |
| --- | --- | --- | --- |
| E01 | Textes consolidés, statuts et qualification par profil, obligations et régimes particuliers | À vérifier avec compétence juridique | Avant implémentation des contrôles concernés et G4 |
| E02 | Plan comptable détaillé, modalités espèces et fiscalité, modèles/déclarations, validation comptable/CAC | À vérifier | Avant contrôle/activation financière concernée et G4 |
| E03 | Formalités données personnelles, conservation, transferts, responsables et prestataires | À vérifier | Avant traitement réel |
| E04 | Qualification cPanel/VPS, résidence données, quotas, tests H01–H12 | À tester sur environnement réel autorisé | Avant promesse compatibilité/G3 |
| E05 | Vendeur, domaine/marque, hébergement et formalités de commerce électronique | À vérifier | Avant vente/G4 |
| E06 | Prestataire de règlement, conditions réelles, fiscalité commerciale, contrats, durée longue, prix et SLA | À déterminer et valider sur faits réels | Avant vente/G4 |
| E07 | Charge, sécurité et accessibilité, migration/restauration, compatibilité et recette V1 | Non exécutés | G3 |

Les exigences non qualifiées ne s'activent pas par défaut. Les preuves doivent être identifiées (référence officielle/avis compétent ou test réel daté). Un déblocage de code ne lève pas automatiquement E01–E07.

## 4. Suivi permanent des travaux

État autorisé : documenté / non lancé / en cours / bloqué / terminé avec preuve / reporté justifié / hors périmètre. Chaque lot maintient sous ce tableau ou dans une fiche liée : ID tâche, exigence, état, branche/PR/commit, test/CI et résultat, date, anomalie/dette, reste à faire et raison du report. Référence plutôt que duplication. À chaque fin de lot, bilan fait/découvert/corrigé/reporté/restant et preuve. Une CI verte sans test du périmètre n'est pas une preuve suffisante. Pas d'estimation arbitraire d'avancement par % ni promesse de date.

## 5. Hors périmètre et reports

NASSIJ Connect : identité fédérée et réseau facultatif plus tard, sans centralisation présente. Gestion ligues, fédérations ou clubs professionnels exclue pour produit distinct. Application mobile native, intégrations optionnelles et extension avancée après besoin réel. Aucun développement, achat, hébergement, déploiement ni ouverture commerciale au titre de cette préparation.

## 6. Premier mandat à donner à Codex

Après autorisation explicite : commencer seulement le lot 0, lire AGENTS et CDC directeur, qualifier la stack et l'état réglementaire de ce qui sera implémenté, documenter ADR et tests, créer la base des deux applications et une tranche d'installation minimale testée, sans anticiper les lots suivants ni déployer de production. Rapport et preuve au registre ; intégrer sous CI verte et autorisation de fusion appropriée. Le mandat n°001 a été reçu, la branche `lot-0/socle` part de `f917421`.

## 7. Suivi du mandat n°001

Branche `lot-0/socle`, base `f917421970edc244fd24e639e487425f3f4acccb`. Plan d'exécution : qualifier l’outillage, verrouiller le modèle et les contrats, tester une tranche d'installation, étendre la recette aux cinq organisations, puis soumettre la branche à la CI.

| Tâche | Prévu et réalisé | Découverte, correction ou reste | Contrôle |
| --- | --- | --- | --- |
| 0.1 | Node 22, TypeScript, npm verrouillé, Fastify, mysql2 et MariaDB 11.4 | La machine fournit Node 24 par défaut, la recette cible utilise Node 22. cPanel demeure E04 | ADR-001, installations npm reproductibles |
| 0.2 | Deux paquets, configurations, comptes SQL, domaines et processus | L'identité de base est vérifiée avant toute écriture dans les tables du domaine | Démarrage des deux paquets et refus d'une base étrangère |
| 0.3 | Identité, statuts, capacités, périodes, administrateur et audit | Verrou singleton contre l'installation concurrente et empreintes contre les migrations modifiées | T21 et concurrence de finalisation |
| 0.4 | Catalogue, versions, sources, preuves et règles applicables | Les profils en attente ou à versions ambiguës sont bloqués. L'applicabilité juridique de production reste E01 | T01, tests des cinq organisations fictives |
| 0.5 | Assistant, licence locale, cohérence et finalisation atomique | Configuration SQL hors navigateur. L'émission en recette est dédiée et distincte | Formulaire réel, API, déconnexion du serveur d'émission |
| 0.6 | Authentification, sessions, origine, audit, erreurs et espace privé | Le compte d'installation n'a que l'accès technique. MFA, qualification des traitements et audit ASVS restent ouverts | T02/T20, refus HTTP et cloisonnement |
| 0.7 | Écrans FR/AR, RTL, responsive et amorce de personnalisation | Contrôles automatisés ciblés, évaluation WCAG et audit utilisateur à compléter | T22, clavier et axe dans le parcours |
| 0.8 | Service de licences et contrat v1 signé, clé publique locale | Émission commerciale, paiement, portail et politique de renouvellement reportés au lot 6 | T18/T19 et test hors ligne |
| 0.9 | Workflow documentation, liens, sécurité, qualité, builds et recette | Deux jobs réussis après passage du dépôt en public | [Workflow Lot 0](.github/workflows/lot-0.yml) |

### Registre d'anomalies et vérifications ouvertes

- N0-01 — Le test sur sources TypeScript utilisait une syntaxe non effaçable par Node. Correction apportée et vérification de cette contrainte ajoutée au typecheck.
- N0-02 — Les deux bases ne peuvent partager les objets SQL. Vérification de domaine, délimitation des accès SQL et migration répétée vérifiées dans la recette.
- N0-03 — La démo ne prouve aucun régime de production. Les règles référencées en attente et les licences fictives restent isolées jusqu'aux preuves E01–E03.
- N0-04 — H01–H12 sur cPanel/VPS, conformité ASVS/WCAG complète et politique de restauration des fichiers privés restent ouvertes. L’essai local ne qualifie pas l’hébergeur.
- N0-05 — La session technique est limitée au lot 0. L'enrôlement MFA, la récupération nominative et la révocation liée aux mandats relèvent de la tranche identité du lot 1.
- N0-06 — Le lot 0 met en place les points d'entrée des deux paquets. La signature des distributions commerciales et la chaîne de publication relèvent des lots 6 et 7.

### Preuves locales disponibles

Sur Node.js 22.24.0, MariaDB 11.4.14 et Chromium, les cinq tests unitaires/contrats et les huit résultats de la suite d'intégration sont réussis. Le parcours Chromium traverse l'assistant, la connexion et le journal sur une fenêtre mobile. La vérification axe ciblée et le contrôle clavier passent. Le parcours navigateur a révélé une association de libellé de sélection imprécise et un en-tête de politique de provenance qui empêchait un formulaire local valide. Ces deux points sont corrigés et couverts par le parcours.

La sauvegarde logique associative a été restaurée dans une base distincte avec récupération des six profils, des deux versions de migration et d'une référence juridique fictive, puis réexécution idempotente des migrations. Les deux paquets compilés démarrent indépendamment. L'audit npm local rapporte zéro vulnérabilité connue et le scan Gitleaks de la modification ne signale aucun secret.

### Références de livraison et état GitHub

- [PR #1](https://github.com/neo-rakk/NASSIJ/pull/1), base `main`. Code qualifié localement au commit [a13a59f](https://github.com/neo-rakk/NASSIJ/commit/a13a59f8fd1358497c3b4143d34004d56e03d2a5).
- N0-07 — Résolu pour le lot 0. [La première exécution](https://github.com/neo-rakk/NASSIJ/actions/runs/51854728545) avait échoué avant allocation des runners avec une annotation de facturation GitHub. Après passage du dépôt en public, [la relance](https://github.com/neo-rakk/NASSIJ/actions/runs/51854844909) a exécuté et validé les deux jobs sur le commit `943025c`. La revue et l’autorisation de fusion restent requises.

## 8. Consolidation du lot 0 — mandat n°002

Base auditée `d7c98fd`. Périmètre de la [PR #1](https://github.com/neo-rakk/NASSIJ/pull/1). Le mandat consolide la distribution et la recette du lot 0. La qualification réglementaire réelle, la qualification d’hébergement et les lots suivants restent des portes distinctes.

| Anomalie ou risque | Origine | Correction et preuve | État |
| --- | --- | --- | --- |
| N0-08 — Socle dépendant de la licence | Audit du mandat n°002 | Le contrat v2 réserve les options aux services commerciaux. Une licence v2 sans option permet audit, exercices applicables et export. Un profil interdit une saison même sous licence comprenant des services. Primitives de classification et recette MariaDB | Corrigé |
| N0-09 — Clés locales et cycle incomplet | Audit du mandat n°002 | Ancres de production livrées par version éditeur, documents vérifiés et séquences protégées. Rotation, dates, révocation et transfert testés avec clés éphémères. Renouvellement transactionnel et export testé après expiration ou invalidité | Corrigé dans le socle. Les véritables ancres et procédures éditeur restent à qualifier |
| N0-10 — Qualification modifiable en base | Audit du mandat n°002 | Publication signée, contrôle des intervalles, sources et contradictions, stockage immuable des contextes. Refus d’une qualification SQL seule, d’une réécriture et d’un retour de version. Retrait préservant l’export historique | Corrigé dans le socle. Aucune qualification réelle revendiquée |
| N0-11 — Limitation et exploitation | Revue ciblée | Limitation persistante par identifiant pseudonymisé, proxy de confiance explicite, révocation des sessions, stockage et erreurs minimisés. Recette des deux paquets et reprise de migration 003 depuis les migrations historiques | Corrigé pour le périmètre testé. H01–H12 réel et audit complet restent ouverts |
| N0-12 — Visibilité publique | Décision du porteur avant le mandat n°002 | Précautions consignées dans D-027. Contrôles de secrets et séparation des clés de recette et de production | Documenté. Politique de distribution sous contrôle du porteur |

Les éventuelles pièces jointes métiers, la restauration des fichiers privés, l’activation commerciale réelle, la rotation d’une ancre réelle et la qualification juridique exigent leurs preuves propres. La revue indépendante et l’autorisation de fusion sont des jalons distincts de la CI.

La recette locale sur Node 22.24.0, MariaDB 11.4 et Chromium a validé huit tests unitaires et de contrat et neuf résultats d'intégration. Les migrations historiques sont identiques à la base d'audit. Une restauration logique a confirmé la récupération des trois entrées de migration, d'un historique de licence fictif et d'un point de contrôle de publication, suivie d'une réexécution idempotente.


## 9. Clôture du lot 0 et lot 1

La conclusion favorable de l’audit indépendant du commit `cc61d34` a été transmise par le porteur. La [PR #1](https://github.com/neo-rakk/NASSIJ/pull/1) a été fusionnée par son autorisation. Le tag [lot-0](https://github.com/neo-rakk/NASSIJ/tree/lot-0) désigne `19788b77adf7d9d4e1a6996f0975f6c122df2229`, avec la [CI de fusion](https://github.com/neo-rakk/NASSIJ/actions/runs/51864026076) réussie. Les anomalies N0 restent tracées aux sections précédentes. La clôture est une validation de réalisation et de recette. Les portes G3 et G4 restent distinctes.

Le [lot 1](docs/architecture/lot-1-recette.md) est suivi dans [l’issue #2](https://github.com/neo-rakk/NASSIJ/issues/2). Son découpage 1A à 1D lie l’identité nominative, les habilitations, la mutation familiale et les contrôles de continuité.

| Vigilance ou anomalie | Origine et traitement | Critère de validation |
| --- | --- | --- |
| N1-01 — Contexte réglementaire obsolète entre processus | Audit du lot 0. Garde transactionnelle partagée par édition des publications et écritures métier, vérification de licence et de version de profil. Une requalification explicite est requise si la version applicable a changé | Le processus conservant une ancienne publication ne peut écrire après l’avancement du point de contrôle. Les retraits de droits restent possibles indépendamment de la licence |
| N1-02 — Archives lors d’une publication absente ou illisible | Audit du lot 0. Reprise locale séparée du démarrage HTTP, contrôlant installation, compte nominatif, MFA, mandat d’archives et référence d’incident | L’archive de secours s’écrit hors de l’application, en mode privé, avec journal. Aucune écriture métier ou export de secrets |
| N1-03 — Incertitudes sur représentation et compétence | E01/E03, accès aux textes officiels refusé dans l’environnement. Les titulaires et preuves restent à qualifier dans l’organisation, sans déduction liée au titre ni au payeur | Recette fictive avec preuves distinctes. Qualification juridique et ANPDP préalable pour un usage réel |
| N1-04 — Rejeu et révocation | Un code TOTP ne peut servir deux fois. Les mutations, révocations et récupérations affectant les droits retirent les sessions pertinentes. Les permissions datées sont recalculées côté serveur | Test du rejeu, des délégations, des conflits d’intérêts et de la révocation |
| N1-05 — Qualification avant production | Ancres de production, profils réels, cPanel/VPS H01–H12, audit ASVS et WCAG complets, restauration complète des fichiers privés et des données | Preuves externes requises. Les recettes logicielles ne lèvent aucune de ces réserves |

| N1-06 — Unicité de liaison sur MariaDB | La première définition de colonne calculée dépendait du remplissage des champs CHAR. La migration 004 normalise le résultat de la colonne indexée | Migration neuve et reprise depuis 003 sur MariaDB validées |

La recette sur Node 22.24.0 et MariaDB 11.4 couvre dix tests unitaires et de contrat, ainsi que neuf scénarios d’intégration rapportés dans dix résultats avec la suite parente. Les scénarios comprennent la récupération après perte du facteur, le conflit d’intérêts, le transfert concurrent, la conservation des comptes, sessions et historique après migration, les cinq profils fictifs, les deux applications autonomes et les parcours Chromium. Le nouvel audit indépendant reste une porte à franchir sur la PR du lot 1.

## 10. Consolidation du lot 1 sur la PR #3

| Registre | Comportement initial et cause | Risque et résolution | Preuves et limites |
| --- | --- | --- | --- |
| N1-07 — Récupération | Récupération et validation du facteur passaient par le contrôle des mutations métier | Rupture possible de l’accès aux archives. Procédure locale autorisée, billet dédié, MFA et invalidation des anciens accès, sans modification des habilitations | Recette licences valide, expirée et invalide, publications indisponibles, accès légitime restauré et mutations refusées |
| N1-08 — Représentation | La consultation pouvait se satisfaire de la famille de destination | Visibilité résiduelle. Mêmes preuves côté serveur pour tous les périmètres, séparation de consultation et paiement, retrait des droits au départ | Recette des expirations et retraits origine/destination, de la nouvelle connexion, du retour et des accès personnels |
| N1-09 — Fondements des décisions | Seule la première habilitation était historisée | Perte de traçabilité et substitution possible. Instantané complet, revalidation exacte et réexamen explicite | Recette globale, multi-périmètres et délégation, remplacement ou retrait d’un fondement et exécution concurrente |

Voir le [rapport N1-07 à N1-09](docs/architecture/lot-1-consolidation.md) et la [migration 005](apps/nassij/migrations/005-identity-consolidation.sql) pour les fichiers, le traitement de reprise des historiques et les tests. La PR #3 reste soumise au nouvel audit indépendant et à l’autorisation explicite du porteur. Les portes E01–E07 et H01–H12 restent distinctes de la consolidation.

Recette locale de consolidation sur Node 22.24.0 et MariaDB 11.4 : 10 tests unitaires et de contrat, 11 scénarios d’intégration (12 résultats avec la suite parente), cinq installations fictives, contrôles FR/AR RTL et démarrage indépendant des deux paquets. La migration 005 préserve les quatre migrations précédentes et les lignes historiques de la recette. L’audit npm ne signale aucune vulnérabilité connue et Gitleaks ne signale aucun secret.

## 11. Clôture du lot 1

La [PR #3](https://github.com/neo-rakk/NASSIJ/pull/3) a été fusionnée par le porteur après audit du commit `f5cf4d7`, au commit `9c9d573`, dont le contenu est identique à la base auditée. La [CI après fusion](https://github.com/neo-rakk/NASSIJ/actions/runs/51871026022) est réussie et [l’issue #2](https://github.com/neo-rakk/NASSIJ/issues/2) est close. Le tag `lot-1` sur `9c9d573` reste à pousser par le porteur : la politique de l’environnement de développement a refusé cet envoi.

## 12. Lot 2 — Gouvernance associative

Suivi dans [l’issue #4](https://github.com/neo-rakk/NASSIJ/issues/4) et le [contrat de réalisation](docs/architecture/lot-2-gouvernance.md).

| Sous-lot | Livré | Preuve |
| --- | --- | --- |
| 2.1 Référentiel statutaire | Règles versionnées, sourcées, refusées en production si non qualifiées | `tests/governance.test.ts` |
| 2.2 Organes et composition | Organes, qualités votantes ou consultatives, historique | Intégration MariaDB, CSA et association |
| 2.3 Fonctions et mandats | Terme, vacance, intérim, remplacement, habilitations explicites et révocation, passation | Idem, avec concurrence et délégation |
| 2.4 Réunions | Convocation, liste figée, preuve de transmission, présence, procurations, quorum, seconde convocation | Idem |
| 2.5 Résolutions et PV | Décompte, scrutin secret, élection, organe compétent, approbation par une seconde personne, empreinte | Idem |
| 2.6 Espace responsable | Fonctions, obligations sourcées, échéances, documents attendus, passations, FR et AR | Axe et largeur 360 px sur Chromium |

| Anomalie | Cause | Correction et critère d’acceptation |
| --- | --- | --- |
| N2-01 — Référence erronée dans ADMIN-GOUV-001 | La déclaration des changements sous 15 jours était rattachée à l’art.4 de l’annexe du décret 15-74 puis déplacée à tort en art.13 | Rétablie en art.4 de l’annexe (QJ-01, [JO n°11/2015, p.24](https://www.joradp.dz/FTP/jo-francais/2015/F2015011.pdf), colonne de gauche). Qualification juridique toujours requise |
| N2-02 — Test d’enrôlement instable | Le code TOTP du pas précédent pouvait expirer au passage d’une frontière de 30 secondes | Les tests attendent le pas suivant près de la frontière. La fenêtre du serveur est inchangée |
| N2-03 — Débordement à 360 px de la page de réunion | Empreinte et identifiants longs non sécables | Césure autorisée ; contrôle de largeur en français et en arabe |
| N2-04 — Contournement des modes d’attribution | Désignation acceptée sans décision ; élection peu contrôlée | Modes et organe compétent par fonction ; décision définitive, éligibilité et non-réutilisation contrôlées |
| N2-05 — Délais de convocation incomplets | Délai contrôlé à la préparation seulement | Délai vérifié sur la transmission ou la réception, et à l’ouverture |
| N2-06 — Obligations réglementaires non protégées | Marquage local « vérifié » suffisant | Contraintes issues de la publication signée ; configuration contraire refusée |
| N2-07 — Cohérence temporelle | Pas de règle pour les processus en cours lors d’un changement | Version conservée, réexamen explicite, aucune substitution silencieuse |
| N2-08 — Isolation entre organes de même type | Organe désigné par son code | Identifiant d’instance pour décisions, obligations et droits |
| N2-09 — Preuve et intégrité des PV | Empreinte limitée au texte et aux résolutions | Dossier probant canonique, vérifiable, et rectification historisée |
| N2-10 — Suspension incomplète | Certaines opérations ignoraient la suspension | Un seul contrôle pour tous les droits tirés d’une fonction ; restauration réévaluée |
| N2-11 — Réception non complétable | Aucune écriture possible après l’envoi | Réception ajoutée ensuite, envoi conservé, rectification motivée et tracée |
| N2-12 — Décision exécutée sans preuve vérifiée | PV approuvé suffisant | Dossier présent et concordant exigé ; réexamen documenté ; aucun droit avant vérification à la date d’effet |
| N2-13 — Prise d’effet sur une décision remplacée | La prise d’effet ne rejouait qu’une partie des contrôles de l’enregistrement | Un seul jeu de contrôles pour les deux moments ; décision remplacée, invalidée ou devenue inapplicable refusée, sans aucun droit |
| N2-14 — Mandats différés antérieurs à la migration 009 | `effect_pending` initialisé à `FALSE` : leurs habilitations programmées s’ouvraient seules | Migration 010 : habilitations neutralisées sans suppression, mandat soumis à la vérification à sa date d’effet |

Causes, risques, choix, tests et limites détaillés : [rapport de consolidation](docs/architecture/lot-2-consolidation.md).

Au 26 décembre 2026, le tag `lot-1` est toujours absent du dépôt distant (seul `lot-0` y figure). Son envoi sur `9c9d573` revient au porteur.

Différés, avec leur motif :

- Catalogue des contraintes légales à qualifier et publier par l’éditeur : le mécanisme est livré, aucune publication réelle ne qualifie encore la gouvernance, qui reste donc fermée en production.
- Interface sécurisée, accessible aux dirigeants non techniciens, pour configurer les statuts, attribuer les habilitations et déposer les preuves : ces actes restent réservés à la commande locale.
- Aucune fin automatique des mandats à la fin d’une adhésion : la règle de chaque fonction demande un réexamen ou suspend l’accès informatique. La fin du mandat reste un acte explicite.
- Commissions des finances, règlements intérieurs détaillés et pièces jointes aux PV : les fichiers relèvent du lot documentaire.
- Notifications sortantes (courriel, SMS) : lot communication. La transmission est ici prouvée par sa référence.

Restent ouverts avant tout usage réel : les réserves N1-05, la qualification juridique des référentiels (statut-type CSA, loi 12-06), la valeur des procurations et du vote prépondérant pour chaque profil, et la signature électronique.

## Audit de synchronisation — 26 décembre 2026

[Rapport d'audit](docs/architecture/lot-2-audit-synchronisation.md) : N2-13 confirmé sur relecture ciblée et CI du commit 224d159 ; N2-14 futur conforme en recette ; N2-15 bloquant (mandats différés déjà commencés non vérifiés) et QJ-01 (citation art.4, pas art.13) à corriger avant fusion de la PR #5. Nouveau référentiel main f832223 synchronisé, aucune modification de code. Matrice des éditions EDITIONS-001 et ACTIVATION-001 à intégrer dans l'évolution versionnée du contrat et les recettes des lots concernés ; centre de configuration CFG-01–13 à développer dans la tranche préalable/concomitante au lot 3. Pas de démarrage lot 3 ni production sans décision et preuves requises.

## Clôture technique du lot 2 — N2-15 et QJ-01

| Point | État |
| --- | --- |
| N2-15 — mandats différés commencés sans vérification | Corrigé et intégré (migration 011, examen des actes dépendants) ; preuves dans le [rapport de consolidation](docs/architecture/lot-2-consolidation.md) |
| N2-16 — périmètre et impartialité des réexamens | Corrigé, testé et intégré (D-037) ; avis d’audit favorable transmis par le porteur |
| QJ-01 — citation art.4 de l’annexe du décret 15-74 | Corrigée et intégrée ; qualification juridique toujours requise |
| Fusion de la PR #5 | Faite le 26 décembre 2026 sur autorisation du porteur, merge commit `f14e057c6e2ee065df400d9078ca3bb59201c612` |

## Lot 3 — Activités et inscriptions (26 décembre 2026)

| Point | État |
| --- | --- |
| Sections, groupes, affectations, séances, présences | Développé et testé sur données fictives |
| Campagnes, dépôt public avec pièces, suivi, instruction | Développé et testé sur données fictives |
| Grades et examens (CSA) | Enregistrement et campagne ; règles fédérales à qualifier |
| Qualification données personnelles (conservation, santé, information) | **À faire avant toute ouverture publique réelle** |
| Paiements | Justificatif déclaré seulement ; encaissement au lot 4 |
| N3-01, 02, 03, 05 (doublons, critères, mineurs, pièces) | Testé sur données fictives, en attente d'audit |
| N3-04 (lien inscription–finance) | Non commencé sur cette branche |
| Intégration | Branche `lot-3/activites`, dépendante de la PR #5 ; audit attendu |

Détail : [lot 3](docs/architecture/lot-3-activites.md) et [consolidation après audit](docs/architecture/lot-3-consolidation.md) (N3-05 traité en partie, N3-04 au lot 4).

## Administration des règles — première tranche (26 décembre 2026)

Consultation sourcée, proposition, approbation et application tracée des paramètres statutaires de gouvernance ; branche `config/administration-regles`, audit attendu. NC-01 (entrée en vigueur différée validée par une personne) et NC-02 (hiérarchie et `/configuration`) sont réalisés en recette ; versions des statuts, préférences et rappels restent à faire. Détail : [administration des règles](docs/architecture/configuration-regles.md).

## Lot 4 — Finance, première tranche (26 décembre 2026)

Créances, règlements non monétaires, dépenses, fonds affectés, journal et balance sur `lot-4/finance` ; audit attendu. Plan comptable, fiscalité, cosignature, budget et états officiels **ouverts**. Détail : [lot 4](docs/architecture/lot-4-finance.md).

Consolidation (N3-04, N4-01 à N4-04) réalisée en recette le 26 décembre 2026, audit attendu : [rapport](docs/architecture/lot-4-consolidation.md). Restent ouverts : états officiels, fiscalité, cosignature CSA, import de relevés.

## Fondations commerciales et serveur de licences (26 décembre 2026)

Suivi d'ensemble après audit : [rapport consolidé](docs/architecture/rapport-final-consolidation.md).

| Point | État |
| --- | --- |
| Matrice consolidée Gratuit / Pro (EDITIONS-001 §6) | Développé, en attente d'audit |
| Moteur central d'éditions et contrôle serveur CSA = Pro | Testé, en attente d'audit |
| Contrat v3, activation par domaine, baux, libération, révocation | Testé en recette, en attente d'audit |
| Espace web éditeur avec double authentification (D-072) | Testé en recette, en attente d'audit |
| Distributions signées et assistance (D-071) | Testé en recette ; aucun paquet réel publié |
| Mesures locales de ressources et correction de la file d'attente SQL | Mesuré hors cPanel ; hébergement gratuit visé non qualifié (Node.js non annoncé) |
| Pages client du portail FR/AR (inscription, commandes, clé, renouvellement, libération) | Testé en recette (navigateur, accessibilité), en attente d'audit ; MFA et notifications non faits |
| Bail de 7 jours, renouvellement quotidien, avis de révocation, libération vérifiée ou forcée, continuité à clé hors ligne (D-070, D-073) | Testé en recette, en attente d'audit ; succession, déclenchement et migration à formaliser avant commercialisation |
| Registre des versions acquises, offertes, remplacées, archivées (D-074, NL-03) | Testé en recette, en attente d'audit |
| Droits de la matrice par un contrôle serveur unique (NL-04) ; essais sans blocage par un tiers (D-075) ; comptes clients : vérification, récupération, sessions, avis (D-076), double authentification obligatoire et téléchargements après échéance (D-077) | Testé en recette, en attente d'audit ; envoi réel de courriels à qualifier sur l'hébergement |
| Comptes, commandes, rapprochement manuel (API) | Testé en recette, en attente d'audit |
| MFA des comptes clients, notifications, paiement en ligne | Non commencé |
| Clés de production, essai sur hébergement cPanel | Non commencé |

Branche `socle/editions-activation`, dépendante de `lot-4/finance`. Détail : [ADR-006](docs/architecture/ADR-006-activation-baux.md).

## 13. État de `main` après consolidation — 26 décembre 2026

Depuis le mandat du porteur du 26 décembre ([D-078](docs/06-DECISIONS.md)), les sections précédentes restent l'historique des lots ; cette section fait foi sur l'état.

PR #5, #7 à #10 puis #14 à #22 des chantiers intégrées dans `main` par commits de fusion, CI verte sur `main` à `801a3d9` (PR #22 ; après #15, la CI de `main` avait été arrêtée par sa limite de temps, relevée par la PR #20). « Intégré et testé » désigne le niveau 1 : ni validation de la V1, ni autorisation de production.

| Chantier | Intégré et testé | Reste à faire |
| --- | --- | --- |
| Identité, familles, adhérents (lots 1 et 3) | identité unique, NIN protégé, consentements, admission par un moteur unique, espace famille et inscription depuis le compte | fusion de fiches, antivirus réel, durées de conservation |
| Gouvernance (lot 2) et configuration | mandats, réunions, votes, propositions de règles, suspension en cas de doublon | écran de réexamen, rappels, tableau des échéances |
| Activités et inscriptions (lot 3) | sections, groupes, offres, dossiers, affectations ; inscription depuis le compte | parcours en ligne complet, envoi des rappels |
| Finance (lot 4) | créances, encaissements rapprochés, clôtures, règlement obligatoire, tarifs ([D-090](docs/06-DECISIONS.md)) | états officiels, fiscalité |
| Éditions et licences (lot 6) | Gratuit/Pro, activation par domaine, portail client, espace éditeur, distributions signées | clés et paiement de production, fonctions Pro |
| Administration et exploitation (B1) | tableau de bord des responsables `/dashboard` : échéances de gouvernance, dossiers, présences à saisir, séances, qualifications à renouveler, campagnes qui ferment | échéance et renouvellement des adhésions, espace par section, documents de l’association |
| Documents et communication (lot 5) | site public, actualités, pages, charte, sections présentées ([détail](docs/architecture/lot-5-site-public.md)), messages, notifications, avis par courriel et contact ([détail](docs/architecture/lot-5-communication.md)) | documents, envoi réel chez un hébergeur, audience par famille |
| Industrialisation (lot 7) | CI, MariaDB, navigateur, montée des migrations ; paquets cPanel/VPS et contrôles d’installation ([détail](docs/architecture/installation.md)), sauvegarde chiffrée et restauration, [mesures de ressources](docs/architecture/rapport-ressources.md) à vide | installation, mise à jour et restauration sur cPanel/VPS réels, mesures sur base remplie, recette multi-profils |

### Registre des anomalies

Aucune anomalie P0 ou P1 connue ouverte. Depuis le dernier audit, la PR #10, les correctifs de doublon et de règlement obligatoire et les PR des chantiers n'ont pas eu d'audit indépendant.

| Priorité | Constat | Conséquence | Traitement prévu |
| --- | --- | --- | --- |
| P2 | Espace famille : un dossier déposé par le formulaire public n'apparaît dans le compte qu'après son acceptation | suivi par le code du foyer jusque-là | rattachement d'un dossier par son code, chantier C |
| P2 | Espace famille : rappels affichés seulement, aucun envoi | une demande de complément peut passer inaperçue | communication, chantier A |
| P3 | Espace famille : cinquante dossiers au plus par personne ; pas de pagination | confort | à la demande |
| P2 | Affectations antérieures et règlements contrepassés : listés aux finances, sans traitement guidé ; le rapprochement d’identités multiples peut y signaler à tort une affectation | suivi manuel | chantier B |
| P2 | Réexamen `resolution.recount` sans écran ; mandat issu d'une décision suspendue non signalé sur sa fiche | intervention de l'opérateur | chantier B |
| P2 | Communication et avis : aucun envoi réel de courriel essayé chez un hébergeur | délivrance non démontrée | chantier A, sur hébergement réel |
| P2 | N3-05 : antivirus réel non essayé | pièces jointes non qualifiées | chantier C1 |
| P2 | N4-04 : états officiels et fiscalité ; NC-01/02 : rappels et échéances | fonctions partielles | chantiers C2 et C3 |
| P2 | Licences : le portail ne reçoit pas les pièces d’une demande gratuite mise à l’examen ; elles passent par l’assistance | traitement manuel | à prévoir avant ouverture |
| P2 | Licences : adresse non vérifiée | voir [rapport-licences](docs/architecture/rapport-licences.md) | avant ouverture de la production |
| P2 | Reprise : les mandats vérifiés ne s’appliquent que par la commande opérateur, comme le rattachement d’un bureau à sa section | intervention sur le serveur | écran à prévoir |
| P3 | Reprise : bascule « nouvelle » vers « existante » sans retour ; l’opérateur local peut vérifier sa propre déclaration en changeant de référence ; une obligation vérifiée puis contestée reste listée | traçabilité, pas de droit indu par le web | à la demande |
| P3 | Indicateurs agrégés (D-085) : deux relevés à des dates différentes, ou un taux de 0 ou 100 %, peuvent renseigner sur une personne | confidentialité limitée | audit au jalon |
| P3 | Recette MariaDB : séparer les scénarios métier de la suite « T01/T02 lot 0 », dont la tentative initiale de CI main sur `01231a0` a atteint la limite de 420 s | CI lente, échecs possibles par dépassement | observer les deux durées après découpage |
| P3 | Paiement partiel non configurable ; alerte des doublons recalculée à la lecture ; points P3 des licences | confort et performance | à la demande |

### Réserves avant production

Qualification juridique, comptable et données personnelles (E01 à E03), hébergement en Algérie et cPanel/VPS réels (E04), vente et paiement (E05, E06), clés de production. Les fonctions non qualifiées restent fermées.

### Migrations

Instance : `001` à `019`, `021` à `026` et `028` à `036` (`020` et `027` inutilisées, à ne plus prendre) ; prochaine `037`. Serveur de licences : `001` à `008` ; prochaine `009`. Numéros attribués par le coordinateur d'intégration.

PR #24 à #31 du lot UI/UX (§14) intégrées ; CI verte sur `main` à `51ff0a8`. Elles n'ont pas eu d'audit indépendant.

## 14. Lot UI/UX V1

- Fil A (27 décembre 2026) : système de design partagé, gabarit connecté (menu selon les droits, en-tête, mobile,
  français et arabe), tableau de bord en blocs. Voir [interface](docs/architecture/interface.md). Logos officiels français et
  arabe intégrés. Restent : la refonte écran par écran (fils B, C, D) et le dossier de validation graphique.
- Fil D (27 décembre 2026) : serveur de licences servi depuis un sous-répertoire ; site commercial (présentation,
  fonctionnalités, tarifs, documentation, aide, inscription) et espaces client et éditeur par rubriques, sur le
  système de design. Assistant
  d'installation en sept étapes (prérequis, licence, profil, organisation, périodes, administrateur, finalisation),
  reprise de la saisie sans les secrets. Reste : le dossier de validation graphique. La licence signée se colle encore
  dans l'assistant : l'activation du domaine reste en ligne de commande.

## 15. Reprise de l'existant (D-100)

- Première tranche (27 décembre 2026, migration 026) : choix du parcours dans l'installateur, dates réelles, centre de reprise par domaine, registre de provenance et de vérification, protection des domaines non clos ; recette sur une association et un CSA.
- Deuxième tranche : mandats en cours déclarés, vérifiés puis appliqués, habilitations initiales, vacances à leur date réelle, obligations en retard (D-102).
- Imports CSV/Excel : vérification sans écriture puis enregistrement tout ou rien pour adhérents, sections et groupes, grades, qualifications, créances, soldes d’ouverture et budgets (D-105, D-106).
- Registres du patrimoine, des documents et archives et des dettes envers des tiers, avec import (D-108, D-109, D-116) ; rattachements familiaux déclarés sans ouvrir de droit (D-117). Le fichier ne stocke aucune pièce et les dettes ne passent aucune écriture.
- Restent : les domaines non couverts, listés dans [reprise-imports](docs/architecture/reprise-imports.md). Voir [REPRISE-001](docs/cdc/REPRISE-001.md).

Les PR #32 à #54 utiles sont intégrées (#36 et #37 remplacées par #38 et #42) ; CI verte sur `main` à `9194c33`. Elles n’ont pas eu d’audit indépendant.

Licences (D-110 à D-115, PR #46) : expiration, suspension, révocation, renouvellement et examen des demandes gratuites en cas d’anomalie ; la vente reste fermée en production. Trois paquets de recette reproductibles (PR #48, [notice](docs/architecture/recette-distributions.md)) ; aucun essai sur cPanel ou VPS réel.

Les décisions D-120 à D-122 sont utilisées (D-118 et D-119 réservées aux imports). D-123 attribuée à F1a et D-124 à F1b, D-125 à F1c ; prochaine décision libre : D-126.

## 16. Consolidation Gratuit et Pro V1

Chantier [#53](https://github.com/neo-rakk/NASSIJ/issues/53), décision D-120. Voir la [correspondance des fonctions](docs/cdc/EDITIONS-001.md). La migration 032 étend les campagnes et tarifs, en conservant les dossiers et le tarif standard des installations précédentes. Les migrations suivantes sont suivies dans la section des migrations.

Livrables du chantier : frontière ED-022/ED-053, signature ED-054, publics des campagnes et tarifs par public, page d’édition et découverte repliée, comparaison commerciale. Les extensions avancées listées dans EDITIONS-001 §6 et l’issue #47 (V1.1) suivent leurs jalons propres. La qualification de production et des hébergements réels reste ouverte.

## 17. Qualification V1 avant ouverture V1.1

Sur données fictives, suivre les écarts du [registre de qualification](docs/architecture/qualification-v1.md). Le renouvellement en ligne de l’adhésion reste dans ED-022. La migration 035 enregistre la période à renouveler sans modifier les dossiers ni périodes précédemment confirmés.

## 18. Consolidation technique V1.1

[Issue #47](https://github.com/neo-rakk/NASSIJ/issues/47) et [CARTES-001](docs/cdc/CARTES-001.md). Migrations 033 et 034 pour les cartes et contrôles. Le porteur a validé le regroupement V1/V1.1 dans main et la publication v1.1.0 comme version de qualification, sans autoriser la production. Recetter les fonctionnalités sur des organisations fictives. Les essais d’imprimante, webcam et lecteurs physiques, l’hébergement réel, la qualification des politiques de traitement et les preuves G3/G4 sont suivis séparément.


La release v1.1.0 doit provenir du commit consolidé de main. Les trois distributions de recette sont reconstruites et vérifiées par la CI ; aucune vente, collecte réelle ou mise en production n’est autorisée.

## 19. Finalisation fonctionnelle avant pilote CSA (D-122)

> **Historique du mandat initial du 27 décembre.** Pour la poursuite effective, appliquer impérativement le périmètre et l'ordre de reprise du 29 décembre en tête du document (#78 §L/M) : 46 exigences V1.1, six reports V1.2, portail/licences/installateurs avant reprise sportive et démonstration en dernier. Les descriptions ci-dessous ne constituent pas une nouvelle autorisation de lancer des lots reportés.

Le porteur demande une version fonctionnellement complète avant son essai métier dans son CSA d'aïkido. La référence est la V1.1.0 consolidée ; la [matrice EDITIONS-001](docs/cdc/EDITIONS-001.md) §2 et §8 est le registre unique des 54 exigences ED, avec état observé sur le commit de release : 17 T (fonction principale recettée), 21 P (partiel), 14 N (extension non identifiée comme livrée), 2 H (hors périmètre). Les états T ne sont pas une homologation de production. Les 12 extensions Pro avancées non livrées, le complément ED-025, les spécialisations sportives et les manques communs sont tous dans le périmètre de finalisation ; pas de report implicite après le pilote. Ne pas restreindre l'accès à la gouvernance ou aux finances nécessaires en Gratuit.

Ordre de travail : (1) audit initial et plan par ED, contrats et migrations réservés ; (2) modules sportifs et activité (ED-028/029/031/026/027), matériel et ED-025 ; (3) import, workflow, documents et rapports (ED-011/012/017/018/047/048) ; (4) finance et recouvrement (ED-032–039/042) ; (5) CMS, communications et intégrations (ED-043–046/050), serveur de licences ; (6) non-régression complète C/P/S, finition FR/AR et distributions uniques ; (7) qualification technique sur cPanel/VPS en Algérie, puis pilote CSA autorisé lorsque les prérequis sont levés. Ordre indicatif ajustable selon dépendances ; aucune mise en production ou collecte réelle implicite. Les tests automatisés fictifs accompagnent chaque lot. Pour chaque ED, noter preuve, commit, limites et statut ; aucune fonction simulée présentée comme opérationnelle. Ne pas réécrire la release v1.1.0 existante.

### 19.1 — Reprise de réalisation F1 (27 décembre 2026)

Base vérifiée via GitHub sous neo-rakk : `7aa01a6ccad2d8c8cc9d17ca11feeb3a065fe3b2` (main). Inventaire récursif non tronqué : 441 entrées. Migrations instance jusqu'à 035 (020 et 027 restent réservées), serveur licences jusqu'à 008. La répartition 17 T / 21 P / 14 N / 2 H est confirmée **dans la matrice**, pas encore par réexécution exhaustive ; la revue verticale de chaque ED reste une tâche du lot concerné. La pile existante (Fastify, MariaDB, TypeScript, HTML rendu serveur) est conservée.

| Lot | Exigences et dépendances | État et porte de sortie |
| --- | --- | --- |
| F1 | ED-019/025–031/041 ; identité, groupes, habilitations, profil et calendrier existants | F1a ED-025 ci-dessous ; F1b planification et ressources, F1c dossiers sportifs/équipes/grades/compétitions, F1d pédagogie, F1e prêts/maintenance. |
| F2 | ED-007/011/012/015–018/036/047/048 ; dépendances identité, gouvernance, archives, règles et import | À auditer par ED ; couvrir reprise des données, documents privés, demandes et automatismes autorisés ; rapports sur données sources. |
| F3 | ED-032–039/042 ; finance commune, plan comptable, créances, échéances, ventilation et outbox | À auditer par ED ; aucune confirmation de paiement sans preuve fournisseur ; qualification et dépendances externes séparées. |
| F4 | ED-043–046/050 et ED-002/049 ; communication/CMS/API, droits commerciaux et licences | À auditer par ED ; aucune simulation d'envoi ou vente réelle ; intégrations isolées et qualifiées. |
| F5 | ED-001/003–006/008–010/013–014/020–024/040/053/054 et non-régression de toutes les lignes C/P/S | Reprise V1.1, profils fictifs, sécurité, FR/AR, accessibilité, charge, sauvegarde/restauration, nouvelles distributions ; aucune release finale sans preuve. |

Les lots ne reportent aucune ligne obligatoire ; la matrice EDITIONS-001 conserve l'état de chacune. Les lignes ED-051/052 sont toujours H. Numéros de migration à partir de 036/009 attribués séquentiellement au moment des lots qui en ont besoin. F1a ne crée aucune migration.

**F1a — ED-025 (état initial P).** Le code existant `cards/pro.ts`, `cards/http.ts`, migration 034 et `cards-scenarios.ts` confirme scan, contrôle, points/zones/horaires, terminal et agrégats simples. Ajout du rapport de décisions d'accès par période glissante, zone et poste, ventilation jour/heure/motif, sans identités ni nouveaux enregistrements. Filtrage au-delà de la rétention même si la purge bornée n'a pas encore achevé son travail. Le rapport réemploie les droits ED-025 et `cards.access.manage`. Cas ajoutés : accord/refus, répétition non comptée, ancien enregistrement exclu, filtre vide, période/point invalide, tiers et vérificateur refusés, Gratuit et licence expirée refusés, AR RTL. [PR #60](https://github.com/neo-rakk/NASSIJ/pull/60), commit `866ee61`, fusion `a624ca3` ; [CI #237](https://github.com/neo-rakk/NASSIJ/actions/runs/52141402890) : qualité et MariaDB/Chromium réussis. ED-025 reste P. Essais des équipements, procédure de secours et mesure de charge sur hébergement restent ouverts.

**Anomalie F1a-01 (P2, constat sur main de départ) :** l'ancien agrégat des sept jours n'appliquait pas explicitement la durée de conservation, alors que la purge se limite à 1000 lignes par opération. Remplacement du rapport par une lecture bornée à la politique et à la période ; validation de non-régression en CI #237 réussie. Ne change pas la politique de purge ni sa qualification réelle.

**F1b — ED-026 (état initial N).** Base main après fusion #60 : `a624ca3c6d35d6bfb3257d1c5aa6db02b17e7192`. La lecture de `activities/commands.ts`, de la migration 012, du formulaire et de `activities.ts` établit la planification commune à répétition hebdomadaire ; pas de contrôle de chevauchement. Une nouvelle commande Pro réemploie le même writer et vérifie toutes les occurrences avant insertion dans la transaction existante. Intervalles de 1 à 90 jours, 52 occurrences maximum, horizon borné de deux ans ; conflit du groupe, lieu par libellé dans la même organisation ou encadrant affecté. Le formulaire FR/AR s'ajoute sans retirer la répétition commune. Tests : Gratuit refusé, tiers refusé, deuxième occurrence conflictuelle sans insertion de la première, conflit de lieu et d'encadrant, création sans conflit et interface RTL. [PR #61](https://github.com/neo-rakk/NASSIJ/pull/61) / `ea13cc49` / fusion `b860cc37`, [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52142677984), qualité et MariaDB/Chromium. Passage N→P, jamais T à ce stade. Restent catalogue des ressources, plages de disponibilité, substitutions, contraintes complexes et assistance de résolution. Aucun numéro de migration consommé.

**Écart d'audit ED-030 (T→P).** Le registre de grades, le classement et les campagnes de passage existent. Le test `activities.ts` crée une campagne et attribue/retrait séparément un grade ; aucune preuve de résultat d'examen rattaché au dossier, ni de moteur de prérequis propres au passage. Corriger la matrice, préserver l'autorité attributive indépendante et compléter avec ED-028/029/031. Ni règle d'une discipline réelle ni compétence fédérale codée en dur. Les autres états documentaires ne sont pas requalifiés sans revue verticale.

**F1c — ED-041 (état initial N).** Base main `b860cc37`. Migration additive 036 sur l'inventaire ED-040 : allocations de quantités pour prêt ou immobilisation d'entretien, référence et échéance facultative, retours partiels tracés, anti-répétition de l'identifiant d'opération, contrôle serveur et transaction sérialisée sur l'article. Une sortie d'inventaire est refusée tant qu'une allocation reste ouverte. L'historique reste consultable aux mêmes habilitations en Gratuit ou licence expirée ; restituer une allocation existante en Gratuit actif est une correction d'inventaire, pas un nouveau prêt. Aucun mouvement comptable. Scénario `import.ts` : inventaire repris, permission négative, licence Gratuit, concurrence, capacité, double envoi, retour excédentaire, restitution et interface arabe. D-125. CI à constater. ED-041 reste P : réservations futures complexes, alertes, statistiques, export exhaustif des retours et qualification des procédures restent à réaliser. La quantité non affectée ne certifie pas l'état physique.


### Pilotage parallèle D-122 — reprise du 27 décembre 2026

Base commune : `b860cc37ccf84d541703d2036572aff45bb4f026`. PR #60 et #61 fusionnées ; #62 CI initiale verte (52167180652), retenue pour correction métier. Les réservations de migrations sont provisoires ; seule la coordination peut affecter un numéro définitif. Aucune migration de production.

| Responsable | ED | Branche / PR | Migration | État, dépendances et reste |
| --- | --- | --- | --- | --- |
| A — sport | 019, 026–031 | feat/multi-a-ed026-integrite / #63 ; feat/multi-a-ed028-01 / #67 ; feat/multi-a-ed019-cadre-01 / #70 | 037 / #67 (déclaration sportive à corriger) | Correction des voies de planification et affectation ; tests de conflit, puis ressources/disponibilités et sport spécialisé. |
| B — finances | 032–039, 042 | feat/multi-b-finance-01 / #65 ; feat/multi-b-ed039-01 / #68 | 038 réservée si besoin | Recouvrement, pilotage ; automatisations à coordonner avec D, convention paiement externe non qualifiée. |
| Coordinateur — exploitation | 011,012,015–018,025,040,041,047,048 | feat/finalisation-ed041-materiel / #62 | 036 intégrée ; 040 / #66 | Quarantaine quantitative des retours, régularisation Gratuit ; CI de correction verte 52170483525, fusion d5f2758. Réservations, alertes, rapports et autres extensions restent ouverts. |
| D — communication | 043–046,050,053,054 | feat/multi-d-communication-01 / #64 ; feat/multi-d-outbox-01 / #69 | 039 / #69 | Modèles CMS bilingues puis connecteurs/API ; preuve réelle de transmission requise. |

Les autres ED communs restent sous revue explicite du coordinateur. Aucun lot n'est réputé terminé à partir du seul état CI.


**F1c — preuve de correction #62.** [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52170483525) (qualité et MariaDB/Chromium), GitGuardian vert, commit `7c22242d`, fusion `d5f2758`. Audit croisé A favorable sur capacité/quarantaine. Limite du test Pro→Gratuit : échange de jeton signé de recette, pas parcours commercial complet. Recette spécifique responsive/a11y du bureau d'allocations et retrait historiquement daté à vérifier. ED-041 demeure P.

**F1b correctif — ED-026 (#63).** Le contrôle avancé est désormais invoqué par les deux commandes de planification en Pro ; une nouvelle affectation ou un transfert d'encadrant ne peut introduire de chevauchement pendant l'intervalle réel. Gratuit conserve la commande simple. Tests conflit groupe/lieu/encadrant, transfert atomique, annulation, Gratuit et Pro ; revue croisée D favorable ; [CI initiale verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52170492989) et GitGuardian vert sur `0da472d`. [CI resynchronisée verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52171392742), GitGuardian vert, fusion `2461b249`. Les conflits historiques ne sont pas effacés ; catalogue, ressources, disponibilité, substitutions et récurrences restent à terminer.


**F1d — ED-045 (état initial N).** PR [#64](https://github.com/neo-rakk/NASSIJ/pull/64), commit initial `8a2af5e`, [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52170596346), GitGuardian vert. Trois modèles de pages FR/AR génériques, création de brouillons réutilisant le moteur de pages, garde ED-045 et droit de rédaction, publication distincte. Tests licence Gratuit/Pro, droits, doublons, validation et accessibilité FR/AR. ED-045 passe N→P après fusion : mise en page avancée, campagnes segmentées programmées et statistiques restent ouvertes. [CI resynchronisée verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52193806247), GitGuardian vert, fusion `4fd0f332`.


**F1e — ED-038 (état initial N).** PR [#65](https://github.com/neo-rakk/NASSIJ/pull/65), commit initial `d04158f8`, [CI initiale verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52170737994), GitGuardian vert et audit croisé A favorable. Portefeuille Pro : agrégats complets sur créances non soldées, tranches d'ancienneté et filtre par nature, droits financiers détaillés, pagination, règlement déclaré distinct du rapproché. Tests Gratuit/CSA Pro et ajout d'association Pro à la recette ; [CI avec association Pro verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52194005555) ; [CI sur nouveau main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52194789004), intégrée `58c43139`. Pas de relance ou sanction automatiquement déclenchée ; ED-038 N→P seulement. Restent plans de relance programmés et échéanciers assistés (dépendance outbox #69), performance grand volume à qualifier.

**Anomalie F1-FIN-01 (ED-035, corrigée en PR #71)** : le choix d'exercice pour contrôle d'enveloppe dans `finance/spending.ts` utilisait `UTC_DATE()` au lieu du jour civil algérien (`civilToday`). Branche `feat/multi-b-ed035-date-01`, [PR #71](https://github.com/neo-rakk/NASSIJ/pull/71), synchronisée sur `main` après #65 et #68, [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52206454991), fusion `d5941ce`. Test dédié au passage 31 décembre 23:30 UTC / 1er janvier civil (`tests/integration/finance.ts`) et note de qualification des reports d'engagements [finance-qualification-reports-exercices.md](docs/architecture/finance-qualification-reports-exercices.md), sans inventer de règle de report. ED-035 reste P.

**Anomalie F1-GOUV-01 (ED-019/ED-014, corrigée en PR #70)** : une modification du cadre pouvait laisser des catégories ou voix historiques incompatibles lors d'une nouvelle convocation. Branche `feat/multi-a-ed019-cadre-01`, [PR #70](https://github.com/neo-rakk/NASSIJ/pull/70), commit `52e17af` (CI initiale verte `52194692747`) synchronisée sur `main` après #69, [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52201147868), fusion `c553df4`. Contrôle serveur `compositionIssues` avant gel d'une nouvelle convocation (`GOVERNANCE_COMPOSITION_REVIEW_REQUIRED`), diagnostic FR/AR sur la fiche d'organe, conservation intacte des convocations et électeurs historiques, régularisation via les actes existants sans nouveau pouvoir statutaire. ED-019 reste P : recette omnisport, qualification externe et compléments gouvernance CSA restent ouverts.


**F1f — ED-038/ED-044 (états initiaux P/P).** PR [#69](https://github.com/neo-rakk/NASSIJ/pull/69), commit initial `352a4ac9`, [CI initiale verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52194952035). File métier transactionnelle, idempotence, contrôle des droits et destinataires, avis générique FR/AR, livraison courriel incertaine sans réémission automatique. Canal interne par défaut même si le transport mail existe ; mail explicite uniquement avec transport configuré. Tests positifs et négatifs, rejoués après synchronisation. ED-038/044 restent P : producteurs de relance, qualification réelle du transport et conservation restent à terminer. ED-046 reste N.

**F1g — ED-028 (état initial P).** PR [#67](https://github.com/neo-rakk/NASSIJ/pull/67), branche `feat/multi-a-ed028-01`, migration `037-sport-catalogue.sql` (appliquée après `039` dans `upgrade-chain.test.ts`). Catalogue générique des disciplines FR/AR, catégories descriptives, saisons, rattachement explicite des sections aux disciplines déclarées et classification historisée des groupes/équipes (`sport_group_history`), sans règle d'âge ou fédérale codée en dur. Correction lors de la resynchronisation sur `main` après #70 : lecture de `disciplines` depuis `organisation_configuration` (et non `organisation`) dans `sport-catalogue.ts` et `tests/integration/activities.ts`. [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52202140547), fusion `43052e6`. ED-028 reste P : parcours omnisport dédié, recherche/pagination, consultation dédiée de l'historique et qualifications externes restent ouverts.

**F1h — ED-039 (état initial N).** PR [#68](https://github.com/neo-rakk/NASSIJ/pull/68), branche `feat/multi-b-ed039-01`, synchronisée avec `main` après #65, #69, #70 et #67 (sans migration). Scénarios financiers non persistants en `BigInt` (`finance/projection.ts`, `dinarsBigInt`), comparaisons multi-exercices et lecture indicative des enveloppes approuvées vs charges comptabilisées, strictement distincts des résultats réels et sans création d'écritures ni modification budgétaire. Recette alignée sur `canRecover` (Association Gratuit refusée, Association Pro et CSA Pro vérifiés en FR/AR RTL + accessibilité). [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52202950449), fusion `636004d`. ED-039 passe N→P : projections de trésorerie, tableaux/graphiques personnalisés et rapprochement assisté restent ouverts.

**F1i — ED-041 (état initial P).** PR [#66](https://github.com/neo-rakk/NASSIJ/pull/66), branche `feat/multi-c-ed041-reservations`, migration `040-asset-reservations.sql` (après `039` et `037` dans `upgrade-chain.test.ts`). Réservations quantitatives datées avec immobilisation conservatrice du stock disponible, conversion en prêt (`reservation.fulfill`) ou annulation documentée (`reservation.cancel`), anti-doublon d'identifiant d'opération, alertes d'échéance, export d'archive, régularisation après déclassement Pro→Gratuit et recette responsive/accessibilité FR/AR ; toutes les garanties de quarantaine de #62 sont préservées. [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52207312172), fusion `30f3298`. ED-041 reste P : statistiques globales d'usage, calendriers avancés et exports dédiés restent ouverts.

**F1j — ED-012 (état initial N).** PR [#72](https://github.com/neo-rakk/NASSIJ/pull/72), branche `feat/multi-c-ed012-mappings-01`, migration `042-import-mappings.sql` (après `040` dans `upgrade-chain.test.ts`). Correspondances de colonnes réutilisables Pro par domaine et habilitation, empreinte liée au fichier et à la correspondance (`importDigest`), détection d'ambiguïtés d'en-têtes, validation préalable et écriture atomique via le moteur commun sans stockage de fichiers ni lignes sources, archivage documenté. Corrections lors de la synchronisation sur `main` après #66 : suppression de l'export inutilisé `validateColumns` (`knip`) et contrôle d'habilitation (`individualActor` / `coversOrgan`) placé avant la garde commerciale `ED-012` dans `operateMapping` (garantissant un refus `403` même en Gratuit pour un acteur non habilité). [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52208218410), fusion `9f1101b`, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52208870281). ED-012 passe N→P : opérations avancées en masse, planification et pagination exhaustive restent ouvertes.

### 19.2 — Lot A — Socle commun (suite D-122)

**Lot A1 — ED-005 / ED-016 (états initiaux P / P).** [PR #73](https://github.com/neo-rakk/NASSIJ/pull/73), branche `feat/lot-a-ed005-ed016-archive-files`, migration `043-archive-files.sql`. Pièces privées numérisées (PDF/PNG/JPEG, contrôle MIME + scan + quota installation + SHA-256) rattachables au registre d'archives (`archives/commands.ts`, `archives/http.ts`, `archives/view.ts`), téléchargement `Cache-Control: no-store` préservé même après expiration de licence (`requireSecurityContext`), export de réversibilité complet dans `identity/archive.ts` (incluant registre d'archives, métadonnées `archive_file`, patrimoine, dettes, reprise, catalogue sportif et correspondances d'import), et recette chiffrée `backup()`/`restore()` dédiée au royaume `nassij` avec fichier PDF binaire (`tests/integration/backup.test.ts`, `tests/integration/import.ts`). [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52212333554), fusion `34d03e3`. ED-005 passe `P→T` (l'exploitation sur hébergement réel et le plan de reprise externe restent des qualifications externes).

**Lot A2 — ED-015 / ED-016 (états initiaux P / P).** [PR #74](https://github.com/neo-rakk/NASSIJ/pull/74), branche `feat/lot-a-ed015-ed016-templates-formalities` (sans migration). Modèles statutaires bilingues FR/AR préremplis (PV, rapport moral, rapport financier de travail, correspondance officielle et dossier de transmission des formalités en attente, avec mention explicite d'absence de dépôt officiel ou signature électronique qualifiée) sur `/governance/templates` et `/api/v1/governance/templates`, dossier complet de passation `/governance/handover/:id` (mandat, bordereau, obligations, dépendances, registre d'archives, contrôle serveur strict), et rappels internes idempotents d'obligations statutaires via l'outbox transactionnelle `communication/business.ts` (`governance.reminder`, canal interne seul, garantie D-130 préservée). Recette positive/négative FR/AR dans `tests/integration/governance-audit.ts`. [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52217092933), fusion `e8ba3d9`. ED-015 et ED-016 passent `P→T` (formats légaux officiels et formalités administratives réelles restent soumis à qualification externe).

**Lot A3 — ED-017 (état initial P).** [PR #75](https://github.com/neo-rakk/NASSIJ/pull/75), branche `feat/lot-a-ed017-requests-engine`, migration `044-request-engine.sql`. Moteur transversal de demandes configurables (`requests/engine.ts`, `requests/http.ts`, `requests/view.ts`) : catalogue bilingue configurable par `governance.manage` (1 à 5 étapes ordonnées liées aux habilitations existantes, pièce obligatoire facultative), soumission, demande de complément (`needs-info`), resoumission, validation multi-étapes avec séparation stricte des tâches (interdiction d'auto-validation et interdiction qu'un même compte valide deux étapes d'une même demande), pièces privées numérisées (PDF/PNG/JPEG, quota unifié, `Cache-Control: no-store`, lecture préservée sous `requireSecurityContext`), historique immuable (`workflow_request_event`), export de réversibilité et UI FR/AR RTL (`/requests`). Recette positive/négative complète dans `tests/integration/governance-audit.ts`. [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52218381806), fusion `dc292b4`. ED-017 passe `P→T`.

**Lot A4 — ED-007 / ED-011 (états initiaux P / P).** Branche `feat/lot-a-ed007-ed011-identity-import` (sans migration). Consolidation d'identité (`identity/directory.ts`, `identity/http.ts`, `identity/view.ts`) : recherche par nom, filtres par statut d'adhésion (`all`/`active`/`ended`/`non-member`), pagination, dossier consolidé `/identity/member/:id` et `/api/v1/identity/members/:id` (historique d'adhésions, inscriptions, pièces justificatives, homonymies et verdicts enregistrés), contrôles serveur et FR/AR RTL. Extension de l'import standard (`takeover/import-domains.ts`, `import-check.ts`, `import-preview.ts`, `import-record.ts`, `import-view.ts`) aux domaines `activities` (séances) et `obligations` (échéances statutaires) avec détection d'erreurs (`UNKNOWN_GROUP`, `BAD_TIME`), doublons (`ALREADY_PRESENT`) et contrôle des habilitations. Recette positive/négative dans `tests/integration/admission.ts` et `tests/integration/import.ts`. ED-007 et ED-011 passent `P→T`.


**Lot A4 — revue de reprise Codex (#76).** [Première CI rouge](https://github.com/neo-rakk/NASSIJ/actions/runs/52221931125) : adresse de recette avec espaces, nombre de formulaires obsolète. Correction des fixtures et assertions précises. Import des séances réutilisant le writer de planification sous verrou (conflits Pro, atomicité, heures civiles DZ) ; obligation importée sans responsabilité inventée ni qualification juridique présumée. Registre limité aux adhésions pour `members.read`, dossier aux gestionnaires de personnes, métadonnées d'inscription soumises au droit `registration.decide`, refus des droits limités à un organe. Recette à constater avant fusion. Aucun changement de migration.

**Lot A4 — recette de reprise #76, second passage.** [CI 52232194857](https://github.com/neo-rakk/NASSIJ/actions/runs/52232194857) : imports et contrôles statiques réussis ; deux échecs du même test historique interdisant indistinctement toute action de formulaire sur `/identity/management`. Le nouveau filtre GET est une lecture autorisée. La recette exige exactement ce seul formulaire GET pour `members.read`, vérifie l'absence de commande et de lien vers un dossier individuel, conserve le refus POST direct et étend la recette navigateur FR/AR au registre lecteur et au dossier gestionnaire. CI à constater.


**Lot A5a — ED-004 (état initial P).** Après fusion #76 (`8b1e7abc`, [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52233478090)), branche `feat/lot-a-ed004-personal-privacy`. Export individuel JSON de l’identité et adhésions à partir de la session seule, sans données de tiers ni secrets, en lecture même sous licence expirée, journalisation et accès FR/AR. Réutilisation de la conservation existante et harmonisation du calcul de clôture utilisé pour la purge due avec la file de conservation. Recettes authentification, isolation, refus d’identifiant forcé, NIN non exporté, en-têtes, audit, règles absentes, purge répétée et licence expirée. Aucune migration. ED-004 reste P jusqu’à preuves de l’exercice complet des droits, revue ASVS et qualifications nécessaires ; ne pas considérer l’export ciblé comme une conformité exhaustive. CI à constater.


**Lot A5b — ED-006 (état initial P).** Après #79 (`b87dee09`, [CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52235098284)), branche `feat/lot-a-ed006-keyboard`. Le gabarit public NASSIJ (connexion, assistant et inscription) fournit le même lien d'évitement bilingue que le tableau de bord ; la cible principale du site personnalisable reçoit le focus clavier ; la langue courante est annoncée et les titres sont échappés. Tests unitaires des gabarits FR/AR des deux applications et des tableaux, recette Chromium du lien d'évitement par Entrée et des écrans existants. Aucune migration, aucune règle commerciale. ED-006 reste P : revue exhaustive des parcours/traductions, accessibilité manuelle et tailles/contrastes des chartes réelles restent à établir. CI à constater.


**Preuves d'intégration A4–A5b.** #76 : fusion `8b1e7abc`, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52234427463). #79 : fusion `b87dee09`, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52236021058). #80 : fusion `c452a2f`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52237002815), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52237757200).

**Lot A5c — ED-002 (état initial P).** Base `c452a2f`, branche `fix/lot-a-ed002-challenge-expiry`. Anomalie d'intégrité : le délai de défi était vérifié avant le contrôle réseau mais pas après. La confirmation recontrôle l'expiration en base dans la transaction verrouillée, avant toute génération ou signature de bail. Recette déterministe de preuve valide arrivée tardivement, absence de bail, génération et activation ; conservation des recettes existantes de confirmation, concurrence, transfert, renouvellement et révocation. Aucun changement de migration, prix ni droit. ED-002 reste P : achat définitif fermé à la vente (D-OFFRE-004), qualification contractuelle et paiement réel restent nécessaires. CI à constater.


**Preuve A5c — #81.** [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52242756300), GitGuardian vert, fusion `b4699ff9`, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52243743532). ED-002 reste P.

**Lot A5d — ED-049 (état initial P).** Base `b4699ff9`, branche `test/lot-a-ed049-distributions-reproductibles`. Le pipeline ordinaire vérifie désormais la construction des trois archives par deux exécutions indépendantes du paquetage, identité octet pour octet, contrôle SHA-256, commit de provenance, intégrité et séparation des deux applications, migrations, démarrage Passenger et modèles VPS. Pas de publication automatique supplémentaire, aucune altération du tag v1.1.0. CI à constater. ED-049 reste P : l'exploitation réelle sur les hébergements algériens et la signature de publication de production restent à qualifier.


**Preuve A5d — #82.** [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52244869831), GitGuardian vert, fusion `97d771ef`, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52245658952). ED-049 reste P.

### 19.3 — Lot B — Activités et contrôle de présence

**B1 — ED-025 (état initial P).** Base `97d771ef`, branche `fix/lot-b-ed025-lecteurs-clavier`. Anomalies d'ergonomie et intégrité de saisie : après POST de scan Pro, le formulaire perdait le contexte cible ; une nouvelle lecture d'image ou caméra invalide pouvait laisser le code précédent ; la vérification simple faisait disparaître le lien avancé pourtant autorisé. Le contexte sélectionné est conservé exclusivement dans les choix autorisés recalculés, champ vide et focus après le scan, saisie HID explicitée en FR/AR, lecture asynchrone antérieure annulée par nouvelle saisie. Recette Chromium sur émulation clavier, image illisible et HTML Pro avec contexte, tests d'autorisation et de révocation existants conservés. Aucune migration ni modification de droits. ED-025 reste P : compte dédié de scan / quota Gratuit-Pro et matériel réel restent à traiter. CI à constater.

**B1 — première CI #83.** [CI 52246708002](https://github.com/neo-rakk/NASSIJ/actions/runs/52246708002) : contrôles statiques rouges (TS2339, variable locale `document` masquant le DOM dans la recette de focus). Intégration MariaDB/Chromium (y compris la recette lectorat clavier et la construction reproductible) et GitGuardian verts. Correction du test via `element.ownerDocument.activeElement` ; aucun affaiblissement des assertions. Nouveau passage complet requis.


**Preuve B1 — #83.** [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52247535384), GitGuardian vert, fusion `cc940b60`, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52248348692).

**B2 — ED-024/ED-025 (états initiaux T/P).** Base `cc940b60`, branche `feat/lot-b-ed025-scanner-accounts`, migration additive `045-scanner-accounts.sql`. D-132 : compte de scan exclusivement dédié, invitation/MFA du moteur existant, aucune liaison personne ni droit de gestion. Gratuit un seul compte opérationnel (création concurrente sérialisée, invitation en attente compte comprise), Pro sans plafond ; compte choisi pour Gratuit et conservation des autres après déclassement, révocation des sessions et invitations, réinvitation. Interface privée NASSIJ FR/AR et contrôles côté serveur. Recette sur association Gratuit, CSA Pro et association passant temporairement de Gratuit à Pro puis Gratuit à l'aide de titres de recette signés, accès croisés refusés, concurrence et révocation. Cette recette n'est pas une transaction commerciale réelle. Les capacités de scan Pro paramétrables restent à terminer dans B3 ; ED-025 reste P. CI à constater.


**Preuve B2 — #84.** [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52249901515), GitGuardian vert, fusion `6e204c91`, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52250720281).

**B3 — ED-025 (état initial P).** Base `6e204c91`, branche `feat/lot-b-ed025-scanner-scopes`, migration `046-scanner-scopes.sql`. Affectations explicites à une séance, une campagne ou un point d'accès, identification Pro paramétrable, vérification transactionnelle de la cible et de la licence, retrait même après expiration. Réutilisation intégrale de `recordAttendance`, admissions et `recordDecision`, sans donner de mandat ou accès aux commandes générales. Recherche FR/AR des cibles, contrôle répété avec sélection conservée. Recettes positives et négatives : activation de cible, hors périmètre, révocation, refus du pointage manuel, admission unique, passage Gratuit↔Pro sur titres fictifs, respect de l'identification gratuite, données et comptes conservés. Pas d'automatisation de décision statutaire ni nouvelle interface de matériel. ED-025 reste P jusqu'à qualification des équipements et recette d'exploitation. CI à constater.

**B3 — première CI #85.** [CI 52251901335](https://github.com/neo-rakk/NASSIJ/actions/runs/52251901335) rouge lint et build pour un import `requireFeature` inutilisé dans `scanners.ts`. La garde reste utilisée dans `scanner-auth.ts`. Suppression de l'import seul ; GitGuardian vert. Nouveau passage complet requis.

**B3 — second passage #85.** [CI 52252232076](https://github.com/neo-rakk/NASSIJ/actions/runs/52252232076) : qualité et GitGuardian verts ; 101 tests d'intégration réussis, dont les deux scénarios cartes. Seul échec : interruption et reprise de migration (colonne `identification_enabled` déjà créée avant enregistrement). Migration 046 encore non intégrée : ajout `IF NOT EXISTS` à la colonne pour rendre la réexécution idempotente ; aucune modification de migration déjà fusionnée ni affaiblissement de la recette. Nouveau passage complet requis.


**Preuve B3 — #85.** Fusion `2dae28894be8ad72895a92b62e972b7d70dfec25`, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52254382779). D-133 : le matériel réel relève de Q07/Q08 (#86) et n'est plus un motif de P logiciel. ED-025 conserve P pour les compléments de #47 (programmation temporelle des comptes/affectations, plein écran/retours et catalogue extensible avec gestion d'équipements, recette automatisée). ED-049 passe T pour son périmètre historique ; le nouveau mandat #78 reste ouvert. Aucun changement de code ou de release par cette décision de suivi.


**B4 — ED-025 / #47, point de reprise.** Base main `320c4b8` ([CI verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52328551881)), branche `feat/lot-b-ed025-scanner-periods`. Migration additive 047 : fenêtres temporelles facultatives des comptes et affectations, contrôle serveur sur chaque requête, dates civiles DZ en interface et UTC en API, quota Gratuit inchangé, historique exportable. Tests fictifs compte à venir/expiré, bornes invalides, droits, cibles invisibles hors période, absence de pointage indu et continuité des contrôles existants. CI à constater ; ED-025 reste P (plein écran, signaux, gestion/catalogue d'équipements et compléments de recette #47), qualification réelle exclusivement #86. Prochain chantier après fusion et CI main : autres critères logiciels #47. Aucun développement parallèle ni modification de release.


**Preuve B4 — #87.** Fusion `596c5499`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52331898157), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52333107656). Cases de programmation temporelle/recette #47 cochées ; ED-025 P pour les autres manques logiciels.

**B5 — ED-025 / #47, point de reprise.** Base `596c5499`, branche `feat/lot-b-ed025-scan-desk`. Plein écran natif facultatif, verdict textuel et visuel, signal sonore facultatif, suffixe Entrée/Tabulation limité au champ QR complet, un seul envoi à la fois, réponse serveur sans nouvelle navigation et focus restauré. Dégradation sans JS par formulaire existant ; aucune édition/licence ou droit modifié, aucune migration. Recette Chromium FR/AR, trois tailles, son, enchaînement et double soumission à constater dans CI. Reste logiciel ED-025 : catalogue/versionnement et gestion/test des équipements, autres critères non cochés #47. Qualification réelle #86. Prochain chantier après CI main : équipements.

**B5 — première CI #88.** [CI 52334937213](https://github.com/neo-rakk/NASSIJ/actions/runs/52334937213) rouge : TS2339 (variable locale `document` masquant le DOM) et deux scénarios Chromium en délai d'attente du premier verdict ; politique CSP commune `default-src 'none'` interdisant le POST enrichi. Correctif : nom de variable sans masquage, autorisation `connect-src 'self'` uniquement sur les trois réponses HTML du bureau dédié, aucune destination externe et CSP des autres routes inchangée. Assertions de CSP et diagnostic du test ajoutés ; aucune désactivation. Nouveau passage complet requis.

**B5 — deuxième CI #88.** [CI 52336424467](https://github.com/neo-rakk/NASSIJ/actions/runs/52336424467) : scénario association vert ; scénario CSA bloqué sur synchronisation de l'événement fullscreenchange (élément plein écran déjà actif, aria-pressed pas encore mis à jour) ; test statique d'absence d'appels sortants serveur détecte le fetch navigateur dans le fichier serveur. Correctif : attente des deux conditions sans affaiblir l'assertion, séparation stricte du code navigateur dans packages/ui, contrôle d'origine et chemin de scan, mode same-origin, refus de redirection et nouveau test spécifique. L'assertion réseau serveur existante est conservée à l'identique. Nouveau passage complet requis.


**Preuve B5 — #88.** Fusion `483965ab`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52337542241), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52338944750). Cases plein écran/retour et suffixes #47 cochées. ED-025 reste P.

**B6 — ED-025 / #47, point de reprise.** Base `483965ab`, branche `feat/lot-b-ed025-equipment`. Migration 048 additive : registre des lecteurs navigateur avec profil/version, connexion, suffixe déclaré, poste et diagnostic synthétique sans donnée personnelle, retrait historisé ; catalogue v1 (Mac Tech candidat non qualifié), terminal API diagnostic vérifiant le jeton existant sans autorisation d'accès ni écriture de fréquentation. Interface FR/AR, droits Pro et export des métadonnées sans secrets. Tests intégration positifs/négatifs à constater. Qualification physique dans #86 uniquement. Reste ED-025 : autres critères de #47 non cochés, revue de rétention, règles et recette exhaustive ; aucune autre branche de travail ouverte.

**B6 — première CI #89.** [CI 52341551283](https://github.com/neo-rakk/NASSIJ/actions/runs/52341551283) rouge (TS2345 : union contexte de sécurité / mutation mal affinée) ; GitGuardian vert. Correctif : conserver le contexte de mutation typé pour le contrôle ED-025, contexte de sécurité seulement pour la révocation. Aucun retrait de garde ou d'assertion ; nouveau passage complet.


**Preuve B6 — #89.** Fusion `bef1da34`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52341880815), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52343182818). Case équipement/catalogue #47 cochée. ED-025 reste P pour les autres critères logiciels.

**B7 — ED-024 / ED-025 / #47, point de reprise.** Base `bef1da34`, branche `feat/lot-b-ed024-minimal-verification-audit`. Le journal transversal conserve l'opérateur, le contexte simple ordinaire/dédié et le résultat, jamais d'identité de membre, carte, jeton ou présence ; résultat sous verrou, refus licence/droits sans faux résultat. Recettes association Gratuit et CSA Pro, vérification normale et dédiée, refus, absence de données membre, expiration ; CI à constater. Pas de migration. Réexamen D-133 : ED-024 T initial corrigé P pour les exigences logicielles encore non satisfaites de #47 (modèles personnalisables et rétention/purge des historiques), pas pour une qualification physique. ED-025 P. Prochain chantier : conservation des cartes et autres critères #47 ; qualification #86 indépendante.


**Preuve B7 — #90.** Fusion `e57cf950`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52344539870), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52345610794). Journal minimal #47 coché ; ED-024 P pour les manques logiciels restants.

**B8 — ED-024 / #47, point de reprise.** Base `e57cf950`, branche `feat/lot-b-ed024-card-template`, migration 049 additive. Modèle d'impression commun : dispositions classique/compacte, paramètres FR/AR et accent/logo/photo, aperçu fictif non valable, données et jetons de cartes immuables. Recettes positives/négatives Gratuit/Pro, droits, expiration, CSS sûr, QR inchangé, aperçu non valide et rendu Chromium à constater. Recto suffisant pour les champs requis, pas de verso imposé. ED-024 P pour conservation/purge des historiques ; qualification réelle #86 distincte. Prochain chantier : rétention des cartes et couverture logicielle #47.


**Preuve B8 — #91.** Fusion `0d0fa0c8`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52347341915), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52348754514). Modèles #47 cochés.

**B9 — ED-024 / #47, point de reprise.** Base `0d0fa0c8`, branche `feat/lot-b-ed024-card-retention`. Réutilisation du registre de conservation existant (catégorie isolée `member-card`, pas de migration), gestion FR/AR habilitée, échéance calculée sur clôture ou fin de validité civile, purge confirmée et journalisée uniquement après échéance ; pas de purge de carte active ou liée à une admission, aucun effacement de photo/dossier/preuve. Recette positive et négative Gratuit/Pro, expiration de licence, protection des justificatifs, politique absente, suspension et droits ; CI à constater. Reste ED-024 P et ED-025 P : critères logiciels transversaux de #47 (représentation, profils, états, sauvegarde/restauration et documentation). Prochain chantier : recette de représentation expirée et états des cartes. Q05/Q07 indépendants.


**Preuve B9 — #92.** Fusion `27be17b4`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52351407484), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52352536397). Conservation/purge historique #47 cochée ; aucune migration.

**B10 — ED-024/025 / #47, point de reprise.** Base `27be17b4`, branche `test/lot-b-ed024-card-states-representation`. Alignement de la fin de représentation à la majorité sur la date civile algérienne (UTC+1), sans modifier la compétence ni l'âge existants. Recette fictive mineur/représentant/payeur, expiration et majorité, accès direct aux cartes/QR/photos, retrait et perte par commande réelle, copies conservées, expiration et fin d'adhésion, refus scan simple/dédié/événement/accès ; CI à constater. Pas de migration. Reste ED-024/025 P : critères de couverture globale, sauvegarde/restauration, documentation et cas financiers de #47. Prochain chantier : recette profils et protection contre blocage financier collectif.


**Preuve B10 — #93.** Fusion `ed489018`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52354423178), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52355422286). Critère représentation expirée #47 coché. États/copies et minorité recettés, couverture globale restant ouverte.

**B11 — ED-025 / #47, point de reprise.** Base `ed489018`, branche `fix/lot-b-ed025-offer-fee-entitlement`. L'admission et le poste ciblant une offre exigent un dossier confirmé et, uniquement si cette offre impose un règlement, la créance de ce dossier rapprochée selon le moteur financier existant (aucun solde global de personne/famille, pas de divulgation financière au scanner). Recette : dette d'un autre membre de famille, offre gratuite, règlement absent/déclaré/rapproché/contrepassé, accès manuel et scan ; CI à constater. Pas de migration. ED-025 P ; critères restant #47, dont **E-billet et espace participant** ajoutés au catalogue de l'issue et à recetter (ED-025/053, avant fermeture de #47). Prochain chantier : E-billet, contrat et moteur de titre distinct, puis scanner et espace participant ; couverture transversale après ces tranches. Qualification #86 reste indépendante.

Réexamen D-133 : ED-053 T initial devient P pour les exigences logicielles nouvelles de #47 (billets et espace participant). Bilan 21 T / 23 P / 8 N / 2 H ; les fonctionnalités de campagne déjà intégrées sont conservées.


**Preuve B11 — #94.** Fusion `6dc698dc`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52357389979), GitGuardian vert. [CI main 52358515069](https://github.com/neo-rakk/NASSIJ/actions/runs/52358515069) rouge : 101 tests intégration réussis, dont tous les scénarios cartes ; 1 échec installation du paquet livré (`install.test.ts:141`, démarrage du serveur de licences, HTTP 0 au lieu de 200). Cause exacte non observable faute de journal enfant ; le port du serveur de licences était dérivé du port applicatif par +1 sans réservation, donc potentiellement déjà occupé. Priorité 0, aucune nouvelle fonctionnalité engagée.

**B11-CI — point de reprise.** Base `6dc698dc`, branche `fix/ci-install-isolated-ports`, les deux serveurs réservent chacun un port libre auprès du système jusqu'au démarrage ; journal du processus licence et code de sortie exposés à l'échec. Aucun affaiblissement d'assertion, délai ni suppression de test. CI complète à constater ; prochaine tranche E-billet seulement après main verte et mise à jour #47. Pas de migration.


**Preuve B11-CI — #95.** Fusion `8c55a9e5`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52360379278), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52361361200). Régression du démarrage du paquet résolue ; critère financier #47 coché.

**B12 — ED-025/053 / #47 : émission E-billets, point de reprise.** Base `8c55a9e5`, branche `feat/lot-b-ed025-ticket-issuance`, migration 050. Politique explicite de période réelle, lieu/formule bilingues, figée après émission. Émission automatique au dossier confirmé éligible, rattrapage par décideur indépendant, révocation et remplacement explicites, QR authentifié distinct et vérifiable en identification simple, page imprimable/PDF FR/AR ; accès du titulaire prouvé via suivi public et session/représentation, historique lisible. Protection du règlement de l'offre, aucune adhésion implicite. Tests de confirmation réelle externe, droits, QR, révocation, réémission et migration ; CI à constater. Reste : contrôle événementiel/pointage via ticket, règles d'entrée répétée, espace participant et rattachement, couverture exhaustive. Aucune qualification réelle revendiquée, ED-025 et ED-053 restent P.


**Preuve B12 — #96.** Fusion `f6222c23`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52419312282), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52420034052). Émission et consultation #47 cochées.

**B13 — ED-025/053 / #47, point de reprise.** Base `f6222c23`, branche `feat/lot-b-ed025-ticket-event-entry`, migration 051. Contrôle événementiel d'un e-billet nominatif via l'opérateur affecté ou un décideur habilité, sans adhésion implicite, même après clôture des inscriptions. Registre partagé carte/billet : une entrée totale (défaut) ou quotidienne (date civile algérienne), concurrence protégée, anciennes admissions prises en compte, remplacement sans nouvelle admission, invalidation explicite des entrées et billets, conservation des preuves. Recettes positive/négative, doublons, concurrence, périmètre, règlement et contrepassation, accès général refusé ; CI à constater. ED-025/053 restent P : pointage externe par séance, espace participant et rattachement, recette globale #47. Prochain chantier : pointage externe autorisé et périmètre séance/événement, après CI main verte. Aucune transaction réelle, qualification #86 indépendante.


**Preuve B13 — #97.** Fusion `bb271119`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52421934259), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52422760552). Le premier build rouge (type du secret terminal) a été corrigé sans désactiver de test. Issues #47 et #53 actualisées. ED-025/053 P.

**B14 — ED-025/053, pointage des participants par séance — point de reprise.** Base `bb271119`, branche `feat/lot-b-ed025-ticket-session-attendance`, migration 052 additive. Un responsable peut lier définitivement une séance sans historique à une campagne publiée/fermée avec politique de billet, dates compatibles et groupe correspondant ou groupe de planning neutre (sans critères/capacité). La politique est figée après liaison. Scan carte/billet dans la séance et sa période effective, contrôle de la campagne exacte, du dossier confirmé et de son propre règlement, des licences, habilitations et affectations ; les séances ordinaires ne changent pas. Réutilisation de la présence unique par personne/séance, aucun droit d'adhésion ou affectation implicite, corrections manuelles historiques conservées. Appel manuel et liaison FR/AR, réversibilité, migration et recette fictive externe confirmée, scopes, concurrence, double titre, période, annulation et contrepassation. CI à constater. Reste espace participant/rattachement sécurisé, couverture transverse et documentation de #47. ED-025/053 P ; qualification réelle #86 indépendante. Prochain chantier : rattachement sûr du dossier public au compte individuel avant espace participant.


**Preuve B14 — #98.** Fusion `24e3aa04`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52427844183) (102 tests intégration, 0 échec), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52428819433). Critère contrôle événementiel et pointage #47 coché ; espace participant et recettes globales restent ouverts.

**B15 — ED-053 / #47 : rattachement d'un dossier public à un compte existant — point de reprise.** Base `24e3aa04`, branche `feat/lot-a-ed053-participant-file-claim`, migration 053. Dossier d'activité public non encore désigné : demande par compte individuel, code de suivi en POST uniquement, identité bénéficiaire déjà existante, date de naissance connue et nom concordants, représentation actuelle le cas échéant. Aucun accès supplémentaire avant décision indépendante du responsable des inscriptions ; contrôle à nouveau de l'identité du compte actif, de la représentation, du NIN s'il existe et d'éventuelles homonymies et inscriptions concurrentes. Aucun compte ni adhésion créés, aucun changement de statut de candidature ; 1 demande active par candidature/compte/personne, décisions et refus conservés, demandes concurrentes devenues sans objet historisées. Le dossier déjà désigné sur la même identité est accessible par les droits existants ; réaffectation d'une identité différente interdite. La lecture publique antérieure reste disponible selon la représentation en vigueur. Interface FR/AR, routes authentifiées, contrôle licence, non-divulgation du code, tests fictifs de preuve, concurrence, décision indépendante et déclassement ; CI à constater. ED-053 et ED-025 P : parcours d'activation du compte existant sans compte préalable (moteur d'invitation), Espace participant complet programme, historique, justificatifs, consentements et recettes transversales #47, dont représentation mineur. Qualification réelle #86 indépendante. Prochain lot : espace participant et invitation de compte du dossier identifié.

**B15 anomalie CI initiale.** [CI 52430677008](https://github.com/neo-rakk/NASSIJ/actions/runs/52430677008) rouge : MariaDB refuse la colonne générée `IF` sur `CHAR` (padding dépendant du mode SQL). Reprise du contrat éprouvé migrations 033/050 : `VARCHAR` et `CASE ... RTRIM(...)`. Unicité et tests conservés ; nouvelle CI complète à constater.

**Preuve B15 — #99.** Fusion `960065e2`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52431039428) (102 tests intégration, aucun échec ni ignoré), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52432113680). Issues #47 et #53 actualisées.

**B16 — ED-053/025 : programme et historique personnels des participants.** Base `960065e2`, branche `feat/lot-a-ed053-participant-programme`. « Mes activités » combine les inscriptions à une campagne, les séances explicitement liées et confirmées (sans affectation fictive), les pointages individuels corrigés et entrées historiques. Les membres ordinaires d'un groupe ne voient plus les séances d'une autre campagne uniquement par leur affectation ; les encadrants conservent leur calendrier professionnel. Dossiers et historiques conservés après annulation ou déclassement ; aucune autorisation d'entrée créée par l'affichage. Français/arabe RTL, no-store, limites explicites, périmètre du titulaire/représentant/consultant actuel et non payeur seul. Tests fictifs pré/post-rattachement, campagne, scan, annulation, tiers, déclassement et famille. Aucune migration ni changement de licence ; CI à constater. Reste invitation guidée avec le moteur de compte existant, reçus et attestations effectifs, recettes transversales #47 et revue des autres critères logiciels. ED-025/053 P ; #86 inchangée.

**Preuve B16 — #100.** Fusion `2938b3c7`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52433473968) (102 tests intégration, 0 échec, 0 ignoré), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52434423203).

**B17 — ED-053/025 : invitation nominative et accès participant.** Base `2938b3c7`, branche `feat/lot-a-ed053-participant-invitation` (sans migration). Invitation guidée sur dossier d'activité accepté/confirmé (`application.invite-participant` et `POST /activities/applications/:id/invite`) exigeant `registration.decide` + `people.manage`, absence de conflit d'intérêt et licence Pro (ED-053), réutilisant `issueInvitation` et `assertSingleAccount`. Refus serveur pour les mineurs (`MINOR_ACCOUNT_FORBIDDEN`), doublons `same`, comptes déjà actifs, dossiers d'adhésion ou non décidés ; réémission possible tant que l'enrôlement MFA est en attente ; code affiché une fois en `no-store`, absent des journaux, URL et QR ; aucune adhésion implicite et continuité complète lors d'une adhésion ultérieure. Tests positifs/négatifs en intégration MariaDB/Chromium ; CI à constater. Restent B18 (reçus/attestations/documents personnels), B19 (recette transverse #47) et B20 (consolidation finale). ED-024/025/053 restent P ; #86 inchangée.


**Preuve B17 — #101.** Fusion `4bd3b092e4d21323b9586af5d023a5a94e868d25` (PR sous MGhemri, historique conservé), [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52459762301), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52460748161). Commentaires de preuve : [#47](https://github.com/neo-rakk/NASSIJ/issues/47#issuecomment-8176278204) et [#53](https://github.com/neo-rakk/NASSIJ/issues/53#issuecomment-8176278624). Aucun changement des états ED.

**B17-correctif sécurité — avant B18.** Base `4bd3b092`, branche reprise `feat/lot-b-ed053-participant-invitations-documents-recette`, compte neo-rakk. La réémission ne se fonde plus sur le seul état de compte : migration additive 054, provenance du dossier exact sur l'invitation initiale, refus si digest absent/récupération présente/contexte différent, nettoyage à l'activation et à la désactivation. L'activation d'une invitation participant identifiée vérifie la licence et le dossier encore éligible. Les invitations antérieures sans provenance conservent leur code initial, sans réémission à distance ; le moteur local de récupération à preuve opérateur explicite permet la reprise des invitations participant non désactivées, y compris si le dossier initial n’est plus éligible (trace B17 requise), jamais une réactivation d'un compte volontairement désactivé. Cache no-store également sur l'API de commandes. Recettes ajoutées : concurrence, contexte, récupération intacte, ancien état sans provenance et suspension. CI à constater. B18 uniquement après fusion et CI main verte ; #86 indépendante.

**Preuve B17-correctif — #102.** Fusion `02d364063be2555f94482e25181802e77515162d`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52464063013) (102 tests d'intégration réussis, aucun échec ni ignoré), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52464856329). Les invitations participant ne peuvent pas remplacer une récupération, réactiver un compte désactivé ni changer de dossier. ED-024/025/053 P ; aucune qualification réelle attribuée. B18 ouvert sur le commit stable, migration 055 disponible.

**B18 — ED-053/025 : documents personnels et continuité.** Base stable `02d36406`, branche `feat/lot-b-ed053-participant-documents`, migration additive 055. Dépôt d'un véritable PDF nominatif déjà délivré pour un dossier confirmé par un décideur indépendant, réutilisation de l'archive privée/contrôles de dépôt, retrait sans effacement d'historique, droits de lecture actuels (titulaire, représentation ou consultation, jamais payeur seul) et traçabilité. Reçu rapproché seulement, contrepassation explicite, copie complète au payeur identifié et personnel habilité, ventilation strictement limitée pour les bénéficiaires/mandataires, impression PDF. Aucune déduction du payeur par nom libre, aucun document automatiquement créé par inscription/présence/paiement. Liens vers le parcours existant, FR/AR, cache privé interdit. Tests fictifs : document avant/après confirmation et rapprochement, refus direct, copie exacte, famille, payeur distinct, fin des droits, historique et adhésion sans doublon, expiration licence. CI à constater ; B19 après main verte. ED-024/025/053 restent P jusqu'à réévaluation B20 ; #86 indépendante.

**Preuve B18 — #103.** Fusion `4c6069f56cd2973bbf8a35158b46bfdf9d93efef`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52466475507) (102 tests intégration réussis, 0 échec, 0 ignoré), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52467527026). Commentaires [#47](https://github.com/neo-rakk/NASSIJ/issues/47#issuecomment-8177377503) et [#53](https://github.com/neo-rakk/NASSIJ/issues/53#issuecomment-8177377803). Le parcours participant est complet ; #47 : 51/57 critères logiciels cochés. B19 ouvert sur main stable, puis B20 réévalue ED-024/025/053 ; qualification réelle #86 indépendante.

**B19 — recette transverse ED-024/025/053 — point de reprise.** Base `4c6069f5`, branche `feat/lot-b-ed024-ed025-ed053-recette-transversale`. Recette des trois combinaisons autorisées (association Gratuit, association Pro, CSA Pro), parcours de licence, APIs directes/compte opérateur, périmètres personne/groupe/horaires, expiration/retour, lecture/export avec QR non divulgué, historique des documents et droits familiaux. Recette Chromium FR/AR avec axe et clavier, réponse 503 au corps HTML trompeur et panne réseau sans verdict positif ni rejeu automatique ; correction du bureau de scan et cache export privé. Sauvegarde/restauration chiffrée : titres actifs/remplacés/révoqués, QR sous clé indépendante, attestations et PDF, contexte d'invitation, allocation et écritures, contrôles/pointages et journaux, aucun doublon ni session restaurée. Aucune nouvelle migration. CI à constater avant tout changement de cases. B20 synchronise docs, catalogue et matrice puis clôture #47 si preuves suffisantes. #86 inchangée.

**Preuve B19 — #104.** Fusion `bf6dcca467b30f4045e8533f0869b6ebcd4a75b5`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52469447955), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52470284103) : 103 intégrations réussies, aucun échec ni ignoré, trois profils association Gratuit/Pro et CSA Pro, sauvegarde/restauration. Commentaires [#47](https://github.com/neo-rakk/NASSIJ/issues/47#issuecomment-8177825852) et [#53](https://github.com/neo-rakk/NASSIJ/issues/53#issuecomment-8177826189). #47 : 54/57 critères cochés, trois de documentation/consolidation restants. Aucune qualification réelle.

**B20 — consolidation finale #47, point de reprise.** Base `bf6dcca4` verte, branche `feat/lot-b-ed024-ed025-ed053-consolidation`. Guide complet des acteurs, parcours, permissions et procédures, catalogue compatible avec le code (physique non testé), table des preuves, modèle de données et stratégie de tests alignés. Réexamen D-133 sur preuves logiciel B17–B19 : ED-024 carte/document d'adhésion commun (modèle, rétention, droits et recette), ED-025 contrôle/pointage/titres Pro (périmètres, lecteur/API/rejeu, panne, sauvegarde), ED-053 campagnes/participants (rattachement, invitation, pièces réellement délivrées, continuité) satisfaits ; passage P→T des trois lignes. Comptage mécanique du tableau : **24 T / 20 P / 8 N / 2 H**, Q inchangé. CI B20 à constater avant clôture des trois derniers critères de #47. #53 reste ouverte pour fidélisation, partage, offres et autres recettes commerciales ; #86 indépendante. Aucune migration, production, paiement ni changement du tag v1.1.0.

**Reprise initialement prévue après B20 (historique, remplacée par #78 §L/M) :** chantier sportif séquentiel ED-028 à ED-031 : disciplines, catégories/saisons/équipes et parcours omnisport ; dossiers sportifs/encadrants et qualifications ; prérequis d'examen par discipline, résultat documenté et lien au grade, puis compétitions, listes/convocations, résultats et déplacements du club. Reprendre les moteurs et la migration 037 existants, ne pas construire de gestion fédérative ; exigences du catalogue S et tests indépendants du profil association. DoD : CI avant/après fusion, documentation et preuves, puis finance et SlickPay selon le mandat sans paiement réel.

**Preuve B20 — #105, clôture #47.** Fusion `d6b767e75bc837f5fc612870f92f1bb9a14369e3`, [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52472016661), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52472877027) : 103 intégrations, 103 réussites, zéro échec ou ignoré. [#47](https://github.com/neo-rakk/NASSIJ/issues/47) fermée à 57/57 critères logiciels ; [commentaire #47](https://github.com/neo-rakk/NASSIJ/issues/47#issuecomment-8178238031), [commentaire #53](https://github.com/neo-rakk/NASSIJ/issues/53#issuecomment-8178238414). ED-024/025/053 T, matrice 24 T / 20 P / 8 N / 2 H. La qualification réelle reste distincte dans #86 ; #53 demeure ouverte.

**S1 — ED-028, chantier sportif [#106](https://github.com/neo-rakk/NASSIJ/issues/106).** Base `d6b767e7`, branche `feat/lot-c-ed028-sport-catalogue`. Annuaire FR/AR par type et discipline, recherche littérale paginée de cinquante lignes, liens vers le paramétrage ciblé et l'historique des classements (catégorie/saison/type/référence/auteur/date), y compris les groupes archivés. Le catalogue et l'historique conservent les droits de lecture en expiration de licence, sans écriture ; association refusée. Les décisions et contrôles de discipline de la migration 037 sont conservés. Recettes unisport/omnisport, isolement des disciplines et habilitations, pagination, historique et expiration. Aucune migration, aucune règle sportive réglementaire inventée. CI à constater avant fusion et changement de statut ; S2 (ED-029) après main verte.

**Preuve S1 — #107.** Fusion `c7d3a5a4e2af8d0990665a2def501b1f12ecedf1` ; [CI PR verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52561407011), GitGuardian vert, [CI main verte](https://github.com/neo-rakk/NASSIJ/actions/runs/52562530916) : 104 intégrations réussies, aucun échec ni ignoré. ED-028 T ; matrice historique 25 T / 19 P / 8 N / 2 H. #106 ouverte, S2 suspendue dans le patch `a78739d4`, aucune migration fusionnée. Le périmètre révisé et l'ordre de reprise documentés en tête de ROADMAP prévalent désormais.

## Parcours guidés et registre (2 janvier 2027)

Fusionnés avec CI main à vérifier à chaque intégration : [#199](https://github.com/neo-rakk/NASSIJ/pull/199) registre des bénéficiaires effectifs, [#200](https://github.com/neo-rakk/NASSIJ/pull/200) organes, mandats et réunions, [#201](https://github.com/neo-rakk/NASSIJ/pull/201) succession sans passation, [#202](https://github.com/neo-rakk/NASSIJ/pull/202) référentiel saisi à l’écran, [#203](https://github.com/neo-rakk/NASSIJ/pull/203) activités et campagnes. Les parcours HP-LAB ne sont pas encore déroulés : l’UX n’est pas recettée. Cases de l’issue 78 : [suivi sur preuves](docs/cdc/SUIVI-78-V11.md).
