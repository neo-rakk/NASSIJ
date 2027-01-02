# Correspondance du comparateur commercial avec les exigences V1.1

Source : comparateur du porteur `nassij-local/features-matrix.js`, lu sans modification le 2 janvier 2027. 60 lignes : 39 communes Gratuit et Pro, 21 propres à Pro.

« Recette » désigne une recette automatisée exécutée par la CI (fichiers de `tests/integration/` sauf chemin contraire). L'état vient de [EDITIONS-001](EDITIONS-001.md). Il ne vaut ni qualification réelle (#86), ni autorisation de vente. Les profils sont fictifs tant que Q04 n'est pas faite.

## Identité unique, Adhérents & Espaces Famille

| # | Fonctionnalité du comparateur | Édition et profils | ED | État | Recette | Écart |
|---|---|---|---|---|---|---|
| 1 | Dossier unique permanent par personne (multi-sections et multi-saisons) | Gratuit (associations) et Pro (tous profils) | ED-007 | T | `identity-nin.ts`, `identity-consolidation.ts`, `admission.ts` | — |
| 2 | Identification sécurisée par NIN (18 chiffres), chiffrement local et détection des doublons | Gratuit (associations) et Pro (tous profils) | ED-004, ED-007 | T, T | `identity-nin.ts`, `totp.ts` | — |
| 3 | Recueil et traçabilité du consentement versionné (droit d’accès et rectification) | Gratuit (associations) et Pro (tous profils) | ED-004 | T | `identity-nin.ts`, `communication-scenarios.ts` | — |
| 4 | Suivi automatique de la majorité civile (19 ans) avec alerte anticipée à 90 jours | Gratuit (associations) et Pro (tous profils) | ED-008, ED-009 | T, T | `family-space.ts` | — |
| 5 | Gestion des litiges d’identité sans blocage du foyer ni des paiements en cours | Gratuit (associations) et Pro (tous profils) | ED-009 | T | `identity-consolidation.ts`, `family-space.ts` | — |
| 6 | Comptes individuels et Comptes Famille multi-membres avec séparation payeur / bénéficiaire | Gratuit (associations) et Pro (tous profils) | ED-008 | T | `family-space.ts`, `finance.ts` | — |
| 7 | Demandes de rattachement et transfert familial encadrées avec validation humaine | Gratuit (associations) et Pro (tous profils) | ED-009 | T | `family-space.ts`, `identity-consolidation.ts` | — |
| 8 | Habilitations fines (RBAC à 3 niveaux), mandats, délégations et révocation automatique | Gratuit (associations) et Pro (tous profils) | ED-004, ED-010 | T, T | `account.test.ts`, `governance-consolidation.ts` | E3 |

## Gouvernance statutaire & Accompagnement des dirigeants

| # | Fonctionnalité du comparateur | Édition et profils | ED | État | Recette | Écart |
|---|---|---|---|---|---|---|
| 9 | Profils juridiques algériens intégrés (communale, wilaya, inter-wilayas, nationale) | Gratuit (associations) et Pro (tous profils) | ED-003 | T | `database.test.ts` | E1 |
| 10 | Gestion des organes (AG, bureau exécutif, commissions), mandats, intérims et historique | Gratuit (associations) et Pro (tous profils) | ED-013 | T | `governance-consolidation.ts`, `takeover.test.ts` | — |
| 11 | Réunions et AG : convocations, preuves de transmission, présence, procurations et quorum | Gratuit (associations) et Pro (tous profils) | ED-014 | T | `governance-audit.ts`, `governance-consolidation.ts` | — |
| 12 | Scrutins, résolutions, procès-verbaux (PV) avec empreinte d’intégrité et suivi des décisions | Gratuit (associations) et Pro (tous profils) | ED-014 | T | `governance-audit.ts` | — |
| 13 | Assistant statutaire par fonction (Président, SG, Trésorier), échéances et dossier de passation | Gratuit (associations) et Pro (tous profils) | ED-015 | T | `governance-audit.ts` | — |
| 14 | Registres officiels, correspondances, rapports moraux/financiers et bénéficiaires effectifs | Gratuit (associations) et Pro (tous profils) | ED-016 | T | `governance-audit.ts`, `beneficiaries.ts`, `tests/beneficiaries.test.ts` | E4 |
| 15 | Moteur transversal de demandes et circuits de validation multi-étapes | Gratuit (associations) et Pro (tous profils) | ED-017 | T | `governance-audit.ts` | — |
| 16 | Gouvernance spécialisée CSA (quorum 2/3, 2e convocation 8 j, mandats 4 ans, sections omnisports, délais 15 j) | Pro, profils CSA | ED-019 | T | `governance-audit.ts` | E2 |

## Reprise de l’existant & Imports de données

| # | Fonctionnalité du comparateur | Édition et profils | ED | État | Recette | Écart |
|---|---|---|---|---|---|---|
| 17 | Installation au choix : nouvelle organisation ou structure existante en cours de mandat | Gratuit (associations) et Pro (tous profils) | ED-001, ED-011 | T, T | `install.test.ts`, `takeover-scenarios.ts` | — |
| 18 | Centre de reprise par domaine (mandats réels, PV, adhérents, soldes, patrimoine, archives) | Gratuit (associations) et Pro (tous profils) | ED-011, ED-013 | T, T | `takeover-scenarios.ts`, `takeover.test.ts` | — |
| 19 | Import standard CSV / Excel avec aperçu, contrôle des doublons et validation atomique | Gratuit (associations) et Pro (tous profils) | ED-011 | T | `import.ts` | — |
| 20 | Imports avancés : modèles de correspondances de colonnes enregistrés et opérations en masse | Pro (associations et CSA) | ED-012 | T | `import.ts` | — |

## Sections, Groupes, Activités & Inscriptions en ligne

| # | Fonctionnalité du comparateur | Édition et profils | ED | État | Recette | Écart |
|---|---|---|---|---|---|---|
| 21 | Gestion multisection et groupes dynamiques (par âge, niveau, créneau, discipline…) | Gratuit (associations) et Pro (tous profils) | ED-020 | T | `activities.ts` | — |
| 22 | Catalogue d’activités, ateliers, stages, formations, événements et agenda partagé | Gratuit (associations) et Pro (tous profils) | ED-021 | T | `activities.ts`, `site-scenarios.ts` | — |
| 23 | Adhésion et renouvellement en ligne depuis le site public avec dossier et suivi familial | Gratuit (associations) et Pro (tous profils) | ED-022 | T | `activities.ts`, `admission.ts` | — |
| 24 | Feuilles de présence manuelles, suivi de participation et délivrance d’attestations | Gratuit (associations) et Pro (tous profils) | ED-023 | T | `activities.ts`, `family-space.ts` | — |
| 25 | Campagnes d’inscriptions en ligne aux activités, stages, formations et événements | Pro (associations et CSA) | ED-053 | T | `activities.ts` | — |
| 26 | Ouverture aux participants externes, codes d’invitation et tarifs différenciés par public | Pro (associations et CSA) | ED-053 | T | `activities.ts` | — |
| 27 | Espace participant externe : programme personnel, historique des séances et documents | Pro (associations et CSA) | ED-053 | T | `activities.ts`, `family-space.ts` | — |
| 28 | Planification avancée : séries de séances, détection automatique des conflits (groupe, lieu, encadrant) | Pro (associations et CSA) | ED-026 | T | `activities.ts` | — |

## Cartes d’adhérent, E-billets, QR Code & Contrôle d’accès

| # | Fonctionnalité du comparateur | Édition et profils | ED | État | Recette | Écart |
|---|---|---|---|---|---|---|
| 29 | Carte d’adhérent numérique et imprimable (format CR80 et planches groupées A4 / PDF) | Gratuit (associations) et Pro (tous profils) | ED-024 | T | `cards-scenarios.ts` | — |
| 30 | Modèle de carte personnalisable aux couleurs de la structure avec aperçu bilingue | Gratuit (associations) et Pro (tous profils) | ED-024 | T | `cards-scenarios.ts` | — |
| 31 | Gestion sécurisée des photos d’identité (WebP sans EXIF, validation par le bureau) | Gratuit (associations) et Pro (tous profils) | ED-024 | T | `cards-scenarios.ts` | — |
| 32 | QR Code authentifié localement, révocable et vérification simple (caméra, image ou saisie) | Gratuit (associations) et Pro (tous profils) | ED-024 | T | `cards-scenarios.ts` | — |
| 33 | Émission et vérification d’E-billets événementiels à usage unique | Pro (associations et CSA) | ED-025 | T | `cards-scenarios.ts` | — |
| 34 | Pointage automatisé des présences par scan (adhérents et participants externes) | Pro (associations et CSA) | ED-025 | T | `cards-scenarios.ts` | — |
| 35 | Contrôle d’accès des installations : zones, postes et créneaux horaires (heure d’Algérie) | Pro (associations et CSA) | ED-025 | T | `cards-scenarios.ts` | — |
| 36 | Bureau de scan plein écran, comptes d’opérateurs dédiés (MFA), lecteurs QR et terminaux API | Pro (associations et CSA) | ED-025 | T | `cards-scenarios.ts` | — |
| 37 | Statistiques et rapports de fréquentation filtrables (7 / 30 / 90 jours, zone, poste, motif) | Pro (associations et CSA) | ED-025 | T | `cards-scenarios.ts` | — |

## Gestion sportive spécialisée CSA (Unisport & Omnisports)

| # | Fonctionnalité du comparateur | Édition et profils | ED | État | Recette | Écart |
|---|---|---|---|---|---|---|
| 38 | Annuaire omnisport, sections sportives, disciplines, saisons, catégories et équipes | Pro, profils CSA | ED-028 | T | `activities.ts`, `sport-catalogue.ts` | — |
| 39 | Dossiers sportifs : affiliations du club, licences sportives, assurances et aptitude médicale | Pro, profils CSA | ED-029 | T | `sport-dossiers.ts` | — |
| 40 | Grades et ceintures : historique par discipline, prérequis et campagnes d’examen | Pro, profils CSA | ED-030 | T | `sport-exams.ts` | — |
| 41 | Compétitions et déplacements sportifs : calendrier, convocations, résultats et dossiers | Pro, profils CSA | ED-031 | T | `sport-competitions.ts` | — |
| 42 | Analytique financière dédiée aux sections sportives, subventions et cosignature CSA | Pro, profils CSA | ED-042 | T | `finance.ts` | E6 |

## Finances, Comptabilité SCF, Budget & Patrimoine

| # | Fonctionnalité du comparateur | Édition et profils | ED | État | Recette | Écart |
|---|---|---|---|---|---|---|
| 43 | Créances et cotisations individualisées en DZD, paiements partiels ou groupés et reçus | Gratuit (associations) et Pro (tous profils) | ED-032 | T | `finance.ts`, `membership-fee.ts` | — |
| 44 | Encaissements (virement, CCP, modes autorisés), rapprochement manuel et remboursements | Gratuit (associations) et Pro (tous profils) | ED-033 | T | `finance.ts` | — |
| 45 | Comptabilité générale en partie double (SCF classes 1 à 7) : journaux, grand livre, balance, bilan | Gratuit (associations) et Pro (tous profils) | ED-034 | T | `finance.ts`, `tests/finance-reports.test.ts` | E5 |
| 46 | Clôture d’exercice, corrections par contrepassation uniquement et accès contrôle CAC | Gratuit (associations) et Pro (tous profils) | ED-034 | T | `finance.ts`, `tests/finance-reports.test.ts` | — |
| 47 | Budget prévu / engagé / réalisé, analytique par section, fonds affectés et dépenses | Gratuit (associations) et Pro (tous profils) | ED-035 | T | `finance.ts`, `activities.ts` | — |
| 48 | Registres des dons, subventions, conventions et inventaire du patrimoine / équipements | Gratuit (associations) et Pro (tous profils) | ED-036, ED-040 | T, T | `finance.ts`, `import.ts` | — |
| 49 | Recouvrement avancé : scénarios de relance planifiés, échéanciers assistés et outbox métier | Pro (associations et CSA) | ED-038 | T | `finance.ts` | — |
| 50 | Pilotage financier avancé : projections, simulations et comparaisons multi-exercices | Pro (associations et CSA) | ED-039 | T | `finance.ts` | — |
| 51 | Gestion matérielle avancée : prêts nominatifs, réservations, entretien et quarantaine retours | Pro (associations et CSA) | ED-041 | T | `import.ts` | — |

## Site web public, Communication, Documents & Exploitation

| # | Fonctionnalité du comparateur | Édition et profils | ED | État | Recette | Écart |
|---|---|---|---|---|---|---|
| 52 | Site web public personnalisable sans code (logo, couleurs, polices, menus, pages, actualités) | Gratuit (associations) et Pro (tous profils) | ED-043 | T | `site.test.ts`, `site-scenarios.ts` | — |
| 53 | Publications par audience (public, adhérents, familles, section), notifications et courriels SMTP | Gratuit (associations) et Pro (tous profils) | ED-044 | T | `site-scenarios.ts`, `communication-scenarios.ts` | — |
| 54 | Tableaux de bord opérationnels par fonction, recherches, modèles documentaires et exports | Gratuit (associations) et Pro (tous profils) | ED-047 | T | `governance-audit.ts`, `site-scenarios.ts` | — |
| 55 | Interface bilingue Français / Arabe (RTL) native, responsive mobile et accessible (WCAG AA) | Gratuit (associations) et Pro (tous profils) | ED-006 | T | `site-scenarios.ts`, `communication-scenarios.ts` | — |
| 56 | Instance autonome hébergée en Algérie (cPanel Node.js / VPS), sécurité MFA et journal d’audit | Gratuit (associations) et Pro (tous profils) | ED-001, ED-004 | T, T | `install.test.ts`, `account.test.ts` | — |
| 57 | Sauvegardes chiffrées (base et pièces privées), restauration, export personnel et réversibilité | Gratuit (associations) et Pro (tous profils) | ED-005 | T | `backup.test.ts`, `upgrade-chain.test.ts` | — |
| 58 | Installation guidée simplifiée, activation par clé unique et mises à jour intégrées | Gratuit (associations) et Pro (tous profils) | ED-002, ED-049 | T, T | `activation.test.ts`, `portal.test.ts`, `versions.test.ts` | — |
| 59 | Site public en marque blanche (masquage de la signature NASSIJ) | Pro (associations et CSA) | ED-054 | T | `site-scenarios.ts` | — |
| 60 | CMS et communication avancés : modèles éditoriaux bilingues enrichis et campagnes segmentées | Pro (associations et CSA) | ED-045 | T | `site-scenarios.ts`, `communication-scenarios.ts` | — |

## Écarts entre le comparateur et le cahier des charges

Aucun écart n'est résolu en retirant une fonction au socle Gratuit.

| Écart | Constat | Affirmation commerciale à préciser | Obligation réelle à qualifier |
|---|---|---|---|
| E1 | « Profils juridiques algériens intégrés » : les profils livrés sont fictifs. | Préciser le texte : le logiciel accueille des profils publiés et signés ; aucun profil réel n’est encore fourni. | Qualifier le profil réel de chaque type et ressort avant usage (Q04, #86). |
| E2 | La ligne CSA annonce deux tiers, 8 jours, 4 ans et 15 jours ; la recette porte sur des statuts fictifs paramétrés. | Préciser : ces valeurs se règlent dans le référentiel de la structure. | Confirmer chaque valeur, sa source officielle et sa version (Q04, #86). |
| E3 | « Habilitations à 3 niveaux » : ce nombre n’est défini nulle part au cahier des charges. | Préciser ce que désignent les niveaux (rôles statutaires, mandats et délégations, permissions par périmètre). | Aucune obligation identifiée ; ne pas en présenter une. |
| E4 | « Registre des bénéficiaires effectifs » annoncé au socle : ajouté au socle V1.1 sur décision du porteur (ED-016). | Préciser : le logiciel tient le registre et prépare le dossier ; il ne dépose rien au CNRC. | Loi 05-01 art. 8 bis et décret 26-163 ; critères, modèle, délais et canal réel à confirmer (Q08-04/05, #86). |
| E5 | « SCF classes 1 à 7 » : le plan comptable livré est provisoire. | Préciser : plan paramétrable, à valider par un comptable. | Qualifier le plan applicable (Q09, #86). |
| E6 | « Cosignature CSA » : la revue par le président et le trésorier existe ; ce n’est pas une signature légalement qualifiée. | Écrire « double validation » avec cette réserve. | Vérifier les conditions d’une signature qualifiée avant tout usage de ce terme (loi 26-02, #86). |

## Exigences sans ligne dans le comparateur

Aucune. Elles restent livrées : leur absence du comparateur ne les rend ni payantes ni facultatives.

## Reports V1.2

ED-018, ED-027, ED-037, ED-046, ED-048 et ED-050 restent reportées. Aucune ligne du comparateur ne s'appuie sur elles.
