# REPRISE-001 — Installation en cours de mandat et reprise de l'existant

Statut : exigence validée par le porteur le 27 décembre 2026 (D-100). Réalisation par tranches.

## Principe

NASSIJ est souvent installé par une association ou un CSA déjà constitué, pendant le mandat de son bureau et en cours d'exercice. L'installation ne constitue pas l'organisation, ne tient pas d'assemblée et n'élit personne. L'installateur propose deux parcours, au même rang : organisation nouvelle, ou organisation existante dont le fonctionnement est repris.

## Exigences

| Réf. | Exigence |
| --- | --- |
| R01 | Trois dates distinctes : origine réelle, enregistrement dans NASSIJ, mise en exploitation. Une date non établie reste vide. |
| R02 | Chaque élément repris garde sa provenance, sa preuve et son statut (déclaré, vérifié, contesté, écarté). Le déclarant ne vérifie pas. |
| R03 | Aucun historique, validation rétroactive ou élection fabriqués. |
| R04 | Aucun mandat réinitialisé à la date d'installation : dates réelles d'élection, de prise d'effet, de début et de fin. Vacances, intérims, remplacements et délégations en cours sont repris. |
| R05 | Habilitations initiales établies depuis les mandats réels, avec justificatif, périmètre et expiration. Le compte technique prépare mais ne s'attribue aucun pouvoir statutaire. |
| R06 | Assemblées et procès-verbaux antérieurs, décisions non exécutées et obligations restantes sont repris ; les retards restent visibles avec leurs échéances d'origine. |
| R07 | Reprise progressive par domaine : adhérents, familles, adhésions et cotisations, sections et groupes, activités, grades et qualifications, créances et dettes, soldes d'ouverture, budgets, patrimoine, documents, échéances. |
| R08 | Saisie manuelle et imports CSV/Excel avec aperçu, validation, contrôle des doublons et rapport d'erreurs. |
| R09 | Reprise financière par opérations d'ouverture contrôlées, sans faux encaissements ni écritures historiques réinventées. |
| R10 | Une fonction initialisée est exploitable sans attendre les archives ; les opérations qui exigent des données vérifiées restent protégées jusque-là. |
| R11 | Recette : une association et un CSA installés en cours de mandat et d'exercice. |

## Socle

Le centre de reprise (`/takeover`) et les tables `takeover`, `takeover_domain` et `takeover_record` portent R01, R02 et R07 pour tous les moteurs.

- Un domaine est à reprendre, en cours, vérifié et clos, ou sans objet. Sa clôture est refusée tant qu'un élément est déclaré ou contesté ; un nouvel élément le rouvre.
- Les opérations qui s'appuient sur un domaine appellent `assertDomainReady` : en reprise, elles attendent la clôture (`TAKEOVER_INCOMPLETE`).
- Droits : ceux du domaine, détenus nominativement. Aucun droit nouveau. Le compte technique ne déclare que la gouvernance, tant qu'elle n'est pas close, et ne vérifie rien.
- L'opérateur du serveur agit en local, preuve à l'appui : `identity:operate` avec `"mode":"takeover"`.

## Reprise de la gouvernance

1. **Référentiel.** L'opérateur enregistre les statuts applicables (`framework.record`), à leur vraie date d'effet.
2. **Déclaration.** Au centre de reprise : mandats en cours (titulaire, organe, fonction, élection, début et fin réels, intérim ou remplacement), assemblées, procès-verbaux, décisions, délégations, vacances, et obligations non exécutées avec leur échéance d'origine. Rien n'entre dans la gouvernance à ce stade.
3. **Vérification** par une autre personne, preuve à l'appui.
4. **Application et habilitations.** L'opérateur applique un mandat vérifié : personne, organe, composition, mandat « antérieur » aux dates réelles, puis les seuls droits demandés que le référentiel permet à la fonction, limités à son organe et expirant avec le mandat. Le compte technique n'en reçoit aucun.

```text
npm run identity:operate  # JSON sur l'entrée standard
{"mode":"takeover-apply","operatorEvidence":"…","command":{"recordId":"…","permissions":["governance.manage"],"reference":"…"}}
```

- Une obligation reprise reste au registre de reprise tant qu'elle n'est pas vérifiée ; la vérification la fait entrer dans les obligations. Contestée ensuite, elle y reste visible et le domaine est rouvert.
- Un mandat contesté ou écarté après habilitation suspend les droits émis ; ils ne sont rétablis (`office.review`) qu'après une nouvelle vérification.
- Le titulaire, la fonction et les dates appliqués doivent être ceux du mandat vérifié (`TAKEOVER_MISMATCH`). Un mandat ne se déclare que par `takeover.mandate`.
- En reprise, `office.record` d'un mandat antérieur n'accepte plus d'habilitation directe : `office.habilitate` exige la vérification.
- Une vacance antérieure garde sa date réelle (`office.end` avec `endedOn`), ce qui permet le remplacement.
- La convocation d'une réunion attend que la gouvernance soit vérifiée et close.
- Une délégation en cours est reprise comme déclaration ; le titulaire habilité la redonne ensuite dans l'application.
- L'éligibilité n'est pas rejugée à la reprise d'un mandat : les registres nécessaires peuvent ne pas être encore repris.

## Reste à réaliser

Imports CSV/Excel et domaines métier (R07 à R09).

## Parcours navigateur (D-135)

Les étapes 1 et 4 peuvent aussi être proposées sur `/operator` et validées par la personne désignée sur `/countersign`.
