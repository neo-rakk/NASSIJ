# RBAC-001 — Matrice de permissions et responsabilités

Base de conception fixée D-022, selon loi/statuts vérifiés. Cette matrice est un défaut de métier : elle n'attribue aucun pouvoir absent des statuts, et un acteur collectif ne se remplace pas par un clic individuel. Les fonctions supplémentaires sont enregistrées selon profil ; le titre ne donne pas de pouvoir implicite.

Légende : P préparer/proposer, A autoriser dans la compétence statutaire, E exécuter, C consulter dans le périmètre nécessaire, V voter/décider collectivement, — aucun droit par défaut. Les permissions sensibles sont atomiques et contrôlées côté serveur.

| Domaine | AG (organe) | Président | Vice-président | SG | Trésorier | Resp. section | Commission / CAC | Opérateur habilité | Admin technique |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Statuts, élections | V | P/E | P si dél. | P/E | C | C | C selon mission | — | — |
| Mandats / délégations | V si compétence | A si compétence | C selon dél. | P/E | C | C propre | C si mission | — | — |
| AG, PV, transmissions | V | A/E | dél. | P/E | C/P | C | C si mission | P si dél. | — |
| Admissions / radiation | V ou A si statuts | A si statuts | dél. | P/E, A si statuts | C données financières | P/C section | C si mission | P | — |
| Rattachement familial | — | A si compétent | dél. | P/A si habilité, E | C limité payeur | — | — | P limité | — |
| Activités / groupes | V si statuts | A selon statuts | dél. | P/E | C financier | P/E section, A si dél. | C si mission | E selon périmètre | — |
| Budget et comptes annuels | V | P/A selon statuts | dél. | P | P | P budget section | C/contrôle | — | — |
| Dépenses | V si seuil/compétence | A/co-signature si requise | dél. légale | P | P/E/co-signature | P section | C/contrôle | E si dél. | — |
| Encaissements, créances | — | C/A exceptions | dél. | C selon besoin | P/E | C limité section | C/contrôle | E caisse si habilitée | — |
| Clôture, corrections | V comptes | A selon statuts | dél. | C | P/E | C section | C/contrôle | — | — |
| Site, actualités | — | A selon politique | dél. | P/A si habilité | — | P section | P si mission | P/E éditeur | — |
| Audit / export | C pièces AG | C périmètre | dél. | C administration | C finance | C section | C mandat contrôle | — | C journaux techniques |
| Configuration technique | — | A mandat technique | — | P demande | — | — | — | — | — | E technique uniquement |

Les membres votants sont déterminés par les statuts et la liste arrêtée ; les résultats du vote collectif ne sont pas remplacés par la colonne président. Commission et CAC sont deux rôles distincts de contrôle, non décideurs financiers par défaut. Les personnes présentes/votantes ne disposent pas automatiquement de toutes les données de l'AG. Responsable de famille : C/E sur dossiers liés et autorisés, inscriptions, paiement, demande de changement ; individuel : propre dossier. Encadrant : planning, présence, progression du groupe attribué ; pas de dettes, pièces sensibles et dossiers familiaux par défaut.

## Invariants
- Modèle personne → mandat/contrat/délégation → rôle → permissions atomiques → périmètre → dates et limites. Interdiction par défaut. Vérifier l'attribution et usage côté serveur ; interdiction d'élever ses propres privilèges.
- Préparer, instruire, décider, signer, exécuter et contrôler sont des droits différents. Ne jamais contourner co-signature, quorum, vote, séparation légalement requise. Un petit club peut cumuler fonctions compatibles, sans auto-validation d'opération sensible ni neutralisation du droit.
- Administrateur technique peut installer, sauvegarder et maintenir selon mandat ; accès aux données métier exceptionnel, temporaire, autorisé, tracé et minimisé ; distinguer accès système de permission d'application.
- Mandat expiré/intérim : recalcul des droits et révocation des sessions selon risque. Historique de l'auteur/mandat au moment de l'acte.
- Recette : tests positifs/négatifs par rôle, profil, section, groupe, famille et état ; membre non habilité, administrateur technique, trésorier qui demande et approuve seul, membre de commission, CAC, mandat sortant, accès croisé, concurrence et preuve de décision collective.

## Implémentation du lot 1

Les habilitations atomiques et datées sont exécutées côté serveur. Les mandats sont provisionnés à partir d’une preuve organisationnelle et les délégations restent bornées par leur mandat source. Les permissions couvrent le périmètre identité et famille. La matrice des pouvoirs collectifs et le périmètre section/groupe restent liés aux lots correspondants. Voir [le lot 1](../architecture/lot-1-identite.md).

## Implémentation du lot 2

Cinq permissions sont ajoutées : `governance.read`, `governance.manage`, `meeting.manage` (préparer et convoquer), `meeting.record` (tenir la séance et rédiger) et `meeting.certify` (approuver et réexaminer), attribuables à toute l’organisation ou à un seul organe. Une habilitation limitée à un organe ne satisfait jamais un contrôle global. La fin d’une fonction révoque ses habilitations, les délégations qui en dérivent et les sessions des personnes concernées. Voir [le lot 2](../architecture/lot-2-gouvernance.md).
