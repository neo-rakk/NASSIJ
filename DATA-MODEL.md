# Modèle conceptuel des données — NASSIJ

Version conceptuelle 1.0. Le [modèle physique du lot 0](docs/architecture/lot-0-modele.md) et les migrations initiales couvrent la partie installation et licence. Références : [CDC directeur](docs/cdc/CDC-DIRECTEUR.md), [architecture](ARCHITECTURE.md), [glossaire](docs/08-GLOSSAIRE-METIER.md), [SOCLE-001](docs/cdc/SOCLE-001.md). Les noms ci-dessous sont des noms conceptuels, pas des noms de tables imposés. Les champs légaux exacts, données sensibles, bases de traitement et durées de conservation doivent être qualifiés avant migration.

## 1. Deux domaines de persistance totalement séparés

Base A : une instance associative, ses adhérents, ses responsables, activités, finance et contenu. Elle comporte une seule entité juridique titulaire, identifiant d'instance stable, éventuels établissements/lieux internes et sections. Base B : clients du portail, offres, contrats, commandes, licences et artefacts. Aucune clé étrangère inter-bases ni réplication de dossiers d'adhérents. Les identifiants opaques d'installation et licence sont des références contractuelles, pas des identifiants de personnes.

## 2. Carte des agrégats principaux

```mermaid
erDiagram
    ORGANISATION ||--o{ SECTION : contient
    ORGANISATION ||--o{ ADHESION : accepte
    PERSONNE ||--o{ ADHESION : devient_membre
    PERSONNE ||--o{ MANDAT : exerce
    PERSONNE ||--o{ LIEN_FAMILIAL : est_liee
    FAMILLE ||--o{ LIEN_FAMILIAL : regroupe
    SECTION ||--o{ DISCIPLINE : organise
    DISCIPLINE ||--o{ ACTIVITE : propose
    ACTIVITE ||--o{ GROUPE : organise
    GROUPE ||--o{ AFFECTATION : accueille
    PERSONNE ||--o{ AFFECTATION : participe
    ACTIVITE ||--o{ CAMPAGNE : ouvre
    CAMPAGNE ||--o{ INSCRIPTION : recoit
    PERSONNE ||--o{ INSCRIPTION : beneficiaire
    PERSONNE ||--o{ CREANCE : beneficiaire
    CREANCE ||--o{ ALLOCATION : est_reglee_par
    PAIEMENT ||--o{ ALLOCATION : ventile
    ECRITURE ||--|{ LIGNE_ECRITURE : contient
    COMPTE_COMPTABLE ||--o{ LIGNE_ECRITURE : impute
    DEMANDE ||--o{ DECISION : fait_objet
```

Schéma volontairement synthétique. Il illustre le cas d'une activité organisée par une section/discipline ; une association peut proposer une activité licite directement au niveau de l'organisation, sans section/discipline obligatoire. Le modèle détaillé ci-dessous fait foi sur alternatives et cardinalités optionnelles.

## 3. Référentiels et installation

| Entité | Données conceptuelles / relations |
| --- | --- |
| Organisation | identité légale, objet statutaire, portée territoriale, siège, références d'enregistrement/agrément, état d'installation et identité visuelle ; une par instance |
| ProfilReglementaire / VersionProfil | nature juridique, champ territorial/spécifique, versions, dates d'effet, règles applicables, restrictions et modèles |
| SourceJuridique / RegleVersion | référence et article, version, dates d'effet, statut de vérification, champ, type (obligation/statut/standard/configuration), contrôle et preuve attendue |
| StatutOrganisation / Version | version datée des statuts/règlements licites, document et décisions associées, paramètres de gouvernance |
| Configuration / Capacite | valeurs par instance, capacité/module autorisé par profil, version et auteur ; une formule commerciale ne rend pas une obligation facultative |
| Saisons / Exercices | dates d'ouverture/clôture et états distincts ; périodes explicitement rattachées, pas de confusion entre année sportive, comptable et mandat |
| Installation | identifiant opaque stable, version logiciel et schéma, état qualification, droits locaux signés et historique technique minimal |

Transition de profil ou statut : demande/acte compétent, contrôle de validité, date d'effet, conserver ancien référentiel et contexte des opérations. Ne pas recréer de base ni convertir un statut particulier non vérifié vers un profil arbitraire.

La migration 003 ajoute `association_environment` (mode de la base dès sa première utilisation), `publisher_checkpoint` (séquence et empreinte par domaine de publication), `regulatory_snapshot` (version publiée et preuves immuables), `licence_history` (activation, renouvellement ou transfert entrant) et `login_attempt` (compteurs temporaires pseudonymisés). Elle rattache les licences déjà installées à leur historique sans réécrire les migrations précédentes. Les lignes historiques `capability_activation` restent conservées pour la reprise des données. Elles ne décident plus de l’accès au socle. L’export versionné sélectionne explicitement les champs de données et exclut les secrets d’authentification.

## 4. Identité, accès et gouvernance

| Entité | Données conceptuelles / relations |
| --- | --- |
| Personne | identifiant opaque permanent, identité et coordonnées strictement nécessaires ; séparée de l'adhésion et du compte. Peut exister sans compte, notamment enfant. |
| CompteUtilisateur / Session | compte nominatif lié à une personne, authentification et état ; pas de compte partagé familial ni de secret brut ; sessions révocables |
| Role / Permission | action atomique et ressource, critères d'état et périmètre ; attribution explicite et refus par défaut |
| Organe / Fonction / Mandat | organe statutaire, fonction, titulaire, mode d'élection/désignation, dates, preuve, vacance/intérim |
| Delegation / AttributionAcces | mandant, titulaire, habilitations, dates/limites, fondement et périmètre ; ni rôle ni licence n'étend la compétence statutaire |
| MembreOrgane / ListeElectorale | composition historique, qualité de membre et droit de vote selon statut, version arrêtée, voix consultative/délibérative |
| Reunion / Convocation / Presence | organe, type, date, agenda, convoqués, présence, quorum selon règle, preuves |
| Vote / Resolution | choix, agrégat, confidentialité selon mode légal, décision collective ; aucune reconstitution nominative indue d'un scrutin secret |
| ProcesVerbal / Formalite / Passation | document versionné, décision, destinataire, échéance sourcée, preuve de transmission, tâches et responsabilité |

Autorisation = personne + compte valide + action + ressource + mandat/délégation + périmètre + états + règle applicable. Administrateur technique séparé. Ne pas déduire un droit de vote de l'inscription ou du seul paiement. Révoquer l'accès lié à la fin du mandat, conserver preuve des actes passés.

## 5. Adhérents, familles et représentation

| Entité | Données conceptuelles / relations |
| --- | --- |
| Adhésion | personne, catégorie statutaire, candidature/décision, période d'effet, état, historique ; renouveler sans recréer personne |
| Famille | espace administratif de regroupement, pas une personne juridique ni débiteur collectif |
| LienFamilial | famille, personne, type, dates d'effet, demande/décision et statut |
| AutorisationRepresentation | personne représentée et représentant, fondement/consentement si applicable, preuve minimale, portée et période ; indépendante de la qualité de payeur |
| AutorisationAcces / ResponsabilitePaiement | bénéficiaire, personne autorisée, actions/périmètre, dates et preuve ; distinction accès, mandat de paiement et débiteur légal |
| MutationFamiliale | référence de demande et décision, ancienne/nouvelle relation, effet, preuve et revalidation avant application |

Compte famille est une expérience d'accès pour un ou plusieurs responsables nominatifs habilités, non un mot de passe commun. Refus ou retrait d'autorité limite immédiatement l'accès concerné selon règles de protection, même si mutation en attente. Toute mutation effective exige validation humaine habilitée. Un majeur peut gérer son propre compte, sans transfert de dette ou droit automatique. Impayé d'un bénéficiaire n'affecte ni ses frères/sœurs ni les autres activités sans règle applicable. Les données d'une ancienne famille ne sont pas exposées après perte de droits ; preuves de paiement légitimement accessibles préservées.

## 6. Activités et inscription

- Section (périmètre opérationnel et analytique) ; Discipline (sport/objet compatible) ; Activite (type de prestation licite, organisateur, règles). Une activité peut être directement rattachée à l'organisation ou à un périmètre autorisé. Les sections statutaires ne se confondent pas avec groupes/catégories. CSA omnisports exige au moins deux sections sportives, unisport une discipline selon profil vérifié.
- Groupe : activité/périmètre, saison, critères d'âge ou grade/niveau, capacité, état et version. CategorieReference/Grade/Niveau sont distincts du groupe opérationnel. Affectation lie personne et groupe et peut être issue d'une inscription ; dates, motif, choix, historique ; vérifier capacité et compatibilité. Archiver groupes utilisés, ne pas effacer l'historique.
- Campagne : activité ou type d'adhésion, fenêtre de dépôt, éligibilité, capacité, formulaire et tarif versionnés, audience et publication. FormulaireVersion / Champ / ExigencePiece : champs légitimes et règles ; pièces privées liées uniquement si nécessaires.
- Inscription/Dossier : campagne, demandeur habilité, bénéficiaire, statut, pièces, décision, éventuelle créance et réservation. Type adhésion distinct d'inscription à une activité ; non-adhérent admissible ne devient pas automatiquement membre. Un dossier soumis conserve ses versions. Paiement et validation ne sont pas confondus. Réservation/capacité contrôlée transactionnellement, liste d'attente et annulation historisées.
- SessionActivite : calendrier, lieu, groupe/encadrant, capacité et annulations/report. Presence, Progression, Evaluation, GradeAttribue : faits et résultats séparés ; demande de passage de grade n'attribue pas automatiquement le grade.
- Implémentation du lot 3 : `identity_match` (conclusion humaine « même » ou « différentes » entre deux fiches, jamais de fusion), `person_civil` et son historique, `activity_qualification` (catégorie, niveau ou condition vérifiés, datés et retirables).

## 7. Demandes, documents et communications

DefinitionWorkflow / Version : type, états, étapes, conditions, responsables autorisés et version. Demande : auteur, bénéficiaire, cible métier typée, version workflow, soumission. TacheInstruction, Decision : acteur habilité, mandat, date, motif, preuve, version. ExecutionDemande : état indépendant, idempotency key, résultat et référence métier, erreur et reprise. Contrôle métier refait à l'exécution. Les décisions collectives restent dans Gouvernance et sont référencées comme preuve, jamais remplacées.

ModeleDocumentVersion, DocumentEmis, PieceJustificative : données source/version, référence/numéro, langue, empreinte, accès, stockage privé, dates, statut, règle de conservation, lien à document signé si nécessaire. Séquences transactionnelles et portée légale vérifiée. Pas de réutilisation d'une pièce si non valide ou injustifiée. Médias publics séparés des pièces sensibles.

Page, Bloc, Theme, Article, PublicationVersion : brouillon, auteur/réviseur, état publication et date/audience. Audience explicite par périmètre, aucune URL ne donne accès à un document privé. Notification/ModeleNotification, Outbox/Tache : événements source, destinataire autorisé, statut/reprise ; pas de contenu sensible inutile. Formalites et échances reliées à l'obligation source versionnée.

## 8. Finance et comptabilité

| Entité | Relations / contrôle |
| --- | --- |
| TarifVersion / RegleTaxeVersion | activité/cotisation, période, montant, qualification fiscale, source, conditions, barème ; ne pas revaloriser les créances passées |
| Engagement / Créance | bénéficiaire, débiteur légal, objet exact, échéance, montant et ventilation initiale figée, fiscalité et statut |
| Paiement | payeur, mode autorisé, date, montant, confirmation, identifiant fournisseur ou rapprochement ; distinct du reçu |
| Allocation | paiement → créance, montant exact ; plusieurs paiements par créance et plusieurs créances par paiement ; solde dérivé ; surplus en attente traité explicitement |
| Avoir / Remboursement | référence à l'opération, montant, motif, décision et paiement inverse ; pas de suppression de dette/historique |
| CompteComptable / Journal / Exercice | plan SCF versionné après qualification, compte, journal, nature et période d'ouverture |
| Ecriture / LigneEcriture | en-tête source, exercice, date, statut ; lignes compte, débit/crédit, devise et analytique ; au moins deux lignes, total débit = crédit ; correction par contrepassation/référence |
| Budget / Enveloppe / EngagementDepense | exercice, section/activité, fonds/objet, prévu, engagé et réalisé ; autorisations selon compétences |
| Don / Subvention / Financement | origine, convention, autorisation, affectation, preuve et conditions ; registre des fonds affectés et rapprochement |
| CompteFinancier / AutorisationEspeces / Rapprochement | compte bancaire/financier conformément au régime applicable, autorisation espèces si concernée, relevés/lignes rapprochement, caisse opérationnelle si permise |
| JustificatifFinancier / ControleCloture | reçu/facture selon qualification, références, approbations, preuves de signature et statut ; clôture, contrôles et historique |

Argent : DZD, stockage en unités mineures entières ou décimal exact à échelle explicitée ; aucun float, règle d'arrondi documentée par opération et fiscalité. Toute allocation validée respecte montant disponible et solde de créance ; transaction + verrou/contrainte anti-concurrence ; surplus ne devient pas automatiquement cotisation. Ne pas numéroter un document depuis l'UI. Toute écriture validée équilibrée et non effaçable dans l'application ; périodes fermées contrôlées. Créances et paiements, caisse et compte bancaire, budget et comptabilité ne sont pas fusionnés. Analytique par section/activité/fonds, consolidation par entité sans double compte. Les règles fiscales non qualifiées bloquent la finalisation de l'opération concernée ; ne pas choisir un taux depuis un autre projet.

## 9. Base commerciale indépendante

ClientOrganisation, ContactHabilite, CompteClient et PreuveRepresentation ; OffreVersion, PrixVersion, Service, ContratVersion et AcceptationContractuelle ; Commande/LigneCommande, PaiementCommercial/Confirmation, Facture/Recu ; Licence/EmissionVersion/AutorisationInstallation, clé et statut, ValiditeUsage, période distincte d'hébergement/maintenance/support, Transfert/Renouvellement ; Release/Artefact/Compatibilite/Empreinte/Signature, AutorisationTelechargement ; TicketSupport et AccesSupport temporaire autorisé ; journal d'audit commercial. Paiement confirmé une fois, une émission idempotente par événement qualifié, pas de licence longue activée avant validation juridique, pas de clé privée en paquet. Contrats, commandes et licence versionnés ne réécrivent pas les achats passés. Aucun lien avec Personne/Adhesion/Famille de la base A.

## 10. Invariants transversaux et migration

Identifiants opaques stables (format à qualifier au lot 0), FK locales, unicité et contraintes explicites (pas de NIN comme clé primaire ni obligatoire universel), validation d'état par domaine, idempotence des mutations, journaux d'audit datés et minimisés, horodatage UTC + date civile/zone applicable pour échéances. Intervalle de validité et version historique explicites, contrôle de chevauchement selon type. Référentiel de règles immuable pour décisions passées. Séparer état courant, preuve et projection. Pièces et données sensibles avec contrôles d'accès côté serveur, rétention par finalité et obligation, effacement/rectification respectant conservation légale ; pas de suppression logique universelle qui contourne les droits.
 
Avant la première migration : diagrammes détaillés avec cardinalités, contraintes, index, stratégie ID/argent/temps, références aux exigences et tests. Vérifier les transactions transversales et l'intégrité sur DB de référence. Chaque migration testée sur base vierge et version précédente, restauration et rapport d'intégrité ; données fictives seulement. Les futurs identifiants Connect seront un mapping consenti, pas une synchronisation V1.

## Modèle physique du lot 1

La migration [004](apps/nassij/migrations/004-identity.sql) sépare identité, adhésion, compte et facteurs chiffrés. Les tables de mandats et délégations conservent autorité, date et périmètre. Liens familiaux, représentation et paiement sont distincts. Les demandes et transitions gardent la référence de l’autorisation, la date d’effet et l’historique. Les contraintes de lien et d’adhésion actifs uniques sont couplées au verrou d’installation pour contrôler les transitions concurrentes.

La [migration 005](apps/nassij/migrations/005-identity-consolidation.sql) ajoute les billets de récupération distincts, les preuves de représentation de chaque demande et le fondement complet de chaque transition. Les éléments de décision exportés comprennent les habilitations, leurs références, périodes et périmètres, ainsi que le mandat parent d’une délégation. Les anciennes transitions et liens restent dans leurs tables. Les autorisations attachées à un périmètre historiquement quitté sont révoquées à la migration lorsqu'une réémission ne peut pas être établie.

## Modèle physique du lot 2

La migration [006](apps/nassij/migrations/006-governance.sql) ajoute le référentiel versionné, les organes, l’historique de composition, les fonctions exercées et leurs habilitations, les réunions avec leur électorat figé, les résolutions, les versions de procès-verbal, les obligations et les passations. Elle ajoute à `identity_grant` un périmètre d’organe facultatif, sans modifier les lignes existantes. Les votes sont des totaux : aucun vote nominatif n’est enregistré.

La migration [007](apps/nassij/migrations/007-governance-consolidation.sql) ajoute les contraintes retenues avec chaque version du référentiel, les dates de convocation, l’organe cible des décisions et des obligations, les références de réexamen et de suspension, les rectifications de PV, les habilitations utilisées par chaque opération, les dossiers probants et les invalidations. Elle ne remplit aucune ligne existante. La migration [008](apps/nassij/migrations/008-notice-receipt.sql) ajoute la preuve de réception complétée après l’envoi. La migration [009](apps/nassij/migrations/009-office-effect.sql) retient les mandats en attente de prise d’effet et les permissions à émettre après vérification. La migration [010](apps/nassij/migrations/010-deferred-office-requeue.sql) place dans ce circuit les mandats différés enregistrés auparavant et non encore commencés : leurs habilitations programmées, et les délégations qui en dépendent, sont révoquées sans être supprimées, les permissions encore dues sont conservées avec leur périmètre, et les cas déjà commencés sans vérification sont seulement signalés au journal des preuves. Elle n’ajoute aucune table ni colonne.

La migration [011](apps/nassij/migrations/011-started-office-neutralisation.sql) neutralise les mandats différés commencés sans vérification et ajoute `governance_dependency` : mandat source, objet dépendant (mandat désigné, résolution, acte, décision familiale), conclusion de l’examen, auteur, date et référence. La table est comprise dans l’export.

## Modèle physique du lot 3

La migration [012](apps/nassij/migrations/012-activities.sql) ajoute les sections, groupes, affectations datées, séances et présences, les campagnes, les dossiers de famille (code conservé sous forme d’empreinte), les demandes avec leurs pièces et leur historique, et les grades. Elle ne modifie aucune table existante. Les pièces sont en base ; l’export en contient l’empreinte, pas le contenu.

La [migration 013](apps/nassij/migrations/013-rule-proposals.sql) ajoute les propositions de modification des paramètres statutaires : valeur avant et après, décision citée, auteurs, état et version créée.

## Modèle physique du lot 4

La [migration 014](apps/nassij/migrations/014-finance.sql) ajoute comptes, exercices, fonds affectés, écritures et lignes, créances individuelles, règlements et leur répartition, dépenses. Montants entiers en centimes. L’export d’identité comprend ces tables.

La [migration 017](apps/nassij/migrations/017-finance-controls.sql) lie une créance au dossier d’inscription, ajoute avoirs, suivi des impayés, remboursements, écritures manuelles proposées, couvertures de fonds, budgets et pièces jointes.

La [migration 016](apps/nassij/migrations/016-configuration.sql) ajoute l'attente d'entrée en vigueur (programmée, remplacée, annulée), suspend les versions enregistrées en avance et crée l'historique des paramètres d'administration ordinaire.


### Comptes de scan (045, D-132)

`account.role=scanner` est distinct des comptes individuels et techniques ; aucun rattachement `account_person`. `scanner_account` référence le compte et l'organisation ; `primary_slot` nullable et unique par organisation sélectionne le compte accessible en Gratuit, `revoked_at` conserve la révocation. Les invitations, facteurs et sessions restent dans les tables d'identité existantes. Les archives de réversibilité incluent uniquement les métadonnées du compte de scan, jamais le facteur, mot de passe, invitation ou session.


Migration 046 : `scanner_account.identification_enabled` règle l'identification en Pro. `scanner_scope` associe le compte à un type fermé (accès, séance, événement) et une cible explicitement validée dans l'organisation ; clé primaire composite, auteur et dates de création/révocation. Les contrôles de cible restent dans les moteurs métier ; l'affectation ne constitue ni un mandat ni une présence. Le registre est exportable sans secret.

Migration 047 : `valid_from` et `valid_until` facultatifs sur `scanner_account` et `scanner_scope`, instants UTC à la milliseconde, intervalle semi-ouvert ; valeurs NULL pour les comptes et affectations historiques. Le journal d'identité conserve les modifications et les bornes ; les exports de réversibilité les conservent. Aucun changement du quota Gratuit.

Migration 048 : `card_reader_equipment` inventorie les lecteurs de navigateur (profil et version du catalogue, connexion/suffixe déclarés, poste facultatif, diagnostic synthétique et révocation du registre). Il ne constitue ni une identité, ni un droit d'accès ; `card_access_terminal.diagnostic_at` mémorise le dernier diagnostic API authentifié, jamais un passage. Export des métadonnées sans jetons ou codes bruts. Les données existantes sont conservées.

Migration 049 : `card_print_template` contient les réglages de présentation communs (version, sous-titres FR/AR, accent validé, disposition, logo et photo approuvée facultatifs), auteur et instant de la dernière mise à jour. Le modèle courant ne réécrit aucune carte, aucun statut, identifiant ou date. Les paramètres sont inclus dans la réversibilité.


### B9 — Historique des cartes

`document_retention.category='member-card'` : décision de conservation propre à l’organisation, sans valeur par défaut, distincte des catégories de pièces d’inscription. Le moteur commun d’écriture est partagé. Échéance calculée depuis `member_card.ended_at` ou la fin du jour civil d’expiration ; `card_event_admission.card_id` interdit l’effacement de preuves liées. Purge explicite sous verrou, journalisée ; aucune nouvelle table ni migration.


### B12 — Titres d'activité

`ticket_policy` : politique explicite par offre, période réelle, lieu/formule FR/AR, référence et opérateur. `activity_ticket` : titre distinct lié au dossier d'inscription, identifiant opaque, émission/révocation et référence, unicité du titre non révoqué via colonne générée; aucun identifiant de membre dupliqué ni jeton en clair. Les critères de dossier, règlement et profil sont contrôlés en lecture dynamique. Migration 050.


### B13 — Entrées événementielles

Migration 051 additive : `ticket_policy.entry_mode` (once/daily), `cancelled_at` (invalidation des titres et entrées). `ticket_event_entry` : clé unique offre/personne/créneau (once ou jour civil algérien ISO), exactement une référence de carte ou billet, compte de contrôle et instant UTC. Les anciennes admissions sont conservées et consultées pour exclure un second accès ; aucun historique réécrit. Les références bloquent la purge d'une carte liée, exportées via le moteur commun.


### B14 — Rattachement de campagne à une séance

Migration 052 : `activity_session_offer` conserve une liaison unique et explicite séance/offre, référence, compte et instant. Le lien ne remplace pas le groupe de planification ni les inscriptions ; aucun nouveau registre de présence. `activity_attendance` garde sa clé séance/personne, le compte ayant enregistré ou rectifié le statut et le journal transversal. Les liens et preuves sont exportés sans QR ni secrets.


### B15 — Demandes de rattachement public au compte

Migration 053 : `registration_claim` associe une candidature publique, compte demandeur et identité du demandeur à l'instant de la preuve, personne candidate existante, état et instant de la demande/décision, auteur et référence. Une unicité conditionnelle empêche les demandes pendantes concurrentes identiques ; les états terminaux sont historiques. Le code de suivi n'est jamais stocké dans les demandes. Une décision indépendante peut renseigner `registration_application.person_id` sans changer son état ni créer de personne/compte/adhésion ; aucune réaffectation d'identité désignée. Les demandes et preuves sont incluses dans la réversibilité.

### B17–B18 — Invitation nominative et documents délivrés

Migration 054 additive : `identity_credential.participant_application_id` individualise le contexte de première activation d'un compte participant en attente ; les anciennes invitations n'ont pas de provenance inférée. Réémission sous verrou sur le dossier exact, avec digest existant et aucune récupération ; activation et désactivation effacent la provenance. La récupération sécurisée locale conserve son registre distinct. Aucun nouveau référentiel d'identité.

Migration 055 : `activity_attestation` désigne l'organisation, le dossier d'activité confirmé, la personne bénéficiaire et un `archive_file` unique dans l'archive privée ; intitulés FR/AR, date et référence de la délivrance, compte/instant de dépôt, compte/instant/référence de retrait. Le fichier n'est pas publiable via le registre courant ; journal et métadonnées exportés sans contenu brut, sauvegarde chiffrée avec contenu. `finance_payment.payer_person_id` (migration 017) distingue le payeur prouvé par identité de son libellé libre ; `finance_allocation` conserve la ventilation en centimes. Aucun document ou paiement synthétique en exploitation.
