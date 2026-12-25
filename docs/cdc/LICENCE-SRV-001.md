# LICENCE-SRV-001 — Serveur commercial et de licences NASSIJ

Statut : besoin et dépôt commun validés (D-021), architecture et contrats à consolider. Date : 25 décembre 2026. Aucun code, achat de domaine ni déploiement à ce stade.

## Exigence

Le dépôt neo-rakk/NASSIJ contiendra le logiciel NASSIJ installable chez le client et le serveur de licences. Le serveur sera déployé sur le futur hébergement mutualisé cPanel Node.js conforme à D-023 (.com.dz et hébergement en Algérie si loi 18-05 applicable). Les organisations clientes pourront créer un compte, choisir et payer leur abonnement/licence, puis télécharger la version/distribution correspondant à la formule choisie. Le dépôt commun vise la compatibilité durable lors de la réalisation et des mises à jour.

Le serveur commercial n'est pas NASSIJ Connect. Le périmètre métier NASSIJ reste associations et CSA (D-013) ; autres interlocuteurs éventuels du portail (représentants, prestataires, prospects) ne deviennent pas des profils métier supplémentaires.

## Composantes et responsabilités proposées

- Portail public commercial conforme à D-023 : présentation, catalogue d'offres, documentation, inscription du client, choix et commande.
- Compte client : identité de la structure titulaire, contacts habilités, contrats, commandes, reçus/factures, licences, renouvellements, téléchargements, demandes d'assistance.
- Back-office NASSIJ : gestion commerciale, tarifs et offres versionnés, paiements et rapprochement, délivrance/renouvellement/transfert/révocation selon contrat, versions et publications, assistance, audit.
- Registre des licences : identifiant, titulaire, période et droits autorisés, formule, compatibilité de paquet, statut, installations autorisées, historique. Distinguer durée du droit d'usage, maintenance/mises à jour, assistance et hébergement. Une infrastructure payée pour une période ne découle pas automatiquement de la durée de licence.
- Distribution : téléchargement authentifié et autorisé, version publiée et compatible, intégrité du paquet, métadonnées de sortie, documentation et migration. Privilégier un socle commun avec capacités/distributions compatibles ; pas de fork par formule ni de téléchargement arbitraire de code privé.
- Paiement : choix du moyen à valider, commande en attente tant qu'un encaissement n'est pas confirmé de manière fiable, rapprochement et traitement des doublons/échecs, licence délivrée une seule fois. Ne pas délivrer sur simple retour navigateur de paiement. Facturation, prestataires, contraintes légales et durée longue à étudier (COM-LICENCE-001).

## Architecture de coopération proposée

Un dépôt commun, deux applications autonomes et un contrat partagé versionné (format de licence, droits, états, API, compatibilité des versions, tests communs). Organisation indicative, sans création de code : apps/nassij, apps/licence-server, espace de contrats partagés, documentation et tests. Noms et pile à arbitrer ultérieurement.

- Serveur central : émission et gestion des droits, paiement et distribution.
- Instance locale : profil réglementaire, gestion associative, application des droits d'usage et vérification des licences, données métiers locales.
- Émission de licences vérifiables localement (p. ex. signature asymétrique, clé privée centrale jamais incluse dans le paquet), politiques de renouvellement/activation, transfert et grâce à préciser. Définir compatibilité interversions et comportement hors ligne/panne ; aucun blocage collectif ou suppression des données clients causés par indisponibilité momentanée du portail.
- Pas de dépendance centralisée obligatoire pour opérations courantes ; seules données commerciales et techniques minimales nécessaires au service licence. Aucune remontée de dossiers d'adhérents ou familles. Séparer bases, comptes administratifs, secrets, configuration et déploiements.
- Licence commerciale ne choisit pas le statut juridique : l'assistant local applique les règles du profil de la structure, indépendamment des options commerciales.
- Pipelines et tests de contrat : achat/confirmation/émission, téléchargement autorisé, paquet compatible, installation, activation, renouvellement, migration, panne portail, version ancienne/actuelle autorisée et cas incompatibles. Vérifier signature/intégrité, échec et relance sans double délivrance, client non autorisé, préservation de l'accès à ses archives selon politique finalisée. Publication contrôlée des versions avec matrice de compatibilité.
- Cible cPanel mutualisé réelle à qualifier avant choix de stack : Node.js supporté, base et stockage, tâches planifiées, réception des paiements, TLS, gestion des secrets, quotas et téléchargement de paquets. Ne pas exiger une infrastructure inaccessible sur mutualisé sans décision du porteur.

## À décider

Formules exactes, tarifs, contrats et durée longue, modes de règlement, modalités de mise en service incluse, gestion des versions et mises à jour, politiques hors ligne/expiration et export, transferts d'installation, nombre d'instances, assistance, sécurité, responsabilités, structure technique définitive et déploiement réel. Aucun engagement de domaine, achat ou hébergement exécuté.

## Défauts retenus D-022/D-023

Dépôt commun, deux applications et contrats versionnés, deux bases/secrets indépendants ; licences signées asymétriquement (vérification locale), paquets authentifiés et vérifiés, identifiants opaques ; aucune collecte de données adhérents. Paiement confirmé côté serveur par prestataire autorisé ou rapprochement manuel documenté avant délivrance idempotente. Panne centrale sans interruption des opérations autorisées par licence locale valide. À expiration : alertes, période de grâce contractuelle, puis lecture et export disponibles ; aucune suppression. Pas de durée de grâce chiffrée sans contrat. Test de renouvellement, migration et panne ; preuve de compatibilité mutualisé avant commercialisation. Pas de dépendance payante obligatoire.

## Mise à jour D-024

Le contrat technique de compatibilité et les essais sont définis dans [DEPLOIEMENT-001](DEPLOIEMENT-001.md).

## Consolidation du lot 0

Le contrat v2 transporte les options commerciales. Les licences et informations locales de révocation ou transfert se vérifient hors ligne à partir d’un document signé. La lecture et l’export du socle restent accessibles aux acteurs habilités après expiration ou révocation. Voir [confiance](../architecture/ADR-003-confiance-licences.md) et [cycle de vie](../architecture/ADR-004-cycle-licences.md).
