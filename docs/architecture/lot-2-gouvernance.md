# Lot 2 — Gouvernance associative : contrat de réalisation

Références : [ADMIN-GOUV-001](../cdc/ADMIN-GOUV-001.md), [WORKFLOW-001](../cdc/WORKFLOW-001.md), [RBAC-001](../cdc/RBAC-001.md), [lot 1](lot-1-identite.md).

## Décisions

| Sujet | Décision | Raison |
| --- | --- | --- |
| Règles statutaires | Référentiel versionné par organisation, validé à l’enregistrement, chaque règle reliée à une source | Aucune règle d’une organisation particulière dans le code |
| Qualification | Sources marquées vérifiées ou non qualifiées. En production, une source non qualifiée, ou une loi absente de la publication signée, bloque l’enregistrement | Aucune règle juridique sans preuve |
| Fonctions et droits | Une fonction n’ouvre aucun droit. Les habilitations sont demandées explicitement par l’exploitant et passent par le moteur du lot 1 | Un titre n’est pas une permission |
| Réunions | Les règles applicables sont copiées sur la réunion ; la liste des membres est figée à la convocation | Une révision du référentiel ne réécrit pas une réunion |
| Preuve de convocation | La transmission est enregistrée avec moyen et référence. La lecture par le destinataire est distincte | Un clic ne prouve pas l’envoi |
| Décisions | Résultat collectif distinct de toute validation individuelle. Égalité au dernier siège : élection non concluante | Le logiciel ne départage pas à la place de l’organe |
| Procès-verbal | Rédigé puis approuvé par une autre personne habilitée ; version approuvée immuable avec empreinte SHA-256 couvrant les résolutions | Ce n’est pas une signature électronique qualifiée |
| Échéances | Créées par les événements (réunion close, PV approuvé, changement de fonction) ou par une résolution adoptée | Le dépassement signale un retard et ne décide rien |

## Moteurs réutilisés

Identités, habilitations, délégations, sessions, garde réglementaire et de licence, journal `identity_event` et export d’archives du lot 1. Les retraits de droits restent possibles sans licence valide.

## Exploitation

Le référentiel et les habilitations sont enregistrés hors HTTP, avec une preuve :

```text
npm run identity:operate  # JSON sur l’entrée standard
{"mode":"governance","operatorEvidence":"…","command":{"action":"framework.record","effectiveFrom":"AAAA-MM-JJ","reference":"…","rules":{…}}}
```

La structure de `rules` est définie et contrôlée par [framework.ts](../../apps/nassij/src/governance/framework.ts). Les modèles de [recette](../../scripts/recette-governance.ts) sont fictifs et non qualifiés : ils ne doivent pas servir en production.

## Limites

Les textes publiés au Journal officiel ont été lus par transcription automatisée ; leur qualification juridique reste à faire. NASSIJ ne tient pas de vote électronique opposable, ne signe pas au sens légal et ne remplace aucun organe ni aucune autorité.
