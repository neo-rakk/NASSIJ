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
