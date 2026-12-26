# Lot 4 — Finance, première tranche

Statut : branche `lot-4/finance`, dépendante des lots 2 et 3. Audit indépendant attendu. **Aucune conformité comptable ou fiscale n'est affirmée** : plan de comptes, états, fiscalité et signatures restent à valider par un professionnel.

## Utilisable

| Parcours | Droit |
| --- | --- |
| Comptes, fonds affectés, créances, déclaration de règlements et de produits, demandes et paiements de dépenses, écritures manuelles | `finance.record` |
| Exercices, rapprochement, rejet, contrepassation, autorisation des dépenses, annulation de créance | `finance.approve` |
| Balance, résultat par section, fonds, journal | un des trois droits, dont `finance.read` (contrôle) |
| Ses créances et celles des personnes pour qui on paie ou consulte (`/finance/mine`) | compte individuel |

## Invariants

- Montants entiers en centimes ; toute écriture est équilibrée, numérotée par exercice, jamais modifiée ni effacée ; correction par contrepassation datée du jour.
- Aucune écriture hors d'un exercice ouvert, ni à une date future.
- Une créance est individuelle. Un règlement groupé est réparti explicitement ; le retard d'un membre ne bloque personne.
- Un règlement déclaré n'est pas un paiement : une autre personne le rapproche. Référence unique par moyen de paiement, pas de surpaiement.
- Espèces et paiement en ligne n'existent pas (Q07-01 non qualifié).
- Demandeur, autorisateur et payeur d'une dépense sont contrôlés deux à deux (demandeur ≠ autorisateur, autorisateur ≠ payeur).
- Un fonds affecté ne paie pas plus que ce qu'il a effectivement reçu.
- Nul ne contrôle un règlement ou n'annule une créance le concernant ou concernant une personne qu'il représente.

## Interprétations et limites

- Aucun plan de comptes n'est préchargé : FINANCE-001 interdit d'inventer les sous-comptes. L'organisation saisit les siens avec leur usage.
- La cosignature président et trésorier des CSA (Q06-02) n'est **pas** implémentée : la séparation ci-dessus ne la remplace pas.
- Manquent : budget et engagement, rapprochement par import de relevé, bilan et compte de résultat officiels, à-nouveaux et affectation du résultat, avoirs et remboursements (seule la contrepassation existe), relances, reçus et pièces jointes, justificatifs de dépense (référence seulement), taxes, CAC, export comptable dédié.
- Le justificatif de paiement saisi à la confirmation d'une inscription (lot 3) n'est pas encore relié à une créance.
- L'affectation de l'utilisation d'un fonds à sa destination est déclarative.

## Preuves

`tests/integration/finance.ts` sur MariaDB (CSA et association fictifs) : équilibre, séparation des rôles, règlement partiel et groupé, doublon, fonds insuffisant, exercice clôturé, accès payeur, FR/AR 360 px.
