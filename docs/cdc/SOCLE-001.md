# SOCLE-001 — Cartographie des moteurs fonctionnels communs

Statut : architecture fonctionnelle cible validée (D-020), détails et séquençage à consolider, 25 décembre 2026. Source : discussion NASSIJ et retours d'expérience connus EGCSO ERP/MIHWAR (pas un nouvel audit de leurs dépôts). Aucun code ni décision de stack.

## Objectif

Prévoir les invariants, frontières et dépendances des moteurs nécessaires au démarrage, sans développer de plateformes génériques spéculatives. Un moteur peut être un service métier partagé et non un microservice. Profil juridique ne signifie pas formule commerciale ; permissions ne se déduisent pas d'un intitulé ni d'une licence. Un socle de données et règles communes, modules activables selon profil, une seule source de vérité par domaine.

## Socles déjà actés

- Profils réglementaires et configuration initiale par structure (D-011 / INSTALL-PROFIL-001).
- Inscription et dossiers adaptés (D-014 / INSCRIPTION-001).
- Classification/groupes (D-015 / GROUPES-001).
- Comptes et rattachements familiaux (D-017/018 / FAMILLE-001).
- Demandes et validation transversales (D-019 / WORKFLOW-001).
- Accompagnement statutaire, priorité fondatrice D-016 / ADMIN-GOUV-001. CMS public D-008/009.

## Compléments proposés, priorité A — fondations à définir avant développement

| Moteur/capacité | Responsabilité distinctive |
| --- | --- |
| Identité, rôles, habilitations et délégations | Identifiant stable par personne, mandats datés, permissions fines sur action/ressource/périmètre, séparation des tâches, contrôle serveur, révoquer accès, administrateur technique ≠ dirigeant. |
| Catalogue et règles d'éligibilité | Types d'adhésion, activité, prestation et tarifs possibles selon profil, groupe, dates, statuts ; séparer règles obligatoires et choix internes, expliquer un refus. Complète inscription existante. |
| Tarification, échéances et recouvrement | Versions de tarifs, périodicité, prorata/remises/exonérations si autorisés, calcul unique, montant figé pour l'engagement, reste dû par membre ; pas de blocage familial. Règle de prix selon nature engagement à définir, aucune copie automatique des politiques EGCSO. |
| Paiements, trésorerie et comptabilité | Encaissements, caisse/banque, affectations y compris groupées/partielles, rapprochement, remboursements, écritures/justificatifs, séparation recettes/dépenses, fonds/subventions affectés, clôture, règles financières validées. Moteur comptable précis et fiscalité à étudier, ne pas confondre créance avec paiement ni caisse avec compte comptable. |
| Documents, modèles et numérotation | Référentiel de modèles versionnés par profil/langue, documents issus des données fiables, identifiants en séquences définies, QR de vérification optionnel, exemplaires et versions historiques ; signature/formalisme à vérifier. |
| Temps, événements et historique | Saisons, exercices et mandats distincts, dates d'effet, règles versionnées, transitions et transferts sans réécriture du passé ; état au jour d'une opération et rapports historiques. |
| Audit et intégrité | Journal des décisions/écritures et changements sensibles, traçabilité acteur/date/motif, prévention doublons et concurrence, corrections traçables, confidentialité des logs et conservation à définir. |
| Configuration et capacités | Modules activables selon profil, politiques obligatoires non contournables, valeurs par défaut et ajustements explicites, menu et endpoints cohérents, migration de profil et vérification des incompatibilités. |
| Cycle de vie installation, sauvegardes et mises à jour | Préflight cPanel/VPS, configuration, installation idempotente, migrations versionnées, sauvegarde/restauration, échec/récupération, tests sur configurations prises en charge ; droits de licence séparés des obligations/statuts. |

## Priorité B — prévoir l'interface dès conception, réaliser avec les besoins V1

| Moteur/capacité | Responsabilité |
| --- | --- |
| Calendrier, ressources et présences | Sessions récurrentes, créneaux et conflit groupes/encadrants/lieux, annulation/report, capacité, pointage et historique. |
| Communications, notifications et relances | Événements source, préférences/canaux, audiences autorisées, modèles FR/AR, mise en file/relance anti-doublon et historique ; pas de service payant obligatoire. |
| Conformité et échéancier statutaire | Obligations sourcées et datées, événements déclencheurs/destinataires, tâches et preuves, rappels et accompagnement de chaque mandat ; s'appuie sur workflow, temps, documents, notifications, ne remplace pas avis juridique. |
| Reporting et agrégation | Indicateurs communs définis, sections et consolidé sans double compte, filtres par période et données historisées, accès selon droits ; rapprochement des rapports avec opérations sources. |
| Import/export et réversibilité | Import contrôlé Excel/CSV avec prévisualisation, détection doublons, mapping, erreurs, reprise ; export portable des données autorisées et documents. |

## Priorité C — anticipation, développement selon besoin réel

- Interopérabilité, identité fédérée facultative, API et versionnement de contrats pour NASSIJ Connect (reporté, pas de serveur central requis).
- Intégrations paiement/communication optionnelles et remplaçables. Licence et services de commercialisation étudiés à part (COM-LICENCE-001), ne pas rendre disponibilité des dossiers dépendante d'un serveur commercial.
- Analyse avancée, automatisation supplémentaire, extensions seulement après besoin validé. Aucun plugin de code arbitraire ni langage de règles universel requis.

## Retours d'expérience et garde-fous

- EGCSO ERP : anomalies B2B prix journalier / périodes, politique de tarif de départ spécifique au projet, incohérences facture : NASSIJ doit définir ses propres règles tarifaires, conserver versions et données de calcul, tester paiement et solde. Pas de tarif codé en dur.
- Workflow B2B, droits chefs d'unité/service : cycle de vie et séparation des rôles configurables, tests de non-contournement.
- Caisse et ventilation : distinguer créances et encaissements, accès temps réel selon droits, rapport réconcilié, historique des décisions et périmètres.
- Documents et QR anciennement propres EGCSO : identité et modèles configurables ; aucun préfixe ou libellé d'établissement imposé.
- Historisation des unités et ventilation historique : dates d'effet, mouvements historisés, rapports cohérents à la date choisie.
- Refonte MIHWAR : éviter profil test codé en dur, chemins inutilisés, duplication et compatibilité historique erronée ; appliquer configuration et scénarios multi-profils dès le début.
- Contrôles CI futurs : matrice association ordinaire, CSA unisport, CSA omnisports, plusieurs structures fictives ; droits positifs/négatifs, intégrité et arrondis, historique, transitions, migrations/restauration et compatibilité hébergement. Tester règles réelles et couvrir code utile sans imposer pourcentage arbitraire.

## Dépendances proposées et arbitrage

Identité + profil + calendrier/temps + audit → règles et catalogue → adhésion/inscription/groupes/workflows → créances/tarification/paiements → documents & communication → conformité/reporting ; exploitation et sécurité traversent l'ensemble. Ce n'est pas un ordre rigide de développement : livrer des tranches fonctionnelles verticales utilisables, avec le minimum de socle nécessaire à chacune.

Ne pas fusionner artificiellement moteurs distincts, ne pas confondre automatisme et workflow de décision ; respecter contrôle statutaire. La cartographie est validée comme cible (D-020) ; détailler les règles métier, textes, critères de recette, responsabilités et priorités. Le serveur de licences dans le même dépôt est validé (D-021) ; voir LICENCE-SRV-001. Aucun plan d'implémentation ou architecture infrastructure imposé.

## Application de D-022

Les arbitrages fonctionnels de [REGLES-001](REGLES-001.md) complètent cette fiche et priment sur les propositions historiques incompatibles. Distinguer obligation juridique applicable, statut, standard et configuration. Les textes consolidés, cas limites, matrices granulaires et critères de recette restent à établir ; aucune décision de conception ne vaut certification.
