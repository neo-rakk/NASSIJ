# Principes directeurs

## Règle 0 — priorité juridique (D-022)

**Législation algérienne applicable en vigueur > statuts et règlements licites de l'organisation > normes et standards métier > configuration locale.** Aucune option, formule commerciale ou permission ne peut neutraliser une obligation impérative. Lorsque le droit laisse un choix aux statuts, respecter celui de la structure. Lorsque ni le droit ni les statuts ne tranchent, appliquer les standards reconnus et les défauts fonctionnels documentés dans [REGLES-001](cdc/REGLES-001.md).

Chaque règle réglementaire a une référence, un champ, une version/date d'effet, des contrôles et des preuves ; une incertitude juridique ne devient pas une règle inventée. La conformité est une exigence de conception et de recette, non une certification acquise. Les propositions de fond sont désormais tranchées par cette hiérarchie sans arbitrage systématique du porteur.

## Contraintes validées

1. Une installation par entité associative ou club ; plusieurs sections et disciplines dans cette installation.
2. Autonomie d'exploitation : pas de service central obligatoire.
3. Cibles d'hébergement : VPS, serveur exposé sur Internet, cPanel mutualisé avec Node.js.
4. Cadre juridique algérien dès la conception ; pas d'affirmation de conformité avant l'étude et la validation.
5. Prévoir une connexion numérique inter-instances facultative future, sans la développer au lancement.
6. Documentation avant code ; les décisions validées sont consignées dans le dépôt.

7. Sélection du profil juridique dès l'installation, avec paramétrage adapté à la structure et fondé sur les textes vérifiés ; pas de refonte ultérieure pour rendre le produit générique.
8. Distribution commerciale sous licence téléchargeable, services d'assistance et d'hébergement différenciés ; modalités contractuelles à valider.

9. Gestion exclusive des associations et clubs sportifs amateurs ; ligues et fédérations hors périmètre, destinées à un produit distinct futur (D-013).

10. L'accompagnement des responsables dans leurs fonctions statutaires est un pilier fondamental, au même niveau que l'exploitation quotidienne. Donner à chaque responsable une lecture accessible de ses missions, procédures et échéances applicables ; le logiciel assiste, ne remplace pas les organes légitimes ni les avis compétents (D-016).

11. Un moteur transversal de demandes et validations (D-019) commun aux modules concernés ; circuits configurables, permissions et historique, pas de duplication de workflows spécifiques. Aucune configuration ne doit neutraliser une validation obligatoire (notamment D-018).

12. Cartographie des moteurs communs SOCLE-001 validée comme architecture fonctionnelle cible (D-020) ; conception dès le départ, réalisation progressive et proportionnée.
13. Serveur de licences et logiciel NASSIJ réunis dans le même dépôt pour cohérence de développement, avec déploiements indépendants et compatibilité testée ; cible cPanel mutualisé ; portail transactionnel conforme au cadre algérien (D-021/D-023). Aucun accès implicite aux données métiers locales et aucune confusion avec NASSIJ Connect.

## Standards de conception retenus (D-022)

- Généricité : pas de règle d'un club particulier codée en dur. Préférer des modules activables et des paramètres adaptés aux différents profils.
- Rôles, permissions et périmètres d'accès explicites ; séparation des tâches lorsque nécessaire.
- Protection des données, notamment des mineurs ; confidentialité des dossiers, contrôle des accès et traçabilité proportionnée.
- Exploitation accessible à une petite association : mise en place documentée, sauvegardes et restauration, mises à jour maîtrisées, compatibilité avec des ressources modestes.
- Pas de service externe payant obligatoire ; les intégrations optionnelles devront rester remplaçables.
- Multilingue français/arabe et mise en page adaptée ; autres langues à étudier.
- Interface simple, accessible sur mobile ; cohérence des données et historique des opérations.
- Interopérabilité future, sans complexité prématurée et sans synchronisation d'informations sensibles par défaut.

## Règle de gouvernance documentaire

Une décision validée est inscrite dans le registre avec date et statut. Une proposition, une hypothèse ou un exemple ne constitue pas une décision. Toute modification de la fondation est explicite et tracée. La faisabilité technique (notamment mutualisé Node.js) devra être démontrée avant engagements de réalisation.
