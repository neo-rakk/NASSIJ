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

Contrats et qualification de durée longue, modes de règlement, gestion des versions et mises à jour, politiques hors ligne/expiration et export, transferts d'installation, nombre d'instances, assistance, sécurité, responsabilités, structure technique définitive et déploiement réel. Aucun engagement de domaine, achat ou hébergement exécuté.

## Défauts retenus D-022/D-023

Dépôt commun, deux applications et contrats versionnés, deux bases/secrets indépendants ; licences signées asymétriquement (vérification locale), paquets authentifiés et vérifiés, identifiants opaques ; aucune collecte de données adhérents. Paiement confirmé côté serveur par prestataire autorisé ou rapprochement manuel documenté avant délivrance idempotente. Panne centrale sans interruption des opérations autorisées par licence locale valide. À expiration : alertes, période de grâce contractuelle, puis lecture et export disponibles ; aucune suppression. Pas de durée de grâce chiffrée sans contrat. Test de renouvellement, migration et panne ; preuve de compatibilité mutualisé avant commercialisation. Pas de dépendance payante obligatoire.

## Mise à jour D-024

Le contrat technique de compatibilité et les essais sont définis dans [DEPLOIEMENT-001](DEPLOIEMENT-001.md).

## Consolidation du lot 0

Le contrat v2 transporte les options commerciales. Les licences et informations locales de révocation ou transfert se vérifient hors ligne à partir d’un document signé. La lecture et l’export du socle restent accessibles aux acteurs habilités après expiration ou révocation. Voir [confiance](../architecture/ADR-003-confiance-licences.md) et [cycle de vie](../architecture/ADR-004-cycle-licences.md).


## Autorité d'édition — D-OFFRE-002

**Autorité commerciale (précision du porteur) :** l'édition est déterminée exclusivement par les droits d'usage délivrés par l'éditeur, jamais par le choix du profil juridique lors de l'installation, par l'administrateur local, ni par un paramètre métier. Pro nécessite une licence valide signée par le serveur NASSIJ, délivrée après confirmation fiable du paiement. Sans droit Pro, aucun module Pro ne peut être activé. Le profil juridique est un axe indépendant de configuration ; l'installateur applique les règles du profil et refuse les combinaisons incompatibles, sans octroyer de droits commerciaux. Une licence Pro n'autorise pas à ignorer les obligations du profil.

**Modalité gratuite validée par le porteur le 26 décembre 2026 :** inscription préalable au portail, identification de l'association, contrôle d'éligibilité, acceptation versionnée des conditions d'utilisation, puis génération automatique et idempotente d'une licence Essentiel gratuite signée et accès au téléchargement. Aucun paiement ni validation commerciale manuelle systématique. Les deux éditions exigent un titre d'usage signé délivré par l'éditeur et vérifiable localement hors ligne ; une licence Essentiel n'accorde jamais les droits Pro. Pas d'exploitation normale sans licence valide ; les accès de récupération, lecture et export prévus au contrat de licence restent préservés. Aucun repli automatique vers Essentiel d'une licence Pro expirée, invalide ou révoquée. La licence gratuite est valable 12 mois et renouvelée gratuitement de manière automatisée après vérification de l'éligibilité, mise à jour des informations et acceptation des conditions applicables ; rappel d'échéance, pas de réinstallation, ni perte de données. En outre, aucune donnée métier des adhérents n'est requise par le portail.

Recette minimale : tentative d'installation CSA sans droit Pro refusée ; licence Essentiel non promouvable par l'installateur ou un administrateur ; paiement non confirmé sans licence Pro ; paiement confirmé et émission signée idempotente ; mise à niveau via licence valide, conservation des données ; refus d'un profil juridiquement non qualifié même avec Pro ; expiration/invalidation avec lecture et export préservés, sans repli opérationnel de contournement. Ajouter à la recette : inscription Essentiel éligible et acceptation des conditions produisent automatiquement une licence signée sans paiement ; réessai sans double émission ; profil CSA inéligible à Essentiel ; licence falsifiée ou absente sans accès opérationnel normal ; vérification hors ligne des deux éditions ; aucun transfert des données adhérents au portail.

## Catalogue des droits d'édition (D-OFFRE-003)

Appliquer [EDITIONS-001](EDITIONS-001.md) : C commun, P extension Pro, S spécialité CSA Pro, H hors V1. Le contrat v2 existant limite les options à des services ; l'évolution du droit d'édition signé nécessite spécification versionnée, compatibilité et audit. Ne pas déduire Pro de l'identité juridique ou d'anciennes capabilities. La recette transverse du catalogue s'applique au portail comme aux contrôles locaux. Aucun code modifié ; prix fixés par D-OFFRE-004.


## Offres et renouvellements — D-OFFRE-004

## Catalogue commercial validé — D-OFFRE-004 (26 décembre 2026)

| Offre | Prix de référence (DZD) | Durée / renouvellement |
| --- | --- | --- |
| NASSIJ Essentiel | 0 | 12 mois ; renouvellement gratuit automatisé après contrôle d'éligibilité, actualisation des informations et acceptation des conditions applicables. |
| NASSIJ Pro Annuel | 35 000 | 12 mois, renouvelable après paiement confirmé. |
| NASSIJ Pro Achat définitif | 250 000 | Paiement unique ; droit d'usage de la version acquise sans renouvellement payant, sous réserve de qualification juridique et rédaction contractuelle de la durée. Non commercialisable avant cette qualification. |

Catalogue initial limité à ces trois offres ; les hypothèses 5 ans et 45 ans ne constituent plus des offres du catalogue. Prix commerciaux validés par le porteur ; traitement fiscal et affichage TTC ou régime applicable à préciser avant vente. La politique de versions D-OFFRE-005 est fixée ; les modalités de grâce, maintenance et attribution restent à contractualiser.

**Objet exclusif de toute licence : le logiciel NASSIJ.** Le client reçoit les droits d'usage correspondants, le paquet et la documentation ; les mises à jour suivent D-OFFRE-005 et les obligations impératives applicables. Aucune licence, gratuite, annuelle ou à vie, n'inclut ou ne promet la fourniture, l'administration ou le financement d'un hébergement, domaine, VPS, serveur, service tiers, installation, assistance technique, formation ou maintenance administrée. Le client choisit et prend en charge son infrastructure algérienne et ses services périphériques. Les anciens bouquets regroupant licence et infrastructure ne sont pas des offres du catalogue validé. Toute éventuelle prestation distincte évoquée historiquement nécessiterait un contrat et une décision commerciale séparés ; aucun engagement à les commercialiser ni à les fournir n'est pris ici. Aucune dépendance payante supplémentaire obligatoire.

Recette : émission et renouvellement gratuit idempotents sans encaissement pour Essentiel ; Pro Annuel 35 000 DZD après paiement confirmé ; Pro Achat définitif 250 000 DZD en paiement unique, offre inactive tant que durée juridique et contrat non qualifiés. Catalogue, prix et conditions versionnés côté serveur (pas de prix transmis comme autorité par navigateur) ; fiscalité à configurer après validation. Aucune extension de droit par service périphérique, aucune infrastructure ni assistance vendue automatiquement dans la commande de licence. Préserver signatures hors ligne, lecture/export, historique et renouvellement sans perte.


## Politique de versions — D-OFFRE-005 (26 décembre 2026)

Le paiement unique de 250 000 DZD pour Pro Achat définitif acquiert le droit d'usage de la **version de NASSIJ Pro commercialisée et identifiée lors de l'achat**, sans renouvellement payant, sous réserve de qualification juridique de cette durée et des conditions d'usage. Il ne constitue pas un achat anticipé de toutes les versions futures. Le contrat et la preuve d'achat identifient la version acquise ; la décision de publier une nouvelle version ne retire pas à elle seule le droit d'usage déjà acquis. Aucun droit à l'exploitation d'une version devenue illégale, non qualifiée ou dangereuse n'est créé ; préserver les contrôles, la lecture et l'export prévus.

Les mises à jour et nouvelles versions que l'éditeur choisit d'offrir constituent un avantage commun, accordé sans surcoût et selon une politique de publication et d'éligibilité identique pour Essentiel et Pro (annuel et à vie), dans le périmètre de chaque édition. Pas de calendrier ni d'accès illimité garanti à toute future version majeure, ni de maintenance/support perpétuel. L'éditeur précise chaque version offerte et ses conditions de compatibilité/droits ; la licence annuelle doit rester valide pour l'exploitation normale. Les fonctions Pro restent réservées à Pro, les obligations de sécurité/réglementaires applicables et les garanties impératives restent respectées, et aucun supplément commercial ne doit conditionner la conformité du profil éligible dans une version maintenue. Les obligations légales de l'éditeur ne sont pas assimilées à des cadeaux facultatifs.

La distribution doit tracer version acquise, versions offertes, droits et compatibilité, sans modifier rétroactivement le titre d'usage ni rendre un achat à vie annuel. Préserver les paquets acquis et leurs preuves selon politique de conservation et intégrité ; informer du statut maintenu ou non maintenu. Les modalités techniques et contractuelles des futures attributions, durées de maintenance, garanties et fins de support doivent être spécifiées, sans présumer une garantie perpétuelle.

Recette additionnelle : achat Pro Achat définitif rattaché à la version commercialisée ; version ultérieure publiée sans suppression du droit initial ; publication d'une mise à jour offerte selon mêmes critères communs pour Essentiel, Pro Annuel et Pro Achat définitif ; aucun octroi de droits Pro à Essentiel ; téléchargement acquis et nouveaux droits vérifiés, traçabilité, compatibilité hors ligne et migrations sans perte. Pas d'abonnement imposé par la mise à jour, ni contournement d'une expiration annuelle.


## Acquisition définitive et activation — D-OFFRE-006 / D-ACTIVATION-001

La désignation commerciale « Pro à Vie » est remplacée par **NASSIJ Pro — Achat définitif** : 250 000 DZD en paiement unique pour un exemplaire de la version commercialisée à l'achat et un droit d'usage sans renouvellement commercial, selon conditions de distribution, sans cession de propriété intellectuelle ni droit de redistribution. Les articles 27, 52–53 et 64 de l'[ordonnance 03-05 (JO n°44, 2003)](https://www.joradp.dz/FTP/jo-francais/2003/F2003044.pdf) distinguent notamment exploitation de l'œuvre, usage de l'exemplaire acquis et cession des droits patrimoniaux. Cette orientation n'est pas une attestation juridique ; la qualification contractuelle, fiscale et les règles impératives restent à vérifier avant vente. La politique commune des versions offertes D-OFFRE-005 reste applicable.

Toutes les offres disposent d'un titre signé, lié à une entité, à un domaine canonique et à une seule instance active de production. Le titre d'achat définitif est un certificat numérique d'acquisition sans expiration commerciale ; son bail opérationnel est borné, périodiquement renouvelé gratuitement, selon [ACTIVATION-001](ACTIVATION-001.md). La première liaison est autorisée par le serveur éditeur. Libération de domaine/instance depuis espace client ou instance locale authentifiée, procédures de récupération, nouvelle activation contrôlée sans nouvel achat, lecture/export conservés sur l'ancienne instance. Pas de nouvel engagement payant, ni de deuxième bail opérationnel chevauchant. Le contrôle hors ligne reste possible jusqu'à la borne signée, pas de révocation instantanée garantie. Aucun service périphérique inclus.

L'évolution versionnée du contrat signé et les essais A01–A12 d'ACTIVATION-001 sont obligatoires avant ouverture commerciale. Ne pas faire passer les titres de test pour des certificats acquis réels.

## Réalisation au 26 décembre 2026

API en recette seulement : inscription et session client, catalogue, commande gratuite automatique, commande Pro avec rapprochement manuel par l'éditeur, clé de licence, renouvellement gratuit, historique, libération, activation et baux ; commandes éditeur `payment.confirm`, `title.release`, `title.force-release`, `title.revoke`, `title.suspend`, `title.resume`, `title.reinstate`, `title.allow-reissue`, `order.review-approve`, `order.review-refuse`, `customer.review-flag`, `customer.review-unflag` (états : [COM-LICENCE-001](COM-LICENCE-001.md#états-dune-licence-et-changements), D-110 à D-115). Domaine envisagé du service : nassij.org (D-070), jamais codé en dur. Le serveur ne reçoit aucune donnée d'adhérent, de famille, de document ou de comptabilité. Pages client FR/AR (inscription, connexion, commandes, clé, renouvellement, libération) servies quand `LICENCE_ORIGIN` est défini. Téléchargement des paquets publiés (manifeste signé) et assistance en texte (D-071), commandes éditeur `distribution.publish`, `distribution.withdraw`, `support.list`, `support.answer`, `support.close`. Espace web éditeur avec double authentification (D-072), commandes `operator.create` et `operator.disable`. **Non réalisés** : la double authentification des comptes clients, les notifications, les paiements en ligne. Voir [ADR-006](../architecture/ADR-006-activation-baux.md).
