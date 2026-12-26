# Lot 4 — Finance, première tranche

Statut : branche `lot-4/finance`, dépendante des lots 2 et 3. Audit indépendant attendu. **Aucune conformité comptable ou fiscale n'est affirmée** : plan de comptes, états, fiscalité et signatures restent à valider par un professionnel.

## Utilisable

| Parcours | Droit |
| --- | --- |
| Comptes, fonds, créances, montants des inscriptions, déclaration de règlements, demandes de dépenses et de remboursements, paiement d'une dépense autorisée, propositions d'écritures, de budget et de couverture, relances | `finance.record` |
| Exercices, rapprochement, rejet, contrepassation, autorisations, avoirs, annulations, reports, validation des écritures, budgets et couvertures | `finance.approve` |
| Balance, résultats, fonds, journal, pièces | un des trois droits, dont `finance.read` (contrôle) |
| Ses créances, reçus et ceux des personnes pour qui on paie ou consulte (`/finance/mine`) | compte individuel |

## Invariants

- Montants entiers en centimes ; toute écriture est équilibrée, numérotée par exercice, jamais modifiée ni effacée ; correction par contrepassation datée du jour.
- Aucune écriture hors d'un exercice ouvert, ni à une date future.
- Une créance est individuelle. Le retard d'un membre ne bloque personne.
- Un règlement déclaré n'est pas un paiement : une autre personne, non concernée, le rapproche.
- Un fonds affecté ne paie pas plus que ce qu'il a reçu ; en déficit, il n'accepte plus d'engagement.
- Personnes concernées et séparations : voir D-060. Écritures manuelles : D-062. Inscriptions : D-063.
- Espèces et paiement en ligne n'existent pas (Q07-01 non qualifié).

## Interprétations et limites

Aucun plan de comptes n'est préchargé : FINANCE-001 interdit d'inventer les sous-comptes. Les limites à jour sont dans la [consolidation du lot 4](lot-4-consolidation.md).

## Preuves

`tests/integration/finance.ts` sur MariaDB (CSA et association fictifs) : équilibre, séparation des rôles, règlement partiel et groupé, doublon, fonds insuffisant, exercice clôturé, accès payeur, conflits, déficit, concurrence, FR/AR 360 px.
