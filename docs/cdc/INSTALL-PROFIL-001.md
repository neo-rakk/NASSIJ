# INSTALL-PROFIL-001 — Profil réglementaire et assistant d'installation

Statut : besoin validé (D-011), étude et spécification détaillées à mener. Références juridiques préliminaires : ../04-CADRE-JURIDIQUE.md.

## Objectif

Le type de structure choisi dès l'installation détermine les documents, inscriptions, prestations, sections et contrôles appropriés. Retenir les enseignements EGCSO ERP et MIHWAR : socle générique dès le départ, aucune règle d'un établissement particulier codée en dur, jeux de tests multi-profils, pas de fichiers ou modules inutilisés par duplication.

## Classification à modéliser (préliminaire)

- Portée territoriale distincte : communale, wilaya, inter-wilayas, nationale.
- Objet statutaire : culturel, scientifique, éducatif, sportif, professionnel, social, religieux, environnemental, caritatif, humanitaire, etc. La liste de l'art. 2 loi 12-06 est non exhaustive ; plusieurs activités compatibles peuvent coexister.
- Catégories spécifiques art. 48 : fondation, amicale, association estudiantine, association sportive. Étudier les régimes particuliers (dont religieux, art. 47) pour les associations entrant dans le périmètre. Les ligues et fédérations sont explicitement exclues (D-013) ; ne pas les proposer comme profils d'installation, même si elles relèvent du droit associatif. Pour les autres regroupements, confirmer leur nature et leur éligibilité sans inclure de gestion fédérative.
- CSA unisport (une discipline) et CSA omnisports (au moins deux sections sportives), décret 15-74 art. 4 ; régime particulier loi 13-05. Clubs professionnels, ligues et fédérations hors périmètre. La gestion des affiliations éventuelles des clubs ne transforme pas NASSIJ en gestionnaire de ligue ou fédération.
- Ne pas déduire d'un simple intitulé de domaine une forme juridique ou une autorisation de prestation.

## Proposition fonctionnelle

Assistant : licence → nature et qualification juridique → portée selon compatibilité → identité administrative et références → organes/sections/disciplines → finances et activités → identité visuelle → compte administrateur → contrôle de cohérence.

Moteur de profils réglementaires versionnés associé à des textes/articles, dates d'effet, règles d'applicabilité, caractère obligatoire/optionnel/interdit, modèles de documents et justification. Matrice : profil + objet + territoire + statuts → champs/justificatifs, organes, rôles, documents, inscriptions, sections, catégories de ressources, prestations et contrôles. Autoriser les paramètres propres à l'association dans les limites applicables. Distinguer obligations juridiques et préférences internes. L'éligibilité exacte des profils est à valider.

Prévoir transitions autorisées (p. ex. unisport vers omnisports après démarches requises), historisation, contrôle, migration de données sans perte, version de règles applicable à chaque période. Éviter de recréer une base lors d'un changement de profil.

## Recette proposée

Installer des profils différents depuis le même paquet ; comparer les formulaires, documents, rôles, menus, contraintes de sections et recettes ; vérifier qu'un profil n'affecte pas un autre ; tester règles modifiées et historiques sans perte. Les cas réglementaires et données sensibles doivent être contrôlés par tests après validation des textes.

## À décider

Périmètre juridique précis V1 au sein des seuls clubs amateurs et associations éligibles, pièces et organes par profil, obligations financières, exceptions, procédures de modification, migration et mise à jour des règles. Aucune technologie ou implémentation choisie.

## Lien avec les inscriptions en ligne (D-014)

Le profil initial, puis l'objet statutaire, les sections et disciplines configurées, déterminent le catalogue de types d'adhésions et d'activités que la structure peut proposer, ainsi que les documents et contrôles applicables. Les paramètres d'une activité ne peuvent contourner une règle obligatoire. Voir [INSCRIPTION-001](INSCRIPTION-001.md). Les types illustratifs, notamment passage de grade, ne sont pas proposés uniformément à tous les CSA ou à toutes les associations.

## Groupes d'adhérents (D-015)

L'assistant initial inclut la création et personnalisation des groupes pertinents pour les disciplines et activités configurées. Proposer des modèles modifiables (p. ex. catégories d'âge ou grades), jamais un catalogue rigide. Les responsables habilités peuvent ajouter, modifier ou retirer des groupes en exploitation. Voir [GROUPES-001](GROUPES-001.md).

## Gouvernance initiale

Voir [ADMIN-GOUV-001](ADMIN-GOUV-001.md). L'assistant recueille et configure les organes, mandats, fonctions et pièces, selon statuts approuvés pour les associations et statut-type pour les CSA. Distinguer titulaire initial d'un mandat et administrateur technique de l'installation ; ne jamais déduire l'exercice légal d'une fonction de l'activation du logiciel.

## Application de D-022

Les arbitrages fonctionnels de [REGLES-001](REGLES-001.md) complètent cette fiche et priment sur les propositions historiques incompatibles. Distinguer obligation juridique applicable, statut, standard et configuration. Les textes consolidés, cas limites, matrices granulaires et critères de recette restent à établir ; aucune décision de conception ne vaut certification.

## Mise à jour D-024

Voir JURIDIQUE-001 pour la matrice de constitution et de qualification.

## Consolidation du lot 0

L’assistant contrôle séparément la validité de la licence, la version réglementaire et la cohérence de la configuration légitime. Le journal, les exercices applicables et l’export autorisé relèvent du socle et des profils. Voir [classification](../architecture/ADR-002-classification.md).
