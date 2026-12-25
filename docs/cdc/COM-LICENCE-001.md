# COM-LICENCE-001 — Commercialisation, licences et assistance

Statut : orientation validée (D-012), catalogue ci-dessous retenu comme base de conception (D-022) ; prix, SLA et conditions juridiques non validés.

## Besoin

Le client achète un droit d'utilisation de NASSIJ, reçoit un lien de téléchargement et sa licence. Durées souhaitées : 1 an renouvelable, 5 ans renouvelable, 45 ans ou durée longue juridiquement autorisée. Formules avec ou sans hébergement, mise en service et assistance. Préserver l'autonomie par installation.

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
