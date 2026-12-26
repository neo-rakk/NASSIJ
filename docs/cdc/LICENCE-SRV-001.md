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


## Autorité d'édition — D-OFFRE-002

**Autorité commerciale (précision du porteur) :** l'édition est déterminée exclusivement par les droits d'usage délivrés par l'éditeur, jamais par le choix du profil juridique lors de l'installation, par l'administrateur local, ni par un paramètre métier. Pro nécessite une licence valide signée par le serveur NASSIJ, délivrée après confirmation fiable du paiement. Sans droit Pro, aucun module Pro ne peut être activé. Le profil juridique est un axe indépendant de configuration ; l'installateur applique les règles du profil et refuse les combinaisons incompatibles, sans octroyer de droits commerciaux. Une licence Pro n'autorise pas à ignorer les obligations du profil.

**Modalité gratuite validée par le porteur le 26 décembre 2026 :** inscription préalable au portail, identification de l'association, contrôle d'éligibilité, acceptation versionnée des conditions d'utilisation, puis génération automatique et idempotente d'une licence Essentiel gratuite signée et accès au téléchargement. Aucun paiement ni validation commerciale manuelle systématique. Les deux éditions exigent un titre d'usage signé délivré par l'éditeur et vérifiable localement hors ligne ; une licence Essentiel n'accorde jamais les droits Pro. Pas d'exploitation normale sans licence valide ; les accès de récupération, lecture et export prévus au contrat de licence restent préservés. Aucun repli automatique vers Essentiel d'une licence Pro expirée, invalide ou révoquée. La durée et les modalités de renouvellement de la licence gratuite restent à définir ; aucune donnée métier des adhérents n'est requise par le portail.

Recette minimale : tentative d'installation CSA sans droit Pro refusée ; licence Essentiel non promouvable par l'installateur ou un administrateur ; paiement non confirmé sans licence Pro ; paiement confirmé et émission signée idempotente ; mise à niveau via licence valide, conservation des données ; refus d'un profil juridiquement non qualifié même avec Pro ; expiration/invalidation avec lecture et export préservés, sans repli opérationnel de contournement. Ajouter à la recette : inscription Essentiel éligible et acceptation des conditions produisent automatiquement une licence signée sans paiement ; réessai sans double émission ; profil CSA inéligible à Essentiel ; licence falsifiée ou absente sans accès opérationnel normal ; vérification hors ligne des deux éditions ; aucun transfert des données adhérents au portail.

## Catalogue des droits d'édition (D-OFFRE-003)

Appliquer [EDITIONS-001](EDITIONS-001.md) : C commun, P extension Pro, S spécialité CSA Pro, H hors V1. Le contrat v2 existant limite les options à des services ; l'évolution du droit d'édition signé nécessite spécification versionnée, compatibilité et audit. Ne pas déduire Pro de l'identité juridique ou d'anciennes capabilities. La recette transverse du catalogue s'applique au portail comme aux contrôles locaux. Aucun code ni prix fixé par cette mise à jour.
