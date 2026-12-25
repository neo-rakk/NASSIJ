# ADR-002 — Classification des fonctionnalités

Le mandat n°002 sépare quatre catégories dans [le contrat partagé](../../packages/contracts/src/features.ts).

| Catégorie | Autorité | Application au lot 0 |
| --- | --- | --- |
| Socle | Produit et habilitations locales | Identité, sécurité, intégrité, journal, historique, accès, archives, export et contrôle des règles applicables |
| Réglementaire | Profil publié, qualification et statuts licites | Exercices comptables et exigences du profil, avec préparation des futurs registres et contrôles |
| Métier | Profil, objet statutaire et configuration autorisée | Saisons distinctes des exercices, disciplines selon le profil |
| Commerciale | Contrat et licence de l’installation | Hébergement, assistance, maintenance, supervision, formation |

Le contrat v2 transporte exclusivement les options commerciales. Le contrat v1 reste lisible et son champ historique `capabilities` n'a plus d'effet sur NASSIJ. Les anciennes valeurs sont conservées pour la compatibilité et restent sans autorité. Le stockage, le journal, la lecture des périodes existantes et l'export utilisent les habilitations du socle. L'assistant décide séparément si un profil autorise ou exige une saison, un exercice ou une discipline. En cas d'incertitude juridique, le profil réel reste en attente. Les futurs modules métier devront appliquer la même séparation avant toute mutation.

Le compte technique dispose de la lecture et de l'export du périmètre étroit du lot 0. Il ne reçoit aucun mandat ni accès implicite aux futurs dossiers d'adhérents, finances ou personnes. L'export version 1 comprend identité et configuration, références statutaires, contexte réglementaire, périodes, historique de licences et actions d'audit, sans mots de passe, sessions, jetons ou pièces privées.
