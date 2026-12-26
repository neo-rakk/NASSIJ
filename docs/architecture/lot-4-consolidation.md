# Lot 4 — Consolidation de la finance (N3-04, N4-01 à N4-04)

Branche `lot-4/finance`, PR #9. Migration additive [017](../../apps/nassij/migrations/017-finance-controls.sql). Données fictives. **Aucune conformité comptable ou fiscale n'est affirmée** et aucun audit indépendant de cette tranche n'a encore eu lieu.

Commit de la correction : « feat(finance): conflits d'intérêts, fonds en déficit, écritures manuelles, encaissement des inscriptions et cycles de créances », suivi des fusions de `config/administration-regles` et `lot-3/activites`.

| Identifiant | Solution | Tests | Statut |
| --- | --- | --- | --- |
| N4-01 conflits d'intérêts | `finance/conflicts.ts` : foyer, représentation et paiement dans les deux sens, doublons non tranchés, payeur et bénéficiaire par fiche ou par nom ; séparation déclarant, validateur, demandeur, autorisateur, payeur | `tests/integration/finance.ts` : proche payé par le président, bénéficiaire par fiche et par nom, auto-validation refusée | Corrigé, à auditer |
| N4-02 fonds affectés | Contrepassation toujours acceptée ; alerte à l'écran et au journal ; `FUND_DEFICIT` sur demande et autorisation ; couverture à deux personnes, limitée aux ressources non affectées | Subvention dépensée puis contrepassée, refus, couverture | Corrigé, à auditer |
| N4-03 écritures manuelles | `finance/entries.ts` : nature, pièce, justification, relevé pour la banque, seconde personne ; comptes de créances et fonds exclus ; clôture refusée si une proposition attend | Formes refusées, déséquilibre, auto-validation, contrepassation | Corrigé, à auditer |
| N3-04 inscription et paiement | Demande, dossier complet et acceptation (lot 3) ; montant exigible lié au dossier ; encaissement rapproché ; confirmation et affectation au groupe. Offre gratuite sans créance | `tests/integration/activities.ts` : non constaté, déclaré, rapproché ; fratrie indépendante | Corrigé, à auditer |
| N4-04 cycles | Natures de créances, règlements partiels et groupés, impayés, relance, report, avoir, remboursement, contrepassation d'un paiement de dépense, budget, résultat par exercice, reçu, pièces jointes | `finance.ts` (dont concurrence et droits) et `finance-migration.ts` (montée depuis 016) | Partiel, voir réserves |

## Ce qui reste ouvert

- Bilan, compte de résultat officiel, à-nouveaux automatiques, affectation du résultat, import de relevés, export comptable : absents. Le résultat par exercice affiché est indicatif.
- Plan de comptes, fiscalité, timbre, TVA et format du reçu : à qualifier par profil juridique avec un professionnel. Aucun calcul fiscal.
- Cosignature président et trésorier des CSA (Q06-02) : non implémentée.
- Compétence statutaire pour accorder un avoir, une exonération, un échéancier ou un budget : non vérifiée, seule la seconde personne habilitée est exigée.
- Budget : charges seulement, contrôle sur le même compte et la même section ; sans ligne approuvée, rien ne plafonne.
- Dossier refusé ou retiré avec créance, ou règlement contrepassé après confirmation : alerte seulement, une personne décide.
- Bénéficiaire tiers sans fiche : seul un nom identique est détecté.
- Aucune notification envoyée ; la relance est une trace. La page de suivi public n'affiche pas le montant dû.
- Pièces jointes : mêmes quota d'installation et antivirus que les inscriptions ; ni purge ni durée de conservation.
- Espèces et paiement en ligne absents (autorisation non qualifiée).
