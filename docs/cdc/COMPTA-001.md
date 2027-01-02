# COMPTA-001 — Comptabilité générale (ED-034) et dossier de revue

Préparation logicielle. Aucune conformité n'est attestée par ce document : la revue par un comptable ou le commissaire aux comptes et
les signatures restent à obtenir (Q09, [issue #86](https://github.com/neo-rakk/NASSIJ/issues/86)).

## Références à vérifier dans leur version applicable

- [Loi 12-06](https://www.joradp.dz/FTP/JO-FRANCAIS/2012/F2012002.pdf), art. 19 et 36 à 38.
- [Loi 07-11](https://www.joradp.dz/FTP/jo-francais/2007/F2007074.pdf), art. 2 à 5 et 20 à 29.
- [Arrêté du 26 juillet 2008](https://www.joradp.dz/FTP/jo-francais/2009/F2009019.pdf), annexes 1 et 2.
- [Décret exécutif 09-110](https://www.joradp.dz/FTP/jo-francais/2009/F2009021.pdf), art. 5 à 24.

## Correspondance entre exigences et logiciel

| Sujet | Logiciel | Preuve automatisée | À confirmer au pilote |
|---|---|---|---|
| Partie double, écritures équilibrées | Écriture unique équilibrée, montants en centimes | `finance.ts`, contrôle « écriture équilibrée » | — |
| Immutabilité, correction | Aucune modification ; contre-passation datée du jour | `finance.ts` | Procédure interne d'erreur |
| Numérotation, date | Numéro continu par exercice, date d'écriture et de saisie | `finance-reports.test.ts` | Format des numéros de pièces |
| Plan de comptes | Comptes paramétrables ; modèle provisoire `SCF-ASSOCIATION-PROVISOIRE-1` | `finance.ts` | Plan et sous-comptes retenus |
| Journal, grand livre, balance | Écran, CSV, contrôle de concordance | `finance.ts`, `finance-reports.test.ts` | Présentation des éditions |
| Comptes auxiliaires | Balance des débiteurs par personne, rapprochée des comptes de tiers, écart affiché | `finance.ts` | Justification des écarts |
| Centralisation mensuelle | Totaux par mois et par journal | `finance.ts` | Journaux auxiliaires attendus |
| Bilan, résultat, flux, fonds, annexe | États de l'exercice avec N-1 | `finance-reports.test.ts` | Rubriques, méthode des flux, contenu de l'annexe |
| Reprise des soldes | Soldes d'ouverture calculés depuis les exercices antérieurs ; reprise initiale par écriture validée | `finance-reports.test.ts` | Soldes d'ouverture réels |
| Clôture | Exercice clos : plus aucune écriture | `finance.ts` | Calendrier de clôture |
| Éditions provisoires et définitives | Édition figée, numérotée, datée, empreinte SHA-256 | `finance.ts` | Durée et support de conservation |
| Revue et signature | Acceptation ou refus motivé du président et du trésorier en fonction ; exemplaire signé joint | `finance.ts` | Signature manuscrite ou qualifiée réelle |
| Accès du contrôleur | Droit de lecture `finance.read`, export, journal d'audit | `finance.ts` | Désignation du commissaire aux comptes |
| Sauvegarde, restauration, archivage | Archive de reprise incluant écritures et éditions | tests d'archive et de migration | Lieu de conservation et essais réels |

Non couverts par le logiciel et à décider par un professionnel : régime fiscal, affectation du résultat, déclarations, tenue d'une
comptabilité simplifiée, signature électronique qualifiée.

## Dossier de revue

Pour un exercice : « États financiers » puis « Imprimer » ; joindre le CSV du journal et du grand livre, une édition définitive figée et
les décisions de revue. L'exemple complet fictif est celui des recettes (`tests/integration/finance.ts`).

## Exemple fictif déroulé

| Écriture | Débit | Crédit | Montant (DZD) |
|---|---|---|---|
| Cotisation appelée à un adhérent fictif | Compte de tiers | Produits | 1 000 |
| Règlement rapproché de 600 | Banque | Compte de tiers | 600 |
| Achat de matériel payé | Charges | Banque | 200 |

Balance : tiers débiteur 400, banque débitrice 400, produits créditeurs 1 000, charges débitrices 200. Bilan : actif 800
(créances 400, trésorerie 400) ; résultat 800. Flux opérationnel : +400. Balance auxiliaire : dû 1 000, réglé 600, solde 400,
écart nul avec le compte de tiers.

## Engagement documentaire de l'éditeur (décret 09-110, art. 9)

Projet à compléter, vérifier et signer par une personne habilitée avant toute mise en exploitation réglementaire. Non signé à ce jour.

- Logiciel, version et empreinte de la livraison : à compléter.
- Description des traitements, contrôles, éditions, sauvegardes et exports : le présent document et `ARCHITECTURE.md`.
- Limites connues : ci-dessus.
- Nom, qualité, date et signature : à compléter.

## Finances des clubs sportifs (ED-042)

Références : [loi 13-05, art. 182 à 187](https://www.joradp.dz/FTP/JO-FRANCAIS/2013/F2013039.pdf#page=21),
[ordonnance 23-01](https://www.joradp.dz/FTP/JO-FRANCAIS/2023/F2023052.pdf#page=11),
[décret 15-74](https://www.joradp.dz/FTP/jo-francais/2015/F2015011.pdf) et sa modification par le
[décret 16-241](https://www.joradp.dz/FTP/jo-francais/2016/F2016055.pdf#page=5).

| Exigence | Logiciel | À confirmer au pilote (Q09) |
|---|---|---|
| Cosignature président et trésorier | Deux mandats en cours, deux personnes, édition figée et exemplaire joint | Statuts, délégations, signatures réelles |
| Budget global des sections | Enveloppes approuvées consolidées par section | Présentation attendue par l'assemblée |
| Adoption puis transmission | Étapes ordonnées avec preuve jointe | Procès-verbaux, destinataires et délais |
| Ressources identifiées | Catégorie, fonds, section, activité, compte, devise d'origine | Classement des ressources réelles |
| Affectation des subventions | Nature obligatoire ; rémunération d'athlète et transfert à un club professionnel refusés ; primes et indemnités avec contrôle écrit | Barèmes et cas particuliers |
| Changement de destination | Accord de l'administration exigé pour une subvention publique, historique | Forme de l'accord |

Les champs de preuve à valider par le pilote sont la référence, la date, le destinataire et la pièce jointe. Aucun document officiel
n'est fabriqué par le logiciel.
