# CONFIG-REGLES-001 — Administration réglementaire, statutaire et métier

Mandat du porteur du 26 décembre 2026 : si aucune disposition impérative ne fixe une règle, permettre sa configuration depuis l'administration, dans les limites des statuts, règlements et standards applicables. Complément à [JURIDIQUE-002](JURIDIQUE-002.md), [REGLES-001](REGLES-001.md), [INSTALL-PROFIL-001](INSTALL-PROFIL-001.md), [WORKFLOW-001](WORKFLOW-001.md) et [RBAC-001](RBAC-001.md). Cette spécification documentaire n'autorise ni le déploiement ni le démarrage non coordonné d'un lot. Réutiliser le moteur de règles, la publication signée, les mandats et le workflow déjà présents, jamais un second système parallèle.

## 1. Principe impératif

Loi et réglementation applicables > statuts et règlement intérieur licites > standards métier reconnus > préférence d'organisation. En l'absence de prescription supérieure, proposer les standards du métier, puis un paramétrage adapté. Un standard facultatif peut être remplacé par une configuration licite ; une règle statutaire nécessite la décision de l'organe compétent. Une licence commerciale n'altère jamais cette hiérarchie.

Ne pas confondre :
- règle réellement non imposée par un texte applicable (S/M/C selon source) ;
- règle imposée mais laissant un intervalle ou des options licites (E) ;
- règle non vérifiée ou dont le champ est ambigu (I). Une absence de résultat de recherche, un texte indisponible ou une interprétation contestée ne prouvent pas l'absence de règle.

## 2. Paramètres et autorité de modification

| Type | Origine | Écriture autorisée | Exemple |
| --- | --- | --- | --- |
| L | Obligation ou interdiction réglementaire qualifiée | Publication éditeur signée uniquement ; lecture locale | Délai de déclaration réglementaire, interdiction transfert de fonds, obligation journal |
| E | Domaine autorisé par une règle supérieure | Responsable local habilité, dans bornes et compétences | Effectif encadré d'un organe, options légales |
| S | Statuts ou règlement intérieur licites | Proposition et approbation de l'organe compétent ; opérateur exécute après preuve | Quorum de droit commun, cotisations, règle d'adhésion ou de convocation |
| M | Standard métier | Responsable local habilité, justification si risque | Cycle relance, modèles de dossiers, capacité d'activité |
| C | Préférence locale libre | Responsable local habilité | Charte graphique, groupes, horaires, libellés |
| I | Qualification manquante | Aucune mutation de la règle supérieure ; instruction documentaire | Régime fiscal non vérifié, validité de procuration non démontrée |

Deux axes distincts : classification de règle (L/E/S/M/C/I), état de preuve (repérée, lue, revue, approuvée, publiée, retirée). Une règle L une fois qualifiée ne devient pas S par changement de statut local. Norme de sécurité adoptée comme invariant produit (p. ex. intégrité journal) reste verrouillée même si pas prescrite comme telle par la loi.

## 3. Centre de configuration : parcours fonctionnels

### Installation

1. Choisir profil juridique réel et version qualifiée ; les profils fictifs restent en mode recette isolé.
2. Renseigner identité, preuve constitutive et autorité, statuts/RI, activités autorisées, sections et groupes, responsables et délégations, contextes régulés.
3. Afficher les paramètres hérités L/E en expliquant source et limites ; ne pas permettre de désactiver un contrôle.
4. Recueillir valeurs S avec référence de clause, pièce/version et décision applicable, puis les valeurs M/C. Import possible en brouillon ; jamais d'application directe de texte OCR.
5. Détecter incohérences et valeurs manquantes ; afficher l'état de qualification par fonctionnalité et preuve restant à produire. Une instance non qualifiée ne peut pas activer un profil réel fictivement.

### Exploitation

| Écran | Fonctions requises | Autorité |
| --- | --- | --- |
| Profil et textes applicables | Nature, portée, statut, affiliation, sources, date d'effet, publication, évolution du profil | Consultation autorisée ; transition qualifiée approuvée par organe compétent |
| Statuts / RI | Versions, annexes, références, comparaison, dossier de modification et transmission | SG prépare si habilité ; organe compétent approuve selon profil ; responsable exécute |
| Gouvernance | Organes, sièges, attribution des fonctions, mandat, catégories, quorum, calendrier, échéances, preuves | Personne mandatée et/ou organe selon type ; ni un rôle technique ni une permission seule ne vaut décision |
| Adhésions / familles | Types d'adhésion, dossiers, représentation, circuits, conditions, retrait, groupes et accès | Autorité compétente selon profil et disposition |
| Activités | Catalogue licite, disciplines, sections, groupes, plages d'âge, niveau/grade, capacité et horaires | Responsable métier, décisions statutaires pour sections concernées |
| Finance | Cotisations votées, tarification, moyens autorisés, exercice, budgets, approbations, plans et paramètres fiscaux qualifiés | Organe compétent et trésorier ; validation professionnelle lorsque requise |
| Conformité et documents | Calendrier des obligations, formulaires, statuts de preuve, registres habilités (dont bénéficiaires effectifs et protection données) | Responsables mandatés ; accès sensible limité |
| Communication | Charte, pages, blog, audience, modèles notifications, rappels | Responsable habilité ; protection données, audience et consentements |
| Historique | Valeur avant/après, références, décision, auteur, date d'effet, version publiée, résultat des contrôles, export | Lecture limitée à périmètre ; impossible d'effacer l'historique |

### Présentation de chaque paramètre

- Nom et description FR/AR, valeur effective, unité/type, catégorie, état et source (article ou clause, version, date d'effet).
- Indication claire de la raison du verrouillage ou du droit de modification, bornes et conditions.
- Si inconnu : afficher « à qualifier » et la démarche requise ; jamais une valeur zéro/false de convenance.
- Brouillon local et comparaison avant activation ; indiquer conséquences sur convocations déjà faites, dossiers, tarifs, inscriptions, mandats, tâches et périodes comptables.
- Les notifications en avance sur une date légale sont configurables M ; la date légale et les preuves ne le sont pas.
- Pas d'éditeur de SQL, JavaScript, code arbitraire ou HTML dangereux pour les règles. Schéma déclaratif typé, variantes et références strictement validées côté serveur.

## 4. Contrat fonctionnel réutilisable

Chaque paramètre possède un identifiant métier stable, un champ de valeur typé (booléen, enum, entier, ratio, montant exact, date civile, intervalle, liste ou structure validée), un périmètre (organisation, organe, discipline ou groupe autorisé), une unité, catégorie, contraintes, provenance et état de preuve.

Conserver version du profil et de la publication, version statutaire, auteur/mandat et décision, date de saisie, intervalle d'effet non contradictoire, valeur historique et preuves. Stocker les valeurs locales séparément des publications signées : le calcul résout l'applicabilité puis compose les contraintes ; une valeur locale invalide n'écrase jamais une règle obligatoire. L'extension des champs passe par le schéma versionné existant et des tests, pas par une seconde base de vérité.

Pour les prises d'effet différées : recontrôler à l'application, y compris les sources réglementaires, décisions de remplacement, habilitations nécessaires, droits et contraintes du moment. Pas d'attribution de mandat ou de droits automatique par édition d'un champ. Conserver les décisions antérieures pour les actes passés ; pas de recalcul silencieux des PV, écritures, créances et droits historiques.

## 5. Workflow transversal

- État de la configuration : brouillon -> soumise -> contrôlée -> décision/approbation -> prévue -> effective -> remplacée/retirée. Cas rejet, conflit, suspension et correction motivée.
- Simple modification C sans effet sensible : validation directe d'un acteur habilité, journal obligatoire. S/E et modification à effet juridique : preuve et validation selon compétence réelle, séparation des actions à risque ; validation collective non substituable par un clic individuel.
- Le responsable peut proposer et le même responsable peut exercer un autre rôle seulement si la règle/permission l'autorise ; aucune auto-attribution de pouvoir ou auto-qualification légale.
- Contrôler les droits, la version, les bornes, l'applicabilité et l'absence de conflit avant tout commit transactionnel ; revérifier si délai depuis décision, profil ou droits modifiés. Refus propre et motivé.
- Aucune publication signée réelle ne doit être créée par l'administrateur local. Pas de secret éditeur ou clé privée dans l'instance cliente. Un support hébergé ou l'opérateur technique n'est pas automatiquement le représentant de l'association.

## 6. Exemples de classification

| Paramètre | Association droit commun | CSA |
| --- | --- | --- |
| Durée et modalités du mandat | S selon statuts licites | L/E selon statut-type et qualification ; pas de renouvellement automatique |
| Quorum AG | S | L (statut-type art.20), règles complémentaires S compatibles |
| Composition bureau | S/E | E/L ; distinguer président, membres élus, sections et fonctions réparties |
| Montant cotisation | S selon organe compétent | S sur décision AG ; L pour lien adhésion/cotisation applicable |
| Délais versement cotisations | S | S selon RI, effets L et procédures selon profil |
| Délais administratifs | L selon événement | L cumulables (loi 12-06, statut-type, CNRC) |
| Dossier grade / stage | M/C ou E selon discipline | E si règles d'affiliation, sinon M/C après qualification |
| Capacité / horaires d'un groupe | C dans limites sécurité | C/E selon activité |
| Paiement d'un membre | M/C pour échéancier licite | Idem ; L/S pour effets statutaires propres au CSA |
| Encaissement espèces / TVA | L/E/I | L/E/I, pas de bouton de contournement |
| Rappels et charte | M/C | M/C |

## 7. Veille réglementaire (JUR-14)

Responsabilité éditeur : registre de veille avec source JO (FR et arabe), numéro, pages, date publication, entrée en vigueur, dispositions modifiées/abrogées, régimes et dates transitoires, référence aux preuves, impacts sur exigences et tests. Réexaminer chaque texte avant publication, puis à chaque évolution identifiée (veille périodique proposée : mensuelle ; urgence dès connaissance d'un changement). Fréquence de veille = choix métier, pas un délai légal.

1. Repérer -> lire les pages originales -> comparer versions -> revue compétente des conflits/ambiguïtés -> identifier différences -> tester -> faire valider et signer la publication.
2. Instance reçoit publication versionnée vérifiée par ancre éditeur, sans dépendance obligatoire en ligne. Prévisualiser implications, notifier responsables, planifier la date d'effet, recueillir mises à jour statutaires licites.
3. Interdire retour silencieux vers version obsolète et mutations réglementaires sous contexte non applicable. Préserver les données et droits de consultation/export légitimes, le socle et les historiques, même si la licence commerciale expire.
4. Retrait et erreur de publication : procédure de correction/émission signée, pas de réécriture rétroactive. Présenter le point juridique exact et les actes touchés au responsable compétent.
5. Faire distinguer mise à jour de logiciel, mise à jour réglementaire, licence, contrats de support et services ; une obligation réglementaire ne devient pas une option payante de contournement.

## 8. Recette à intégrer, sans duplication des moteurs

| ID | Test attendu |
| --- | --- |
| CFG-01 | Profil réel interdit sans publication qualifiée ; recette fictive isolée. |
| CFG-02 | Admin technique ne peut modifier L ni promulguer une règle ; appel direct API refusé comme UI. |
| CFG-03 | E : bornes vérifiées côté serveur aux limites et hors limites, y compris données concurrentes. |
| CFG-04 | S : deux statuts licites différents, preuve d'adoption et compétence, rejet modification sans décision. |
| CFG-05 | M/C : changement local par responsable habilité sans altération de L/E/S ; autre périmètre refusé. |
| CFG-06 | I : absence de qualification explicitée ; fausse valeur libre et faux statut « vérifié » refusés. |
| CFG-07 | Changement programmé : effet uniquement après date et réexamen nécessaire ; décision remplacée rejetée. |
| CFG-08 | Nouvelle publication : migration/compatibilité, avertissement, conservation du contexte passé et traitement du conflit. |
| CFG-09 | Archivage, export habilité et restauration des règles et preuves, y compris fichiers privés. |
| CFG-10 | FR/AR RTL et mobile : raison d'un verrou lisible, comparaisons et erreurs accessibles ; pas d'accessibilité uniquement déclarée. |
| CFG-11 | Règles sensibles, preuves, accès lecture et consultation journalisés avec minimisation et permissions ; pas d'exposition publique. |
| CFG-12 | Profil non compatible : activité refusée ; un profil compatible permet la configuration des groupes, tarifs, documents et circuits autorisés. |
| CFG-13 | Expiration licence : aucun contournement réglementaire ni perte des droits de consultation/export légitimes. |

## 9. Découpage de réalisation recommandé

- Après intégration du lot 2 audité : tranche configuration réglementaire et statutaire du moteur existant (avant ou au début du lot 3), refuser toute modification publique non mandatée du référentiel ; tests CFG-01 à CFG-08 et CFG-10/12.
- Lot 3 : catalogue activités, paramètres d'inscription, groupes et disciplines ; modèles de recette avec scénarios légaux explicites.
- Lot 4 : règles financières et preuves ; bénéficiaires effectifs et fonds, selon lots de gouvernance et finance coordonnés.
- Lots 5–7 : documents, thème, prêts à l'usage déclaratif, qualification des profils et hébergement, recette et publication.
- Ne pas déclarer les 13 scénarios exécutés ni livrer de profil réel tant que preuves et tests ne sont pas produits. Aucune refonte des lots 0–2 nécessaire par principe ; identifier les écarts précis puis les corriger sous mandat.
