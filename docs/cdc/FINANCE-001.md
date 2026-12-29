# FINANCE-001 — Comptabilité, paiements et recouvrement

Statut : base fonctionnelle retenue D-022. Sources et limites : [cadre juridique](../04-CADRE-JURIDIQUE.md). Validation du plan, états, fiscalité, restrictions et textes consolidés par professionnel avant gel.

## Règles juridiques identifiées

- Loi 12-06 art.29–38 : ressources admissibles, affectation et conditions des financements, comptabilité partie double, contrôle CAC et compte bancaire/financier unique selon art.38. SCF 07-11 et textes d'application : vérifier régime, nomenclature et états adaptés.
- CSA : décret 15-74 et 16-241 : contrôler affectations des subventions et restrictions/ exceptions, notamment aucun transfert interdit vers un club professionnel. N'appliquer ni interdiction générale de rémunération ni autorisation générale hors texte.
- Loi 05-01 modifiée notamment par 23-01 (art.5 bis 5) et 25-10 : vérifier régime des espèces et autorisation préalable applicable aux organismes concernés. Par défaut, aucun encaissement en espèces activé sans vérification et preuve. Contrôle des fonds d'origine étrangère, autorisations, justificatifs et déclaration selon régime applicable.
- Aucune règle de taxe, timbre, exonération, seuil ou délai reprise d'EGCSO/MIHWAR sans vérification spécifique.

## Standard retenu

- Comptabilité générale en partie double (débit=crédit pour chaque écriture), journaux, plan de comptes paramétrable sous contrôle, grand livre, balance, bilan et états adaptés, rapprochement bancaire, clôture et exercice. Montants exacts (pas de flottants), DZD, numérotation contrôlée, périodes verrouillées, correction par contrepassation/écriture tracée, jamais effacement d'une opération validée.
- Comptabilité analytique par section/activité/financement, enveloppes approuvées, budget prévu/engagé/réalisé et consolidation unique ; fonds affectés isolés analytiquement et contrôlés sur leur destination, pas de banque indépendante de section par défaut.
- Créances : cotisation membre, adhésion, frais d'activité et autres prestations licites distingués ; calendrier d'échéances, paiements partiels, avoirs, soldes, relances proportionnées, plan de règlement, remises autorisées, annulations et remboursements documentés. Une famille est un regroupement de paiement, pas une dette collective ; affecter à la personne et au motif, payeur et débiteur distincts, reçu détaillé.
- Encaissement : virement/CCP si admissible, prestataire de paiement autorisé (ex. intégration CIB/EDAHABIA sous contrat), espèces si autorisées, autres modes validés. Confirmation fiable puis écriture, paiement en attente jamais considéré encaissé ; identifiant unique/idempotence, rapprochement, gestion échec et doublon. Ne pas stocker données carte.
- Dépenses : demande et justificatif → contrôle budget/affectation → autorisation selon compétence → paiement par acteur habilité → signatures/justificatifs prescrits → rapprochement/comptabilisation. Séparation préparation/autorisation/exécution/contrôle adaptée aux statuts ; trésorier et président selon régime CSA, SG préparation administrative. CAC et commission finances accès limité de contrôle.
- Registres des dons/subventions/contrats et financeurs, origine et affectation, restrictions, situation d'emploi, justificatifs, rapports et échéances. Ne pas imposer un KYC bancaire indistinct aux membres.
- Vue adhérent et payeur : uniquement informations autorisées, dette/échéance/reçu du bénéficiaire autorisé ; aucun blocage des autres membres familiaux. Suspension éventuelle seulement selon droit/statuts/activité, motif et procédure ; pas de privation automatique générale.

## Recette minimale

Paiement groupé de trois membres dont un en retard ; paiement partiel et doublon webhook ; remboursement ; changement familial avec dette ; autorisation espèces manquante ; subvention fléchée ; opération non équilibrée refusée ; exercice clôturé ; accès trésorier/section/CAC et absence d'auto-validation ; export bilan, pièces et historique même après changement de mandat. Traçabilité du reçu à la créance, au paiement et à l'écriture.

## Plan comptable de référence et fiscalité — spécification fixée

Base SCF de l'[arrêté du 26 juillet 2008, JO 2009 n°19, annexe 1](https://joradp.dz/FTP/jo-francais/2009/F2009019.pdf), classes 1 à 7 : fonds et capitaux, immobilisations, stocks/encours, tiers, comptes financiers, charges, produits. Le plan initial est versionné et complété par sous-comptes associatifs validés (cotisations, dons, subventions, activités, fonds affectés, créances, fournisseurs, banque/caisse autorisée). Ne pas inventer les numéros des sous-comptes locaux ni supposer que toutes les rubriques commerciales sont appropriées. Le professionnel habilité valide l'affectation initiale des rubriques au plan légal applicable ; pas de tenue de caisse simplifiée substituée à la partie double. Les données comptables sont en DZD et montants exacts.

Journaux : banque, caisse autorisée, achats, recettes/produits, opérations diverses, à-nouveaux. État de situation/bilan, compte de résultat, flux et notes/annexes suivant référentiel applicable ; grand livre, balance, budget, rapprochement, registre de subventions, créances et contrôles. Les modèles officiels et nomenclature complète sont importés avec version après revue ; clôture par exercice approuvé et corrections par écritures inverses.

Matrice fiscale à appliquer, pas de régime « association = exonérée » : [DGI codes 2026](https://www.mfdgi.gov.dz/fr/a-propos/actu-fr/codes-fiscaux-fr), [DGI TVA](https://www.mfdgi.gov.dz/fr/professionnels/services-pro/regime-reel/la-taxe-sur-la-valeur-ajoutee).
| Opération | Traitement dans NASSIJ |
| --- | --- |
| Cotisation statutaire | Créance individualisée si exigible, recette dédiée ; qualification fiscale selon nature et contrepartie |
| Stage, formation, activité payante, vente | Qualifier licéité et régime par opération, fait générateur, facture/reçu, impôt/TVA éventuels |
| Don sans contrepartie | Registre origine, affectation, autorisation si applicable ; qualification fiscale documentée |
| Sponsoring avec contrepartie | Séparer du don ; examiner régime fiscal de la contrepartie et contrat |
| Subvention | Convention, destination, conditions, traitement comptable et fiscal selon nature |
| Encaissement en espèces | Autorisation applicable, timbre selon code, exonération/assujettissement documenté ; pas de barème hérité MIHWAR |
| Salarié/indemnité/prestataire | Identifier nature, autorisation, obligations sociales, déclarations et retenues applicables |
| Achat/licence NASSIJ | Facture, régime fiscal vendeur et de l'association distincts, déduction éventuelle selon droit |

Le moteur de taxe comporte nature, statut (hors champ/exonéré/imposable/non qualifié), référence texte/article, période de validité, assiette, taux/barème si applicable, condition, preuve et fait générateur. Aucun calcul en production pour une opération fiscalement non qualifiée ; soumettre au responsable compétent. La DGI publie les codes et précise les catégories de TVA ; le taux normal 19 % et réduit 9 % ne s'appliquent qu'aux opérations légalement qualifiées, ne sont pas des taux par défaut des associations. Pas d'anticipation d'une loi de finances non publiée. À la livraison : revue du plan détaillé, tables et déclarations effectives par comptable/CAC compétent et textes alors en vigueur. Cette vérification est une condition de livraison, pas une décision produit à demander au porteur.

## Litige d'identité et encaissement

Un litige d'identité n'empêche ni le paiement d'une cotisation existante ni une correction comptable légitime. La condition financière d'une admission se raccorde au moteur unique d'admission ([INSCRIPTION-001](INSCRIPTION-001.md)).

## Règlement obligatoire (D-068)

Voir [D-068](../06-DECISIONS.md) : aucune admission ni inscription définitive soumise à un règlement sans rapprochement ou exonération motivée, quelle que soit la voie (dossier public, admission directe, affectation ou transfert dans un groupe).


### Copie personnelle du reçu (B18)

Dans « Mes créances », le reçu est disponible après rapprochement, y compris lorsqu'il a été contrepassé (mention explicite d'invalidité). Le payeur identifié dans le règlement peut consulter la pièce complète de son versement ; un nom libre ne prouve jamais la qualité de payeur. Le bénéficiaire et les mandataires familiaux en cours de validité voient uniquement les montants affectés aux personnes autorisées, sans informations du tiers payeur ni ventilation étrangère à leurs droits. Un droit de paiement n'est pas un droit sur les autres documents du dossier. Impression/enregistrement PDF depuis la pièce ; ce reçu n'est ni facture ni document fiscal. L'historique reste accessible en lecture après expiration de licence, selon les droits actuels.
