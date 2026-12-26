# Lot 1 — Découpage et critères de recette

Suivi dans [l'issue #2](https://github.com/neo-rakk/NASSIJ/issues/2), branche `lot-1/identite-acces-familles`. Périmètre défini par [ROADMAP](../../ROADMAP.md), [RBAC-001](../cdc/RBAC-001.md), [FAMILLE-001](../cdc/FAMILLE-001.md), [WORKFLOW-001](../cdc/WORKFLOW-001.md) et [SECURITE-001](../cdc/SECURITE-001.md).

| Sous-lot | Dépendances | Critères d’acceptation |
| --- | --- | --- |
| 1A Identité et sessions | Installation et journal du lot 0 | Personne, adhésion et compte distincts. Enrôlement nominatif, MFA des comptes métier, récupération avec preuve et invalidation des anciens accès |
| 1B Habilitations | 1A, configuration statutaire vérifiée | Accès contrôlé par mandat ou délégation datés, périmètres, refus par défaut, révocation et historique. Aucun droit métier implicite du compte technique |
| 1C Famille et workflow | 1A, 1B, décisions D-018 et D-019 | Dossier stable, représentation et paiement séparés, consultation limitée et approbation humaine non contournable. Conflits, refus et retrait de droits testés |
| 1D Continuité et recette | 1A à 1C et socle lot 0 | Rejet d’une mutation par processus à publication obsolète, export de secours authentifié et audité, migrations neuves et antérieures, tests multi-profils et parcours FR/AR |

Les élections, assemblées et votes (lot 2), inscriptions aux activités (lot 3) et mouvements financiers (lot 4) restent distincts. Les autorisations de paiement sont des relations historisées qui n’engagent ni créance ni paiement.

## Qualification réglementaire

Sources officielles de référence : [loi 12-06](https://www.joradp.dz/FTP/JO-FRANCAIS/2012/F2012002.pdf), [loi 18-07 et loi modificative à vérifier](../04-CADRE-JURIDIQUE.md) et [code de la famille, loi 84-11](https://www.joradp.dz/FTP/JO-FRANCAIS/1984/F1984024.pdf). Le proxy de l'environnement a refusé l'accès aux PDF du journal officiel et au site de l'ANPDP. Le texte consolidé, les compétences statutaires, l'autorité de représentation et les formalités E01/E03 restent à confirmer avant traitement réel. Le logiciel exige une référence de preuve contrôlée par l'organisation habilitée. Il ne déduit aucun pouvoir du titre, du lien familial, de la garde, de l'âge ou du statut de payeur. Les preuves sensibles restent hors des données de recette et hors de l'interface du lot.
