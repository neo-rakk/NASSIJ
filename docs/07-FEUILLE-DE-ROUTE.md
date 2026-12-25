# Feuille de route de cadrage

## Terminé (fondation)

- [x] Nom : NASSIJ.
- [x] Objectif : gestion des associations et clubs amateurs dans le contexte algérien.
- [x] Modèle d'installation : autonome par structure, multisection, VPS/serveur/cPanel Node.js.
- [x] Horizon : connexion globale facultative, reportée.
- [x] Création du dépôt de référence et autorisation de documenter les fondations.
- [x] Première version des documents fondateurs.
- [x] Ouverture du registre fonctionnel par domaine : site public et publications (WEB-PUBLIC-001).

- [x] Cadrage initial des profils d'installation et du modèle de commercialisation, références INSTALL-PROFIL-001 et COM-LICENCE-001.

- [x] Périmètre confirmé : associations et clubs amateurs uniquement ; exclusion des ligues et fédérations (D-013).

- [x] Accompagnement des responsables dans leurs fonctions statutaires reconnu comme pilier stratégique, conjointement à l'exploitation (D-016).

- [x] Principe du moteur transversal de demandes et validations acté (D-019).

- [x] Cartographie des moteurs SOCLE-001 validée comme cible (D-020).
- [x] Serveur de licences dans le dépôt commun et destination cPanel mutualisé nassij.com validés (D-021).

- [x] Règle 0 (D-022), arbitrages métier de base dans REGLES-001, FINANCE-001 et SECURITE-001 ; contrainte commerce électronique D-023 documentée. Les choix fonctionnels sont actés par application de la règle ; la spécification, vérification externe et recette restent à accomplir.

## À faire — avant tout code

- [ ] Étude des textes algériens et matrice des exigences, profils juridiques et territoriaux.
- [ ] Construire la matrice profil → rôles, documents, sections, inscriptions, recettes et contrôles.
- [ ] Définir licence d'utilisation, durée longue juridiquement validée, conditions de renouvellement, offres, assistance, hébergement et réversibilité.
- [ ] Détailler le serveur commercial et de licences LICENCE-SRV-001 : portail, commandes, paiements, droits, distribution, protocole avec NASSIJ, tests de compatibilité, sécurisation des secrets et faisabilité cPanel.
- [ ] Détailler et tester sur scénarios les parcours d'accompagnement des bénévoles et dirigeants, instructions, échéances, procédures et passation des mandats (D-016).
- [ ] Gouvernance, statuts, organes, rôles, responsabilités et permissions : première étude des art. 25–27 loi 12-06 et de l'annexe 15-74 réalisée dans ADMIN-GOUV-001 ; vérifier consolidation, appliquer les défauts de REGLES-001 et établir la matrice détaillée des droits et circuits.
- [ ] Modèle organisationnel des sections et disciplines.
- [ ] Groupes d'adhérents : configuration initiale, critères, affectations, évolutions de saison/niveau, archivage, planning et permissions (GROUPES-001).
- [ ] Cycle de vie adhérents, familles, mineurs, inscriptions et autorisations ; choix du type de compte, responsable des paiements, autonomie financière par membre et transfert/rattachement familial avec demande et validation par responsable habilité obligatoire (FAMILLE-001, D-018).
- [ ] Détailler campagnes et catalogue public, dossiers et pièces par profil/activité, éligibilité, validation, réinscription et éventuels paiements (INSCRIPTION-001).
- [ ] Cotisations, paiements, recouvrement, comptabilité et contrôles.
- [ ] Activités, présences, communication, documents et parcours utilisateurs.
- [ ] Détailler le CMS, la personnalisation du site public, les publications et le parcours de connexion (WEB-PUBLIC-001).
- [ ] Sécurité, données, exploitation, contraintes de déploiement et compatibilité cPanel.
- [ ] Spécifier les types de demandes, acteurs, états, règles et circuits par profil, tests de permissions, exécution et historique (WORKFLOW-001).
- [ ] Détailler SOCLE-001 (cible validée) : dépendances, invariants et tests multi-profils ; distinguer conception initiale, besoins des lots et options reportées.
- [ ] Prioriser les modules et dresser la liste des exigences de lancement.
- [ ] Consolider, relire et valider le cahier des charges directeur.
- [ ] Décider ensuite de la stratégie technique et du plan de réalisation.

## Hors périmètre NASSIJ

- Gestion des ligues et fédérations : produit distinct futur, pas un module reporté de NASSIJ.

## Reporté

- Réseau global facultatif (nom de travail NASSIJ Connect).
- Annuaire inter-associations, identité fédérée et compte transversal.
- Développement applicatif, choix techniques détaillés et intégrations réelles tant que le cadrage n'est pas consolidé.

Mettre à jour les statuts au fil des décisions ; expliquer les changements et les blocages. Aucune tâche proposée n'est considérée comme réalisée sans preuve.

## Jalons de sortie du cadrage (D-022)

1. Matrice légale versionnée par profil et statut, textes consolidés, exigences, exceptions, pièces/délais et validation compétente ; cas non qualifiés non activables.
2. Cahier des charges directeur consolidé : FINANCE-001, SECURITE-001, REGLES-001, fiches existantes et matrice de permissions ; scénarios multi-profils, tests d'invariants, périmètre V1.
3. Démonstration de faisabilité cPanel (app et serveur licence), VPS et sauvegarde/restauration ; pas de dépendance obligatoire à une plateforme propriétaire payante supplémentaire.
4. Validation juridique/comptable/commerciale et des conditions réelles du prestataire, de l'hébergement, du domaine et des contrats avant vente. Tarifs, délais de support et coûts réels non fixés.
5. Plan de réalisation et autorisation explicite du passage au code. Aucun développement engagé.

## Consolidation D-024 — six travaux

| Travail | Spécification | Preuve restante |
| --- | --- | --- |
| Référentiel juridique | JURIDIQUE-001, base des profils et contrôles fixée | Consolidation exhaustive et qualification des profils/régimes, revue compétente |
| Rôles/permissions | RBAC-001 rédigée, défauts fixés | Matrice atomique finale et tests selon statuts/profil |
| Comptabilité/fiscalité | FINANCE-001 SCF et moteur fiscal fixés | Sous-comptes, modèles, qualification par opération, textes à date et validation CAC/comptable |
| Contrats | COMMERCIAL-002 clauses directrices rédigées | Vendeur, tarifs réels, SLA, domaine, fiscalité, CGV et annexes validées avant vente |
| cPanel | DEPLOIEMENT-001 architecture cible, grille H01–H12 fixées | Hébergeur réel autorisé, mesure et recette après autorisation code |
| CDC directeur | CDC-DIRECTEUR v1.0 de cadrage rédigé | Revue cohérence, preuves réglementaires, critères détaillés et autorisation code |

Ne plus relancer des arbitrages de métier couverts par la Règle 0. Les cases historiques de travaux restent ouvertes uniquement pour leurs preuves et détails explicités ci-dessus. Aucune preuve externe ou test n'a été exécuté fictivement et aucun développement n'a commencé.

## Préparation Codex Cloud

Les cinq documents racine ont été rédigés : [AGENTS](../AGENTS.md), [ARCHITECTURE](../ARCHITECTURE.md), [DATA-MODEL](../DATA-MODEL.md), [TEST-STRATEGY](../TEST-STRATEGY.md), [ROADMAP](../ROADMAP.md). La ROADMAP suit les lots de réalisation, preuves, anomalies et reports ; ce document conserve le cadrage. Les tests applicatifs et preuves externes restent non exécutés. Attendre autorisation explicite du passage au code.
