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

- Bilan et compte de résultat au format légal, à-nouveaux automatiques, affectation du résultat, import de relevés, export comptable : absents. Les états par exercice ne sont qu’une présentation de travail ; l’export CSV du grand livre n’est pas un export comptable normalisé.
- Plan de comptes, fiscalité, timbre, TVA et format du reçu : à qualifier par profil juridique avec un professionnel. Aucun calcul fiscal.
- Cosignature président et trésorier des CSA (Q06-02) : les états imprimés d’un club réservent deux signatures manuscrites ; aucune cosignature n’est exigée ni enregistrée par le logiciel.
- Compétence statutaire pour accorder un avoir, une exonération, un échéancier ou un budget : non vérifiée, seule la seconde personne habilitée est exigée.
- Budget : charges seulement, contrôle sur le même compte et la même section ; sans ligne approuvée, rien ne plafonne.
- Dossier refusé ou retiré avec créance, ou règlement contrepassé après confirmation : alerte seulement, une personne décide.
- Bénéficiaire tiers sans fiche : seul un nom identique est détecté.
- Aucune notification envoyée ; la relance est une trace. La page de suivi public n'affiche pas le montant dû.
- Pièces jointes : mêmes quota d'installation et antivirus que les inscriptions ; ni purge ni durée de conservation.
- Espèces et paiement en ligne absents (autorisation non qualifiée).

## Second mandat (26/12/2026)

| Point demandé | État vérifié |
| --- | --- |
| Séparation instruction / validation | Corrigée : un second compte de la même personne (fiches rapprochées ou non départagées) ne valide plus rien. |
| Conflits d’intérêts transitifs | Corrigés : les doublons de l’acteur portent aussi ses liens. Moteur unique du fil activités (`identity/civil.ts`). |
| Écritures manuelles, fonds et déficits, encaissements rapprochés, annulations, remboursements, budgets, justificatifs | Couverts par N4-01 à N4-04 ci-dessus. |
| Avoirs et exonérations motivées | Avoir avec motif obligatoire. Pas de nature « exonération » distincte ni d’organe décideur vérifié. |
| Impayés individuels et recouvrement | Liste par personne avec ancienneté et nombre de relances ; relance et report. Ni notification, ni pénalité, ni contentieux. |
| Exercices et rapports | `/finance/statements/:id` : bilan par classes 1 à 5, résultat par classes 6 et 7, grand livre, export CSV. La classe d’un compte doit désormais concorder avec sa nature. |

## Textes consultés et ce qu’ils disent

- [Loi 12-06, art. 19 et 38](https://www.joradp.dz/FTP/jo-francais/2012/F2012002.pdf) : rapports moral et financier annuels transmis à l’autorité après l’assemblée ; comptabilité en partie double validée par un commissaire aux comptes ; compte unique.
- [Décret exécutif 15-74, statut-type, art. 34 et 53 à 56](https://www.joradp.dz/FTP/jo-francais/2015/F2015011.pdf) (clubs sportifs amateurs) : cosignature des comptes et documents par le président et le trésorier ; préparation du bilan financier par le trésorier ; budget adopté par l’assemblée générale ; fonds sur un compte unique ; pièces justificatives présentées au contrôle. Version d’origine lue : les modificatifs (dont 16-241) restent à consolider.

## À qualifier avec un professionnel

1. Applicabilité du SCF (loi 07-11) aux associations et aux CSA, plan de comptes, format légal du bilan et des annexes.
2. Mission, modalités et calendrier du commissaire aux comptes ; aucune validation n’est enregistrée.
3. Fiscalité : TVA, timbre, IBS, exonérations, retenues, déclarations, mentions d’une facture ou d’un reçu. Aucun calcul n’est fait.
4. Signature électronique : une validation dans le logiciel n’est pas une signature qualifiée ; forme exigée des documents signés.
5. CSA : cosignature à exiger dans le logiciel ou seulement sur les documents imprimés ; budget : comment lier l’approbation à la délibération de l’assemblée.
6. Espèces, régie des menues dépenses (art. 34) et paiement en ligne : autorisations non qualifiées, restent bloqués.
7. Durée de conservation des pièces et des livres.

## Ce que la finance attend du moteur d’identité (audit de la PR #7)

Vérifié par `tests/integration/finance.ts` sur le moteur actuel, à rejouer après les corrections N3-09 à N3-11 :

- une fiche non départagée ou confirmée « même personne » (y compris de proche en proche) bloque la décision ; un verdict « distinct » la débloque ;
- le foyer et ceux qui paient pour le décideur bloquent la décision, sans ouvrir la consultation ; la fin du lien ou la révocation débloque ;
- à la majorité, la représentation née pendant la minorité n’ouvre plus le dossier mais continue de bloquer la décision ; le mandat de paiement reste.

Non couvert : la collision de NIN non vérifiés (N3-10), qui relève du moteur ; la finance suit `expand`.

## Raccordement au moteur d’admission (N3-12, N3-13)

À la confirmation d’un dossier, `admitMember` reçoit le dossier et relit dans les comptes le règlement rapproché (`assertApplicationSettled`) : aucune référence saisie ne remplace l’argent reçu.

## Règlement obligatoire (D-068)

| Voie | Contrôle | Test de non-contournement |
| --- | --- | --- |
| Confirmation d’un dossier (adhésion, activité, stage, formation, grade) | créance du dossier rapprochée ou exonérée | référence saisie refusée, non constaté, déclaré |
| `membership.admit` hors dossier | créance d’adhésion de la personne, rapprochée ou exonérée, non déjà utilisée (migration 021) | déclaré, partiel, réutilisation après radiation |
| Affectation ou transfert dans un groupe à inscription payante | dossier confirmé pour ce groupe, règlement toujours valable | affectation et transfert refusés |

**Depuis la migration `022` (D-090)** : tarifs approuvés à deux, montant hors tarif ou sans tarif approuvé par une seconde personne (`AMOUNT_NOT_APPROVED`), cotisation exigible par réglage, et liste aux finances des adhésions et affectations sans règlement valable. Les créances antérieures à `022` gardent leur sens.

**Réserves (P2)** : cette liste n’a pas de traitement guidé et une affectation confirmée sous une autre fiche de la même personne peut y figurer à tort ; un tarif se remplace mais ne se retire pas (P3) ; l’enregistrement d’une qualification n’est pas un passage de grade payant.
