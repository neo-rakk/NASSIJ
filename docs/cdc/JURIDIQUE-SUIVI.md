# JURIDIQUE-SUIVI — Écarts, décisions et portes de qualification

26 décembre 2026. Registre de suivi documentaire distinct de ROADMAP (développement). Complète [JURIDIQUE-002](JURIDIQUE-002.md), [CONFIG-REGLES-001](CONFIG-REGLES-001.md) et les preuves externes E01–E03 de [ROADMAP](../../ROADMAP.md). Le porteur autorise la configuration locale en l'absence de règle légale impérative, selon statuts et standards. La qualification juridique de la source et le pouvoir de configurer ne doivent pas être confondus. Aucun code, aucune publication réglementaire signée, aucune modification de main ni de la branche du lot 2.

## Écarts identifiés par la revue documentaire

| ID | Constat | Correction / action | Priorité / lot | Statut |
| --- | --- | --- | --- | --- |
| QJ-01 | La correction de citation CSA dans la PR #5, commit c3186c1, attribue à l'art.13 la déclaration à 15 jours, alors que la matrice J06 antérieure citait art.4. | Page 23–24 du [JO 11/2015](https://www.joradp.dz/FTP/jo-francais/2015/F2015011.pdf) relue en colonnes : alinéa final de l'art.4 de l'annexe (p.24, colonne de gauche, avant art.5). Art.13 commence dans la colonne droite. Corriger la référence dans ADMIN-GOUV-001, rapport et éventuels fixtures/contraintes ; ne pas changer le délai. | Avant clôture lot 2 | Corrigée dans la PR #5 (ADMIN-GOUV-001, fixture de recette, test, feuille de route) ; délai inchangé ; audit à confirmer |
| QJ-02 | A 18 contient une condition de publication pour opposabilité aux tiers ; ne pas confondre décision interne et preuve de publication. | Modéliser/recetter Q03-02 séparément d'un envoi administratif ; vérifier actualité et éventuelles procédures applicables. | Lot 2 / 5 | Exigence explicitée, couverture à contrôler |
| QJ-03 | Registre bénéficiaires effectifs non détaillé dans le CDC initial ; loi 25-10 et décret 26-163 de 2026. | Q08-04/05 : registre, déclaration CNRC, délais, confirmation annuelle, formulaire association, droits et conservation. Déterminer les personnes selon critères applicables, pas par leur seule qualité de membre/dirigeant. Vérifier instructions et canal effectif CNRC. | Gouvernance/finance avant production | Implémenté et testé sur données fictives (D-138) ; qualification et canal CNRC ouverts (#86) |
| QJ-04 | Modificatif 16-241 : l'exception primes/indemnités interdit de reprendre indistinctement l'ancien art.6 de 15-74. | Q08-02, distinguer source des fonds et nature de paiement, autres conditions à vérifier. | Lot 4 | Référence contrôlée ; recette et validation comptable ouvertes |
| QJ-05 | Loi 25-11 : DPO, registre traitements et incidents insuffisamment détaillés dans la base V1. | Q09-02/03/04 : désignation, registre, analyse d'impact selon champ, notification sous 5 jours à compter de connaissance et preuve. Formalités ANPDP/textes application à consolider. | Transversal lots 1,3,5,7 | Nouvelle exigence documentée |
| QJ-06 | Référentiel local gouvernance configuré par commande opérateur à c3186c1 ; pas d'espace administratif. | CFG-01–13 : interface sécurisée sur le moteur existant, preuve statutaire et droits ; statut incertain ne devient pas libre. | Tranche préalable/concomitante lot 3 | Spécification écrite, à développer après lot 2 |
| QJ-07 | Des tests fictifs de procurations, nombre de sièges, prépondérance, durée et délai ne qualifient pas leurs valeurs pour des statuts réels. | Q03-07–15 : vérifier texte original arabe / instructions, séance et décision, délais civils, contraintes et cas de refus. Qualification et publication avant production. | Lot 2 / publication | À consolider |
| QJ-08 | Adhésion et cotisation CSA, droit de vote et exclusions ne sont pas réductibles à l'inscription d'un pratiquant dans un groupe. | Q04-02/03 et Q03-15 : demande signée et bureau, montant AG, délais RI, cotisation à jour électorat/éligibilité, procédures disciplinaires. | Lot 3/4 | Texte identifié, couverture à recetter |
| QJ-09 | Référence loi sport 13-05 seule insuffisante ; ordonnance 23-01/2023 approuvée par 23-16. | Inclure chaîne de sources dans le registre sport ; vérifier règles d'application par activités. | Lot 3 | Modificatif identifié |
| QJ-10 | Aucune qualification intégrale hôte, statut vendeur, fiscalité et licence longue à ce jour. | Maintenir E01–E03 et portes techniques/commerciales ; pas de service vendu sans preuve. | Lots 4,6,7 | Ouvert |

## Pilotage de la qualification

| Domaine | État documentaire | Prochain résultat exigé |
| --- | --- | --- |
| JUR-01 | Matrice initiale renforcée | Textes consolidés, statuts/portée et régimes particuliers qualifiés |
| JUR-02 | Articles principaux identifiés | Dossier CSA, arrêté constitution, articulation art.77 et statut-type |
| JUR-03 | Matrice détaillée/écarts établis | Revue des origines et variantes, tests par profil et preuves de compétence |
| JUR-04 | Adhésion/discipline détaillées | Statut et RI, sanction-type, processus de décision |
| JUR-05 | Protection et distinction des rôles spécifiées | Code famille/civil consolidé et cas de représentation validés |
| JUR-06 | Invariants de partie double et contrôle identifiés | Plan SCF adapté et validation comptable/CAC |
| JUR-07 | Garde-fous documentés | Régime espèces, DGI, déclarations, barèmes en vigueur, paiement autorisé |
| JUR-08 | Nouvelle obligation CNRC identifiée | Formulaires, critères BE, textes d'application et recette |
| JUR-09 | Modificatif 2025 repris | Formalités ANPDP, carnet et analyse d'impact, transferts, droits |
| JUR-10 | Distinction signature/preuve établie | Conditions signatures, durées conservation et modèle documentaire |
| JUR-11 | Règles transversales et sport principales identifiées | Référentiels de discipline et d'activité avant activation |
| JUR-12 | Cadre e-commerce/contrats conservé | Qualification vendeur, fiscalité, contrats et licence longue |
| JUR-13 | Spécification détaillée et 13 recettes | Implémentation intégrée aux moteurs existants et CI |
| JUR-14 | Workflow de veille et publication spécifié | Responsable de veille, preuve de revue, publication éditeur signée réelle après validation |

## Critères de clôture

Pour chaque exigence : référence officielle et version, champ d'application, date d'effet, classification, valeur/borne ou clause locale applicable, compétence, contrôle serveur, test identifié et résultat, pièce ou preuve réelle, décision de qualification et publication vérifiée. Ne pas clôturer un point sur une seule CI verte ou sur une lecture automatique. Le développeur peut réaliser les moteurs génériques et recettes fictives autorisés, mais pas prétendre avoir qualifié une norme ou activer un traitement réel incertain.

La PR documentaire doit être intégrée de manière coordonnée après revue du porteur ; les écarts concernant la PR #5 sont transmis sans intervention extérieure sur cette branche. Les profils réels, le portail transactionnel, l'exploitation réelle et la vente restent soumis à leurs portes distinctes.
