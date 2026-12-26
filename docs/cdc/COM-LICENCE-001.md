# COM-LICENCE-001 — Commercialisation, licences et assistance

Statut : orientation validée (D-012), catalogue ci-dessous retenu comme base de conception (D-022) ; prix, SLA et conditions juridiques non validés.

## Besoin

Le client obtient un droit d'utilisation gratuit ou payant selon l'édition et le profil éligible, reçoit un lien de téléchargement et sa licence. Durées souhaitées : 1 an renouvelable, 5 ans renouvelable, 45 ans ou durée longue juridiquement autorisée. Formules avec ou sans hébergement, mise en service et assistance. Préserver l'autonomie par installation.

## Recommandation de structure commerciale

Dissocier six composantes : droit d'usage, mise en service, infrastructure, mises à jour, maintenance et assistance. Ne pas confondre une licence longue avec des décennies d'hébergement ou de support inclus.

| Offre de travail | Composition |
| --- | --- |
| NASSIJ Autonome | Paquet et licence, documentation ; hébergement acheté et administré par le client. |
| NASSIJ Installation | Licence + déploiement/configuration initiale sur infrastructure du client ; suivi ultérieur en option. |
| NASSIJ Mutualisé | Licence + hébergement mutualisé compatible Node.js + mise en service, renouvellement de l'hébergement distinct. |
| NASSIJ VPS | Licence + VPS + mise en service, renouvellement infrastructure distinct. |
| NASSIJ Sérénité | Offre installée avec hébergement et maintenance/assistance gérés selon contrat. |
| NASSIJ Assistance | Contrat d'assistance seul pour une installation déjà licenciée. |
| Services ponctuels | Migration, formation, installation, restauration, audit, personnalisation autorisée, sur devis. |

Trois niveaux proposés : documentation et traitement des anomalies (essentiel), assistance à distance et aide fonctionnelle (standard), priorité contractuelle et maintenance/supervision convenues (premium). Définir canaux, horaires, quota, délai de prise en charge et exclusions. Pas de promesse 24/7 par défaut.

## Éditions et éligibilité — D-OFFRE-001 (26 décembre 2026)

Deux éditions d'un même produit, sans fork ni migration destructive :

| Édition (nom de travail) | Éligibilité | Droit d'usage |
| --- | --- | --- |
| NASSIJ Essentiel | Associations de droit commun, hors CSA, dont le profil est pris en charge et qualifié | Gratuit ; fonctionnalités essentielles, exploitation sobre sur hébergement compatible. |
| NASSIJ Pro | CSA unisport et omnisport exclusivement dans cette édition ; également associations éligibles souhaitant une offre complète | Payant ; fonctionnalités avancées et spécialisées selon profil. |

Le caractère non lucratif d'un CSA ou son éventuelle éligibilité à un hébergement gratuit ne lui ouvre pas l'édition gratuite du logiciel. La gratuité d'Essentiel ne présume pas d'une assistance ou d'un hébergement gratuits. Les formules de services ci-dessus sont distinctes des éditions ; les durées payantes envisagées s'appliquent à Pro. La répartition des fonctions est fixée dans [EDITIONS-001](EDITIONS-001.md) (D-OFFRE-003) ; la durée/renouvellement de la licence gratuite, les tarifs et conditions contractuelles restent à spécifier.

Le choix du profil juridique reste fidèle à la situation réelle de l'entité ; aucune reclassification de convenance pour obtenir la gratuité. L'installateur et le contrôle local doivent vérifier la compatibilité entre profil et droits réellement obtenus auprès de l'éditeur, sans jamais accorder ces droits. Essentiel conserve le socle de sécurité, les données, exports et toutes les fonctions impératives du profil pris en charge ; Pro apporte les modules spécialisés CSA et des fonctions supplémentaires, sans autoriser de dérogation réglementaire. Un profil non qualifié reste interdit en production, quelle que soit l'édition. Passage Essentiel vers Pro sur la même instance et avec conservation des dossiers et historiques ; pas de perte d'accès aux données en cas d'expiration. Pas de retour à Essentiel pour un CSA. La territorialité algérienne s'applique aux deux éditions.

**Autorité commerciale (précision du porteur) :** l'édition est déterminée exclusivement par les droits d'usage délivrés par l'éditeur, jamais par le choix du profil juridique lors de l'installation, par l'administrateur local, ni par un paramètre métier. Pro nécessite une licence valide signée par le serveur NASSIJ, délivrée après confirmation fiable du paiement. Sans droit Pro, aucun module Pro ne peut être activé. Le profil juridique est un axe indépendant de configuration ; l'installateur applique les règles du profil et refuse les combinaisons incompatibles, sans octroyer de droits commerciaux. Une licence Pro n'autorise pas à ignorer les obligations du profil.

**Modalité gratuite validée par le porteur le 26 décembre 2026 :** inscription préalable au portail, identification de l'association, contrôle d'éligibilité, acceptation versionnée des conditions d'utilisation, puis génération automatique et idempotente d'une licence Essentiel gratuite signée et accès au téléchargement. Aucun paiement ni validation commerciale manuelle systématique. Les deux éditions exigent un titre d'usage signé délivré par l'éditeur et vérifiable localement hors ligne ; une licence Essentiel n'accorde jamais les droits Pro. Pas d'exploitation normale sans licence valide ; les accès de récupération, lecture et export prévus au contrat de licence restent préservés. Aucun repli automatique vers Essentiel d'une licence Pro expirée, invalide ou révoquée. La durée et les modalités de renouvellement de la licence gratuite restent à définir ; aucune donnée métier des adhérents n'est requise par le portail.

## Licence et cycle de vie

Proposer 1 an et 5 ans renouvelables ; offre 45 ans (ou durée juridiquement appropriée) à valider après étude du droit applicable. L'ordonnance 03-05 ne permet pas de déduire un maximum de 45 ou 50 ans de licence de la seule durée de protection des droits patrimoniaux (art. 54 et suivants) ; art. 64 vise le contrat de cession de droits. Contrat d'autorisation d'usage à distinguer de la cession de propriété intellectuelle ; faire examiner conditions commerciales/fiscales et durée par juriste compétent.

Propositions : licence liée à l'entité juridique et à une instance de production, transfert lors de migration autorisée, instance de test et sauvegardes à définir. Administration des droits sans serveur central obligatoire ; fonctionnement raisonnable hors ligne en cas de panne du service de vente. Téléchargement authentifié et paquet vérifié. Avant expiration : notifications et renouvellement sans perte. En fin de licence, principe retenu : accès aux données et export préservés, période de grâce / mode lecture seule ; ne pas désactiver brutalement l'accès aux dossiers et justificatifs. Définir modalités des mises à jour de sécurité et versions maintenues.

Hébergement cPanel/VPS à facturer selon durée effective et coûts réels, pas 45 ans par défaut. Préciser titularité du domaine, responsabilité sauvegardes, accès admin, conditions de résiliation et réversibilité des données. Aucune collecte des dossiers adhérents dans le système de licences par défaut.

## À arbitrer

Noms commerciaux, durées et prix, nombre d'instances, transfert, accès aux versions futures, support inclus, garanties, maintenance de sécurité, activation et renouvellement, facturation, preuve d'achat, propriété intellectuelle, conditions générales de vente/usage, confidentialité, responsabilités, fin d'offre et export. Tester faisabilité réelle cPanel Node.js et VPS avant de vendre une formule hébergée.

## Serveur commercial (D-021)

Le portail de vente, compte client, paiement, délivrance de licence et téléchargement sera développé dans le même dépôt que l'application NASSIJ, puis déployé séparément sur le futur cPanel mutualisé conforme à D-023. Voir [LICENCE-SRV-001](LICENCE-SRV-001.md) : protocole commun, distribution compatible par offre et autonomie des instances. Aucun prix, moyen de paiement ni durée longue n'est définitivement fixé par cette décision.

## Arbitrage Règle 0

Les six composantes et le catalogue ci-dessus sont retenus, sans tarifs ni SLA inventés. Une licence couvre une entité et une instance de production (instance de test non productive autorisée), transfert contrôlé lors d'une migration ; droit d'accès et d'export des données conservé en fin de contrat, sans destruction ni prise en otage. Version et maintenance de sécurité contractuellement définies ; licence 45 ans non commercialisable avant validation juridique. Portail : si loi 18-05 applicable, .com.dz et hébergement en Algérie ; nassij.com vitrine, nassij.com.dz candidat non réservé. Vérifier qualité juridique du vendeur, fiscalité, CGV, rétractation/remboursement applicables, prestataire de paiement, prix réels et capacité de support avant vente.

## Mise à jour D-024

Les clauses de base sont rédigées dans [COMMERCIAL-002](COMMERCIAL-002.md), sans constitution de contrat opposable.

## Consolidation du lot 0

Les services différenciés du contrat sont séparés du socle, des obligations de profil et des choix internes. La disponibilité d'un service commercial ne modifie aucun contrôle légal. Voir [classification](../architecture/ADR-002-classification.md).
