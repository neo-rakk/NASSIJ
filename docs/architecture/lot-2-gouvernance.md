# Lot 2 — Gouvernance associative : contrat de réalisation

Références : [ADMIN-GOUV-001](../cdc/ADMIN-GOUV-001.md), [WORKFLOW-001](../cdc/WORKFLOW-001.md), [RBAC-001](../cdc/RBAC-001.md), [lot 1](lot-1-identite.md). Les corrections issues de l’audit indépendant sont décrites dans le [rapport de consolidation](lot-2-consolidation.md).

## Décisions

| Sujet | Décision | Raison |
| --- | --- | --- |
| Règles statutaires | Référentiel versionné par organisation, validé à l’enregistrement, chaque règle reliée à une source | Aucune règle d’une organisation particulière dans le code |
| Qualification | Sources marquées vérifiées ou non qualifiées. En production, une source non qualifiée, une loi absente de la publication signée ou une publication sans contraintes de gouvernance bloque l’enregistrement | Un marquage local ne qualifie rien |
| Fonctions et droits | Une fonction n’ouvre aucun droit. Les habilitations sont demandées explicitement par l’exploitant et passent par le moteur du lot 1. Chaque fonction déclare ses modes d’attribution | Un titre n’est pas une permission ni une décision |
| Réunions | Les règles applicables sont copiées sur la réunion ; la liste des membres est figée à la convocation | Une révision du référentiel ne réécrit pas une réunion |
| Preuve de convocation | Émission, transmission et réception sont datées avec moyen et référence ; le délai est vérifié à l’ouverture | Un clic ne prouve pas l’envoi |
| Décisions | Résultat collectif distinct de toute validation individuelle. Égalité au dernier siège : élection non concluante | Le logiciel ne départage pas à la place de l’organe |
| Procès-verbal | Approuvé par une autre personne habilitée ; l’approbation fige un dossier probant et son empreinte SHA-256. Une rectification est une nouvelle version motivée | Ce n’est pas une signature électronique qualifiée |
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

Trois actes propres à la consolidation : `meeting.receipt` complète une preuve de réception, `meeting.notice-rectify` corrige une erreur de saisie avant l’ouverture, et `resolution.review` (commande locale) documente le réexamen d’une décision approuvée avant l’existence des dossiers de preuve :

```text
{"mode":"governance","operatorEvidence":"…","command":{"action":"resolution.review","resolutionId":"…","reference":"…","findings":"…"}}
```

Un mandat enregistré avant sa date reste sans droits jusqu’à `office.take-effect`, à partir de cette date :

```text
{"mode":"governance","operatorEvidence":"…","command":{"action":"office.take-effect","officeId":"…","reference":"…"}}
```

La prise d’effet rejoue tous les contrôles de l’enregistrement sur les données et le référentiel du jour, dont le remplacement de la décision par une décision ultérieure. La compétence d’une désignation individuelle s’apprécie à sa date. Les mandats différés antérieurs à la migration 009 rejoignent ce circuit par la migration 010, et ceux déjà commencés sans vérification par la migration 011, qui soumet aussi à examen les actes qui en dépendent (`dependency.review`).

## Limites

Les textes publiés au Journal officiel ont été lus par transcription automatisée ; leur qualification juridique reste à faire. NASSIJ ne tient pas de vote électronique opposable, ne signe pas au sens légal et ne remplace aucun organe ni aucune autorité.
