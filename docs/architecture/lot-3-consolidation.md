# Lot 3 — Consolidation après audit (N3-01, N3-02, N3-03, N3-05)

26 décembre 2026, branche `lot-3/activites` (PR #7). Données fictives. Aucun audit indépendant n'a encore porté sur ces corrections et rien n'est qualifié pour la production. N3-04 (paiement et inscription) relève du chantier finance (lot 4).

## État par anomalie

### N3-01 — Identités en doublon

- **Solution.** Rapprochement sur le nom normalisé (casse, accents, ordre, variantes arabes) et la date de naissance. Une fiche semblable exige une vérification écrite à sa création, au dépôt accepté et à l'adhésion. Un responsable des fiches, étranger aux deux, conclut « même personne » ou « personnes différentes » dans la gestion des dossiers. Rien n'est fusionné. Tant que la conclusion manque, ou si elle confirme le doublon, les deux fiches sont traitées comme une seule pour : les conflits d'intérêts (inscriptions, grades, vérifications, familles, réexamens de gouvernance), la délégation et l'autorité familiale accordées à soi-même, la seconde adhésion, la seconde place dans un groupe et le second siège dans un organe.
- **Tests.** `tests/integration/activities.ts` (création, confirmation par la personne intéressée, conclusion par un tiers, adhésion, groupe, écran arabe), `tests/integration/governance-audit.ts` (second siège).
- **Commits.** `1702226`, `a64e6fc`.
- **Statut.** Traité, avec les réserves ci-dessous.
- **Réserves.** Pas de rapprochement entre écritures arabe et latine ni sur faute de frappe. Pas de fusion des fiches. Un siège ou un mandat déjà attribué à un doublon avant sa détection n'est pas retiré automatiquement. Les conflits d'intérêts financiers sont traités par le lot 4, qui peut utiliser `identityIndex`.

### N3-02 — Critères des groupes

- **Solution.** Âge, adhésion, grade et capacité, puis catégorie, niveau et cinq conditions propres à l'activité, définis par la structure sur chaque groupe et modifiables. Une catégorie, un niveau ou une condition ne compte qu'avec une vérification enregistrée, non retirée et non expirée. L'écran du groupe signale les membres qui ne remplissent plus un critère. La correction d'une date de naissance demande en plus l'habilitation sur les fiches et conserve l'ancienne valeur.
- **Tests.** `tests/integration/activities.ts` (chaque refus, expiration, retrait, modification des critères, auto-attribution refusée).
- **Commits.** `1702226`, `a64e6fc`.
- **Statut.** Traité.
- **Réserves.** Les intitulés sont libres : ils doivent correspondre exactement entre le groupe et la vérification. L'affectation d'un encadrant n'est pas soumise aux critères des pratiquants. Un membre devenu non conforme est signalé, pas retiré.

### N3-03 — Mineurs et familles

- **Solution.** Majorité à 19 ans, preuve de représentation et autorisation avant admission. La représentation et la consultation accordées pendant la minorité cessent à la majorité ; la responsabilité de paiement reste. Chaque dossier d'une fratrie est décidé séparément. Le changement de famille suit le circuit du lot 1, qui retire les autorités de l'ancienne famille.
- **Tests.** `tests/integration/activities.ts` (vérification obligatoire, majorité, consultation, paiement d'un enfant sans effet sur l'autre) ; `tests/integration/identity-consolidation.ts` (changement de famille).
- **Commits.** `1702226`, `a64e6fc`.
- **Statut.** Traité, avec les réserves ci-dessous.
- **Réserves.** La majorité (code civil, art. 40) et la valeur des preuves saisies sont à confirmer par la relecture juridique. Le rattachement familial d'un mineur admis reste une démarche manuelle. Le détenteur du code de suivi d'une famille garde l'accès aux dossiers déposés après la majorité de l'intéressé. L'encadrement d'un mineur ajouté directement par un responsable ne demande une autorisation que si le groupe l'exige comme condition.

### N3-05 — Pièces

- **Solution.** Formats reconnus au contenu, 2 Mo par fichier, 20 Mo par famille, quota global réglable, contenus PDF actifs refusés même encodés, antivirus optionnel consulté avant enregistrement (`NASSIJ_DOCUMENT_SCANNER`), stockage en base, téléchargement réservé à l'instruction, consultation des dossiers et des pièces journalisée, durée de conservation fixée par la structure (`NASSIJ_DOCUMENT_RETENTION_DAYS`) qui liste les dossiers échus, purge manuelle motivée, contrôle d'intégrité après restauration.
- **Tests.** `tests/integration/activities.ts`, avec un antivirus simulé.
- **Commits.** `1702226`, `a64e6fc`.
- **Statut.** Traité en partie.
- **Réserves.** Aucun antivirus réel n'a été essayé, et sans antivirus configuré aucun fichier n'est analysé. Aucune durée de conservation n'est proposée tant qu'elle n'est pas qualifiée, et aucune purge n'est automatique. La sauvegarde et la restauration ont été vérifiées une fois à la main, pas en intégration continue : `mariadb-dump --single-transaction --hex-blob`, restauration dans une base vide, puis comparaison de la taille et de l'empreinte SHA-256 d'une pièce de 1,5 Mo (identiques). Le quota par famille n'est pas réglable. L'hébergement et l'espace disque réels restent à mesurer.

## Réglages ajoutés

| Variable | Effet | Sans valeur |
| --- | --- | --- |
| `NASSIJ_DOCUMENT_SCANNER` | Chemin absolu d'une commande lisant le fichier sur l'entrée standard (`-`), par exemple `clamdscan` : 0 accepté, 1 infecté, autre refusé | Aucune analyse |
| `NASSIJ_DOCUMENT_RETENTION_DAYS` | Jours après refus ou retrait au-delà desquels le dossier est proposé à la purge | Aucune durée supposée |

## Migration

La migration `015-activities-controls.sql` a été complétée avant toute fusion ou déploiement (conclusions sur les doublons, historique des dates de naissance, critères et vérifications). Une base de recette ayant appliqué l'ancienne version doit être recréée.

## Contrôles exécutés

| Contrôle | Résultat |
| --- | --- |
| `npm test` | 19 sur 19 |
| `npm run test:db` (MariaDB et Chromium, FR et AR à 360 px) | 21 sur 21 |
| `npm run typecheck`, `lint`, `unused`, `audit:deps` | verts |
