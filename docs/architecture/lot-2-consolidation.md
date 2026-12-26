# Lot 2 — Consolidation après audits indépendants (N2-04 à N2-14)

Rapport destiné au prochain audit. Commits audités : `8a42fbaef1f458d324ce06db9cf1729b72bde566` (N2-04 à N2-09), puis `ffcd69115369cc58a7c7248ab2ab74921b4c9bcd` (N2-10 à N2-12), puis `c3186c1fee4db64236c7af65189b0f0351ce9639` (N2-13 et N2-14). Corrections livrées sur la [PR #5](https://github.com/neo-rakk/NASSIJ/pull/5) ; [issue #4](https://github.com/neo-rakk/NASSIJ/issues/4). La PR n’est pas fusionnée et le lot 3 n’est pas ouvert.

## Architecture retenue

- Quatre migrations additives, [007](../../apps/nassij/migrations/007-governance-consolidation.sql), [008](../../apps/nassij/migrations/008-notice-receipt.sql), [009](../../apps/nassij/migrations/009-office-effect.sql) et [010](../../apps/nassij/migrations/010-deferred-office-requeue.sql). Les migrations antérieures sont inchangées. Seule la 010 touche des données existantes, pour retirer des droits programmés ; une preuve qui n’existait pas reste absente.
- Les moteurs des lots 0 et 1 sont réutilisés : publication signée de l’éditeur, habilitations à périmètre d’organe, journal `identity_event`, export d’archives.
- Les contraintes impératives sont des données de la publication réglementaire (`governance.constraints`), jamais du code ni un fichier local. Ordre de priorité : contrainte légale ou réglementaire qualifiée, statuts, normes professionnelles, configuration locale.
- La nouvelle permission `meeting.record` sépare la tenue de séance de la préparation (`meeting.manage`) et de la validation (`meeting.certify`).

## Anomalies

### N2-04 — Contournement des modes d’attribution (haute)

| Rubrique | Contenu |
| --- | --- |
| Cause | La base `designation` n’exigeait aucune décision ; une élection n’était contrôlée ni sur l’organe compétent, ni sur le PV approuvé, ni sur la réutilisation |
| Risque | Exercer une fonction élective, et recevoir des droits, sans élection |
| Correction | Chaque fonction déclare ses modes (`attributions`) et l’organe ou le titulaire compétent. Une décision collective n’est exploitable qu’après séance close avec quorum et PV approuvé, sans invalidation ; elle ne sert qu’une fois, à partir de sa date et dans le délai prévu. Contrôle de l’éligibilité, des mandats consécutifs, des chevauchements, de la vacance, de l’intérim et du remplacement. L’auto-attribution reste refusée |
| Mandat antérieur | `existing` enregistre seulement, en local, un mandat commencé avant la création de l’organe et toujours en cours |
| Enregistrement par un tiers | `governance.manage` ne suffit pas : la décision ou la preuve requise doit exister |
| Fin d’adhésion | Aucune fin automatique. La règle de la fonction demande un réexamen ou suspend l’accès informatique ; le mandat ne prend fin que par un acte explicite |

### N2-05 — Délais de convocation (haute)

| Rubrique | Contenu |
| --- | --- |
| Cause | Le délai était contrôlé à la préparation de la convocation, pas à sa transmission ni à l’ouverture ; la seconde réunion n’était pas revue à l’ouverture |
| Risque | Tenir une réunion convoquée trop tard ou une seconde réunion hors délai |
| Correction | Dates distinctes : préparation, émission, transmission, réception, ouverture. L’ouverture exige une preuve par membre et vérifie le délai à partir de l’événement retenu par le référentiel (`noticeFrom`). Les dates déclarées restent entre la convocation et l’instant présent. La seconde réunion est bornée à la programmation, à la convocation et à l’ouverture. Une annulation conserve sa date et sa référence |

### N2-06 — Obligations réglementaires (haute)

| Rubrique | Contenu |
| --- | --- |
| Cause | Seul un marquage local « vérifié » et la présence d’une référence légale étaient contrôlés ; aucune valeur n’était comparée à la loi |
| Risque | Abaisser un minimum ou dépasser un maximum impératif |
| Correction | Contraintes typées (préavis, quorum, seconde réunion, procurations, vote prépondérant, scrutin secret, périodicité, sièges, fonctions, durée de mandat, intérim, mode d’attribution, délai d’obligation), chacune avec source, article et preuve. Un référentiel contraire est refusé. En production, une publication sans qualification de gouvernance ferme l’enregistrement ; les retraits de droits restent possibles |
| Limite | **Aucune publication réelle ne qualifie aujourd’hui la gouvernance : son activation en production est donc refusée.** Aucun catalogue légal n’est livré ; la recette utilise des règles fictives (`recetteConstraints`), ignorées en production |

### N2-07 — Cohérence temporelle (haute)

| Rubrique | Contenu |
| --- | --- |
| Cause | Les processus en cours n’avaient pas de règle explicite face à une nouvelle version du référentiel ou à une nouvelle contrainte |
| Risque | Appliquer une règle devenue illégale, ou en substituer une autre sans le dire |
| Correction | Chaque réunion garde sa version. Un brouillon dépassé doit être réexaminé ; une réunion convoquée garde sa version sauf si la nouvelle demande le réexamen ; une version devenue contraire à une contrainte bloque convocation, ouverture et résolutions et ne peut pas être confirmée. Une décision non encore exécutée dont la règle a changé exige une référence de réexamen. Les obligations gardent leur version et respectent le plafond en vigueur. L’historique n’est pas modifié |

### N2-08 — Isolation entre organes de même type (haute)

| Rubrique | Contenu |
| --- | --- |
| Cause | Résolutions et obligations désignaient un organe par son code, commun à plusieurs instances |
| Risque | Agir ou lire dans une autre commission ou section |
| Correction | Identifiant d’instance partout (décision, obligation, habilitation). Plusieurs instances exigent de nommer la cible. Une habilitation limitée à un organe ne vaut pour aucun autre ; une habilitation globale explicite est conservée. Un organe non unique ne peut donner que des droits limités à lui-même. Les obligations anciennes sans instance ne sont visibles que des gestionnaires globaux, qui peuvent les rattacher |

### N2-09 — Traçabilité et intégrité des PV (moyenne, exigée avant fusion)

| Rubrique | Contenu |
| --- | --- |
| Cause | L’empreinte du PV couvrait le texte et les résolutions, pas l’électorat, les convocations, le quorum ni les habilitations utilisées |
| Risque | Ne pas pouvoir prouver qui a agi, avec quel droit, ni détecter une altération |
| Correction | Chaque opération enregistre le compte, les habilitations et les fonctions qui l’ont permise. L’approbation fige un dossier canonique `nassij.decision-dossier/1` (organe, versions, ordre du jour, électorat, preuves, présences, quorum, scrutins, décompte, opérations), dont le SHA-256 est inscrit au journal. `GET /api/v1/governance/meetings/:id/dossier?version=N` indique l’intégrité du fichier et sa cohérence avec les lignes actuelles. Une rectification est une nouvelle version motivée. Le scrutin secret ne conserve que des totaux |
| Limite | Une empreinte n’est pas une signature qualifiée. Un administrateur de la base qui réécrit à la fois le dossier, son empreinte et le journal n’est pas détecté : il n’y a pas d’ancrage externe |

### N2-10 — Suspension incomplète des droits liés à une fonction (haute)

| Rubrique | Contenu |
| --- | --- |
| Cause | Seules les habilitations étaient retirées ; le traitement d’une obligation et l’espace responsable ne regardaient que le mandat en cours |
| Risque | Continuer d’agir au titre d’une fonction dont l’accès est suspendu |
| Correction | Un contrôle unique, `exercisable` dans [eligibility.ts](../../apps/nassij/src/governance/eligibility.ts) : mandat en cours et accès non suspendu. Il couvre le traitement des obligations, leur consultation, la désignation individuelle, la réception et la préparation d’une passation, les indicateurs de réunion. Les droits personnels restent : ses mandats, ses convocations, la lecture confirmée |
| Choix | Les conditions statutaires regardent le mandat légal (`running`) : présidence de séance pour la voix prépondérante, fonction ouvrant droit à un intérim. La suspension informatique ne les modifie pas |
| Restauration | En local. Le référentiel en vigueur, les contraintes et l’éligibilité sont réévalués ; une permission retirée de la fonction, ou dont le périmètre est devenu plus étroit, n’est pas rendue et elle est inscrite comme refusée |
| Historique | Suspension (fondement, permissions retirées) et restauration (version, permissions rendues et refusées) sont conservées, y compris pour la suspension automatique |

### N2-11 — Réception différée d’une convocation (moyenne)

| Rubrique | Contenu |
| --- | --- |
| Cause | La condition `notice_at IS NULL` interdisait toute écriture après l’envoi |
| Risque | Ne pas pouvoir ouvrir une réunion régulièrement convoquée quand le référentiel part de la réception |
| Correction | `meeting.receipt` (`meeting.manage`) complète l’envoi sans le modifier, avec date, moyen et référence propres. La date suit l’envoi et précède sa saisie. Une preuve existante n’est pas écrasée |
| Rectification | `meeting.notice-rectify` (`meeting.certify`), avant l’ouverture seulement, motif obligatoire ; les valeurs antérieures restent dans l’historique |
| Limite | Après approbation du PV, les preuves sont figées : une réception arrivée plus tard ne peut plus être ajoutée |

### N2-12 — Décision aux preuves incomplètes ou incohérentes (haute)

| Rubrique | Contenu |
| --- | --- |
| Cause | La création d’un mandat ne demandait qu’un PV approuvé |
| Risque | Produire un mandat à partir de décomptes ou de preuves modifiés ou disparus |
| Correction | Avant de créer un mandat ou de traiter l’exécution d’une décision : décision close avec quorum pour un mandat, PV approuvé, non invalidée, et chaque version approuvée dotée d’un dossier présent, à l’empreinte juste et concordant avec les données. Une rectification ne blanchit pas des données altérées. Les mandats déjà enregistrés ne changent pas |
| Décision antérieure sans dossier | Refusée (`DECISION_EVIDENCE_MISSING`) jusqu’à un réexamen documenté, `resolution.review`, réservé à la commande locale. Il enregistre les pièces vérifiées et l’empreinte des données du jour, sans créer de dossier rétroactif. Toute modification ultérieure l’annule |
| Incohérence | Aucun réexamen ne la lève : il faut invalider la décision et délibérer à nouveau |
| Prise d’effet | Un mandat enregistré avant sa date n’ouvre aucun droit et aucune opération liée à la fonction. À partir de cette date, `office.take-effect` revérifie la preuve et la validité de la décision, l’appartenance à l’organe, l’éligibilité, le référentiel en vigueur et les permissions demandées, puis les émet. Une permission retirée entre-temps n’est pas émise. L’acte est historisé ; il est local dès qu’il émet des habilitations |
| Limite | La vérification est un acte d’une personne habilitée, signalé dans l’espace responsable ; aucune tâche automatique ne l’exécute, et aucun droit n’existe tant qu’il n’est pas accompli. Une empreinte n’est pas une signature qualifiée |

### N2-13 — Prise d’effet d’un mandat fondé sur une décision remplacée (haute)

| Rubrique | Contenu |
| --- | --- |
| Cause | `office.take-effect` avait sa propre liste de contrôles, plus courte que celle de `office.record` : ni remplacement de décision, ni durée, ni sièges, ni vacance, ni compétence |
| Risque | Ouvrir des habilitations sur une décision remplacée ou devenue inapplicable entre l’enregistrement et la date d’effet |
| Correction | `assertAttribution` est le seul jeu de contrôles des deux moments : appartenance, durée, mode et organe compétent, décision définitive, preuves, non-réutilisation, remplacement par une décision ultérieure, fenêtre de dates, vacance, intérim, éligibilité, sièges, mandats consécutifs. Le mandat réexaminé n’est jamais compté contre lui-même |
| Désignation individuelle | Compétence à la date de la désignation : le mandat du décideur était alors en cours et n’a pas été annulé pour erreur. Conditions à la date d’effet : la fonction s’attribue toujours par cette voie, le désigné reste membre et éligible. La fin régulière du mandat du décideur n’efface pas sa désignation |
| Décision remplacée | Pour un siège unique, toute décision adoptée plus tard et non invalidée pour la même fonction et la même instance (`DECISION_SUPERSEDED`). Pour plusieurs sièges, le référentiel ne dit pas qui remplace qui : seul le nombre de sièges arbitre |
| Évolution du référentiel | La voie d’attribution changée depuis l’enregistrement demande une référence de réexamen ; une durée ou un nombre de sièges réduit, une éligibilité renforcée ou un organe devenu incompétent refuse la prise d’effet |
| Effet sur les conditions statutaires | Un mandat non vérifié ne compte plus comme exercé pour la voix prépondérante ni pour l’intérim ; une restauration d’accès ne lui émet aucun droit |
| Journal | `governance.office-effective` : version du référentiel, décision ou décideur, preuves, permissions émises et refusées. Un refus n’écrit rien et n’ouvre rien |
| Fichiers | [attribution.ts](../../apps/nassij/src/governance/attribution.ts), [commands.ts](../../apps/nassij/src/governance/commands.ts), [eligibility.ts](../../apps/nassij/src/governance/eligibility.ts), [meetings.ts](../../apps/nassij/src/governance/meetings.ts) |
| Preuves | [governance-audit.ts](../../tests/integration/governance-audit.ts) : décision valide, remplacée puis rétablie, invalidée, référentiel modifié (durée, voie, éligibilité, sièges), remplacement différé, désignation individuelle différée, aucune habilitation avant vérification, aucune duplication ; [governance.test.ts](../../tests/governance.test.ts) |

### N2-14 — Migration des mandats différés existants (moyenne)

| Rubrique | Contenu |
| --- | --- |
| Cause | Avant la migration 009, les habilitations d’un mandat à venir étaient créées dès l’enregistrement avec une date de début future ; la 009 initialisait `effect_pending` à `FALSE` |
| Risque | Des droits s’ouvrant seuls à la date prévue, sans réexamen |
| Correction | La [migration 010](../../apps/nassij/migrations/010-deferred-office-requeue.sql) traite chaque mandat non terminé, non commencé et jamais vérifié : permissions encore dues et leur périmètre conservés, mandat mis en attente, habilitations et délégations révoquées sans suppression |
| Habilitations déjà révoquées | Inchangées, et non redemandées. Celles retirées par une suspension du mandat restent demandées pour la vérification, comme une restauration les aurait rendues |
| Preuves manquantes | Aucune n’est créée. Un mandat sans décision, sans dossier probant ou sans attestation est refusé à la date d’effet ; il faut un réexamen documenté, ou le clore pour erreur et l’enregistrer à nouveau |
| Situation ambiguë | Mandat différé déjà commencé avant la migration : ses droits sont ouverts depuis sa date sous les anciennes règles. Ils ne sont pas retirés ; le journal porte `governance.office-effect-unverified` pour un réexamen par `office.review`. Choix refusé par l’audit : voir N2-15 |
| Historique préservé | Mandats en cours, terminés et leurs habilitations inchangés. Chaque neutralisation laisse `governance.office-effect-requeued` avec les permissions et les habilitations visées |
| Reprise | Chaque instruction peut être rejouée : après une interruption, la migration repart du début sans perte ni doublon |
| Preuves | [governance-migration.ts](../../tests/integration/governance-migration.ts) : bases 006, 007 et 008, interruption, double exécution ; [governance-audit.ts](../../tests/integration/governance-audit.ts) : prise d’effet après réexamen d’un mandat migré, suspendu ou remplacé ; installation neuve par l’ensemble de `test:db` |

### N2-15 — Mandats différés commencés sans vérification (haute)

| Rubrique | Contenu |
| --- | --- |
| Cause | La migration 010 ne neutralisait que les mandats non commencés ; les autres gardaient leurs droits, seulement signalés |
| Risque | Exercer des prérogatives (voix prépondérante, désignation, intérim, habilitations) sans que les conditions aient jamais été vérifiées |
| Correction | La [migration 011](../../apps/nassij/migrations/011-started-office-neutralisation.sql) vise tout mandat commencé après son enregistrement, jamais vérifié, ou dont l’enregistrement n’a laissé aucune trace. En cours, il rejoint le circuit `effect_pending` : habilitations directes et déléguées révoquées, sessions fermées, mandat ni terminé ni modifié. Seule la vérification complète `office.take-effect` rouvre les droits demandés ; les délégations sont à refaire |
| Actes dépendants | Table `governance_dependency` : désignations en chaîne, voix prépondérantes, actes appuyés sur la fonction ou ses habilitations, décisions familiales. Une désignation dépendante en cours est neutralisée elle aussi. Tant qu’une désignation ou une résolution n’est pas confirmée, elle ne produit plus d’acte (`DEPENDENCY_REVIEW_REQUIRED`) |
| Réexamen | `dependency.review` (confirmé ou contesté) par une personne disposant de `governance.manage` sur l’organe, autre que l’intéressé ; liste et formulaire FR/AR dans l’espace responsable. Contesté : invalider la résolution ou clore le mandat pour erreur |
| Preuves manquantes | Aucune n’est créée. Un mandat sans décision ni preuve suffisante reste fermé : le clore pour erreur et l’enregistrer à nouveau |
| Préservé | Mandats réguliers, mandats terminés ou expirés, droits détenus par un autre titre, habilitations déjà révoquées |
| Limites | Les actes du module identité (adhésions, personnes) ne journalisent pas l’habilitation utilisée et ne peuvent donc pas être rattachés ; les actes et décisions familiales listés ne sont pas bloqués rétroactivement, seulement soumis à l’examen |
| Preuves | [governance-migration.ts](../../tests/integration/governance-migration.ts) : bases 006 à 008, interruption, double exécution, délégation, droit indépendant, mandat expiré ; [governance-audit.ts](../../tests/integration/governance-audit.ts) : accès réels, désignation, voix prépondérante, exécution bloquée, suspension puis restauration, réexamen, prise d’effet |

### N2-16 — Périmètre des réexamens (haute)

| Point | Détail |
| --- | --- |
| Origine | Audit indépendant du 26/12/2026 sur le commit `c374638` |
| Constat | `dependency.review` n'exigeait l'autorité que sur l'organe du mandat source : un responsable limité à cet organe pouvait clore le réexamen d'un objet d'un autre organe. Reproduit par un test avant correction |
| Correction | `dependencies.ts` calcule pour chaque objet les organes propriétaires (mandat, décision et organe élu, acte, décision familiale) ; l'habilitation est exigée sur tous, plus `family.decide` pour une décision familiale. L'écran ne liste que ce que la commande accepterait |
| Conflits d'intérêts | Refus pour le titulaire du mandat source ou examiné, les présents, représentés et candidats d'une décision, l'auteur d'un acte, et les personnes d'une décision familiale ou leur représentant |
| Traçabilité | Le journal porte les habilitations mobilisées, les organes exigés et la conclusion précédente |
| Anomalie trouvée en auto-audit (N2-16-A) | Les actes signalés par la migration 011 ne bloquaient rien, même contestés. Un acte posé sur une décision ou sa réunion bloque désormais son exécution tant qu'il n'est pas confirmé |
| Migration | Aucune ; les migrations 001 à 011 sont inchangées |
| Tests | `governance-audit.ts`, section N2-16 : refus inter-organes, conflits d'intérêts, double habilitation journalisée, acte contesté, décision familiale |
| Limites | Les actes sans décision ni réunion (création d'organe, ajout de membre, passation) et les décisions familiales contestées restent signalés sans blocage : leur correction passe par les procédures ordinaires. Dans une petite structure, si aucun responsable désintéressé n'existe, l'examen passe par l'opérateur local avec preuve |

### QJ-01 — Citation de la déclaration à quinze jours

L’obligation relève de l’article 4 de l’annexe du décret exécutif 15-74 (alinéa final), et non de l’article 13. Corrigé dans ADMIN-GOUV-001, la feuille de route, le référentiel de recette et son test. Le délai ne change pas et aucune contrainte de production n’en est déduite.

## Références réglementaires

Loi 12-06, art. 18, 19 et 25 à 27 ([JORADP n° 02/2012](https://www.joradp.dz/FTP/JO-FRANCAIS/2012/F2012002.pdf)) ; décret exécutif 15-74, statut-type du CSA, art. 4 (déclaration des changements), 13 à 24, 26, 28 à 31, 36, 42 et 43 ([JORADP n° 11/2015](https://www.joradp.dz/FTP/jo-francais/2015/F2015011.pdf)). Ces textes ont été lus par transcription automatisée. **Ils ne sont pas qualifiés** et aucune contrainte de production n’en a été déduite.

## Tests et résultats

| Périmètre | Fichier | Résultat |
| --- | --- | --- |
| Acceptation N2-04 à N2-16, CSA et association fictifs, deux commissions et deux sections | [governance-audit.ts](../../tests/integration/governance-audit.ts) | Réussi sur MariaDB réelle |
| Refus en production (source locale « vérifiée », publication sans qualification) | [database.test.ts](../../tests/integration/database.test.ts) | Réussi |
| Reprise d’un schéma 006 rempli jusqu’au schéma 011, sans preuve reconstituée | idem | Réussi |
| Mandats différés depuis les schémas 006, 007 et 008 | [governance-migration.ts](../../tests/integration/governance-migration.ts) | Réussi |
| Non-régression lots 0, 1 et 2, sauvegarde et restauration, cinq profils fictifs, démarrage indépendant | `npm run test:db` | 19 sur 19 |
| Contraintes, publication, représentation canonique | [governance.test.ts](../../tests/governance.test.ts), `npm test` | 19 sur 19 |
| Écrans FR et arabe à 360 px, contrôle Axe WCAG 2.2 AA | les deux scénarios de gouvernance | Réussi |
| Types, lint, code inutilisé, dépendances, documentation | `typecheck`, `lint`, `unused`, `audit:deps`, `docs:check` | Réussi, 0 vulnérabilité |

L’analyse des secrets (gitleaks) et la construction des paquets sont vérifiées par les contrôles GitHub de la PR.

Les scénarios antidatent des lignes en base pour simuler l’écoulement des délais.

## Limites et réserves

- Une décision ultérieure, même pour le mandat suivant, bloque la prise d’effet d’un mandat à siège unique encore en attente.
- Aucune vérification automatique n’est rejouée après la prise d’effet : un changement postérieur relève du réexamen (`office.review`).
- Le tag `lot-1` est toujours absent du dépôt distant ; son envoi revient au porteur.

- Les délais de convocation et d’intérim sont comptés en jours de 24 heures écoulées.
- `completeObligation` d’une décision exige désormais que le PV de la séance soit approuvé.
- Une seule seconde convocation par réunion ; annulée, elle ne peut pas être recréée.
- Le caractère définitif d’une décision repose sur le PV approuvé et l’invalidation manuelle ; il n’y a pas de circuit de recours.
- Les PV approuvés avant cette migration n’ont pas de dossier (`DOSSIER_UNAVAILABLE`) ; les obligations anciennes ne sont rattachées à aucune instance.
- Les titulaires existants de `meeting.manage` doivent recevoir `meeting.record` pour tenir une séance.
- Les nouveaux libellés arabes attendent une relecture par une personne arabophone.
- La configuration des statuts et des habilitations reste locale ; une interface sécurisée pour les dirigeants est inscrite à la feuille de route.
- Restent ouvertes : N1-05, la qualification juridique des référentiels et contraintes, la valeur des procurations et du vote prépondérant par profil, la signature électronique, et les réserves avant production des lots précédents.

N2-01 à N2-03 restent corrigées comme décrit dans la [feuille de route](../../ROADMAP.md).
