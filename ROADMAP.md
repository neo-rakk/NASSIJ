# Feuille de route de réalisation — NASSIJ V1

Référence : [CDC directeur](docs/cdc/CDC-DIRECTEUR.md). Cette feuille suit la réalisation, tandis que [docs/07-FEUILLE-DE-ROUTE.md](docs/07-FEUILLE-DE-ROUTE.md) conserve le cadrage et les preuves externes. Date initiale : 25 décembre 2026. **Aucun lot de code autorisé ou lancé à ce stade.** Ne pas confondre document rédigé avec implémentation, test réussi ou mise en production.

## 1. Tableau de pilotage

| ID | Lot et objectif | Dépendances | État initial | Exigences / preuves |
| --- | --- | --- | --- | --- |
| P0 | Cadrage, CDC, Règle 0, socle fonctionnel | — | Documenté | docs/06-DECISIONS.md, CDC-DIRECTEUR, JURIDIQUE-001, RBAC-001, FINANCE-001 |
| P1 | Préparation Codex : instructions, architecture, modèle conceptuel, tests, roadmap | P0 | Documenté | AGENTS, ARCHITECTURE, DATA-MODEL, TEST-STRATEGY, ROADMAP |
| 0 | Socle et qualification technique | Autorisation code, P1, qualification des règles du lot | Non lancé | INSTALL-PROFIL, SOCLE, DEPLOIEMENT ; G0, T01, T21, T24 |
| 1 | Identité, accès, adhérents/familles | 0 | Non lancé | RBAC, FAMILLE, WORKFLOW, SECURITE ; T02–T07 |
| 2 | Gouvernance et accompagnement statutaire | 0,1 | Non lancé | ADMIN-GOUV, WORKFLOW, JURIDIQUE ; T03–T04,T16 |
| 3 | Organisation, groupes, activités et inscriptions | 0,1, socle workflow | Non lancé | GROUPES, INSCRIPTION ; T08–T10 |
| 4 | Finance, comptabilité et recouvrement | 0,1,3, règles financières qualifiées | Non lancé | FINANCE, RBAC ; T05,T11–T14,T23 |
| 5 | Site public, documents, communication | 0,1,3, services financiers pour inscription payante | Non lancé | WEB-PUBLIC, INSCRIPTION, SECURITE ; T09,T15,T22 |
| 6 | Serveur commercial et licences | 0, contrat partagé ; essais intégrés quand application disponible | Non lancé | LICENCE-SRV, COM-LICENCE, COMMERCIAL ; T17–T19,T24 |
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

Après autorisation explicite : commencer seulement le lot 0, lire AGENTS et CDC directeur, qualifier la stack et l'état réglementaire de ce qui sera implémenté, documenter ADR et tests, créer la base des deux applications et une tranche d'installation minimale testée, sans anticiper les lots suivants ni déployer de production. Rapport et preuve au registre ; intégrer sous CI verte et autorisation de fusion appropriée. Le dépôt reste actuellement documentaire.
