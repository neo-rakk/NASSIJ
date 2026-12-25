# Vision et objectifs

Statut : objectifs de départ validés ; déclinaison fonctionnelle proposée, à préciser lors du cahier des charges.

## Deux objectifs indissociables

- Exploitation quotidienne : adhésions, activités, groupes, familles, communication, paiements et finances.
- Gouvernance accompagnée : rendre les fonctions statutaires accessibles aux responsables bénévoles, aider à préparer, exécuter et tracer leurs missions, faciliter la transmission lors du renouvellement des organes. C'est la différenciation fondamentale de NASSIJ, validée par le porteur du projet sur la base de son expérience associative.

## Utilisateurs et bénéfices

| Public | Objectif |
| --- | --- |
| Bureau et administration | Centraliser dossiers, gouvernance, inscriptions et documents |
| Trésorerie | Suivre cotisations, échéances, paiements, impayés et recouvrement |
| Responsables de sections et encadrement | Organiser disciplines, groupes, activités et présences |
| Adhérents | Accéder aux informations, inscriptions et justificatifs |
| Parents et représentants légaux | Suivre les enfants, les activités, les communications et les paiements |

## Limite du périmètre

Associations et clubs sportifs amateurs uniquement ; gestion des ligues et fédérations exclue, réservée à une plateforme distincte future. Une éventuelle affiliation est un élément du dossier du club, non un module de gestion de l'organisme fédérateur.

## Périmètre fonctionnel pressenti

- Administration : dossiers de structure, statuts, agréments, mandats, assemblées, procès-verbaux.
- Adhérents : dossier individuel, cycle d'adhésion, renouvellements, carte et historique.
- Familles : plusieurs enfants dans un compte parent, autorisations et gestion des représentants légaux.
- Cotisations : tarifs, échéances, encaissements, relances, justificatifs et situation des débiteurs.
- Finances : recettes, dépenses, caisse, banque, subventions, dons, budgets et bilans selon le régime applicable.
- Sections : responsables, disciplines, catégories, équipes ou groupes, équipements, calendriers et suivi financier.
- Inscriptions en ligne : nouvelles adhésions avec dossier et inscriptions aux stages, formations, passages de grade et autres activités proposées selon le profil de l'association ([INSCRIPTION-001](cdc/INSCRIPTION-001.md), besoin validé).
- Activités : entraînements, cours, sorties, stages, présence et inscription ; licences et compétitions pour les profils sportifs si pertinentes.
- Site web public : vitrine intégrée à chaque installation, totalement personnalisable, connexion des membres et actualités accessibles aux visiteurs et adhérents (exigence validée : [WEB-PUBLIC-001](cdc/WEB-PUBLIC-001.md)).
- Communication : notifications, annonces, messagerie, convocations et échanges avec les familles.
- Documents : archives, échéances, correspondances et certificats.

À l'exception des besoins explicitement actés au registre des décisions, ces modules constituent des pistes, pas un périmètre V1 contractuel. Les prestations, règles, acteurs et priorités devront être définis avant réalisation.

## Adaptation à l'Algérie

Le cadre juridique applicable est une exigence de départ. Le français et l'arabe, le dinar algérien, la territorialité (wilaya, daïra, commune), les moyens de paiement locaux et une expérience mobile simple sont des axes de conception. Les intégrations CIB/Edahabia et autres moyens restent à vérifier ; aucun prestataire n'est retenu.

## Évolution future : nom de travail « NASSIJ Connect »

Réseau facultatif d'installations autonomes, envisageable si l'adoption le justifie :
- identité commune et compte parent inter-associations ;
- annuaire et découverte d'activités ;
- visibilité autorisée des inscriptions et cotisations ;
- coopération et événements interassociatifs.

Aucune centralisation obligatoire des dossiers. Les conditions d'adhésion, le consentement, les échanges autorisés et l'architecture de connexion inter-instances seront cadrés ultérieurement. Le nom Connect est provisoire.

## Parcours individuel et familial (D-017)

Compte individuel pour soi ; compte famille pour plusieurs membres, paiements centralisés, informations et parcours autorisés réunis. Aucun impayé individuel ne doit affecter les autres membres. Rejoindre ou quitter une famille en conservant les dossiers et historiques, avec gestion des autorisations (voir [FAMILLE-001](cdc/FAMILLE-001.md)).

## Portail commercial et licences

Le futur nassij.com sur cPanel mutualisé accueille inscription des clients, choix de la formule, paiement, délivrance/renouvellement et téléchargement des versions correspondant à l'offre. Le serveur et le logiciel autonome sont développés dans le même dépôt pour garantir leur compatibilité par contrat partagé et tests (D-021, [LICENCE-SRV-001](cdc/LICENCE-SRV-001.md)). Les systèmes et les données restent séparés. La connexion inter-associations NASSIJ Connect n'est pas ce portail.
