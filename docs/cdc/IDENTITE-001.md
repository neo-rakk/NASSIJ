# IDENTITE-001 — Identité unique, NIN et consentement

Date : 26 décembre 2026. Décision D-IDENTITE-001 validée par le porteur. [Issue #11](https://github.com/neo-rakk/NASSIJ/issues/11). Exigence fondatrice ; implémentation, recette et qualification avant production restent à réaliser.

## Invariants
- Une personne = un identifiant technique interne permanent = un dossier et un historique uniques. Comptes, adhésions, inscriptions, familles, mandats, activités et permissions sont distincts.
- Le NIN personnel vérifié est la référence prioritaire de rapprochement lorsque disponible et que sa collecte et son traitement sont juridiquement autorisés et nécessaires. Il ne remplace pas l'identifiant interne, ni la preuve d'identité, ni l'authentification.
- Le NIN est propre à la personne, y compris l'enfant ; le NIN du représentant légal est distinct. Le NIN ne prouve pas la représentation.
- Moteur commun à toutes les éditions et aux inscriptions, familles, gouvernance, finance et recouvrement. Aucun paywall ni dépendance au serveur de licences.

## Identification et rapprochement
- Conserver le NIN comme chaîne de 18 chiffres, zéros initiaux inclus ; valider le format et les contrôles documentés sans assimiler format valide et authenticité.
- États absent, déclaré, en vérification, vérifié, contesté. Vérification humaine autorisée sur justificatif approprié ; aucun accès au registre national présumé.
- Contrainte d'unicité transactionnelle par installation/organisation sur l'empreinte d'identification. En cas de collision, traitement privé, récupération ou demande de rattachement, sans divulgation publique ni fusion automatique.
- Si NIN indisponible, refus de consentement lorsque celui-ci fonde le traitement, ou collecte non autorisée, utiliser un parcours adapté d'identification provisoire, de rapprochement et de régularisation, sauf exigence légale applicable. Nom, date de naissance, translittération et proximité du nom ne sont pas des preuves absolues. Contrôler les rapprochements transitifs, les conflits d'intérêts et les doublons concurrents.
- Plusieurs disciplines, groupes, paiements et adhésions historiques ne créent pas de nouvelle identité.
- À la majorité civile (19 ans révolus, art. 40 du Code civil), réexaminer la représentation liée à la minorité, régulariser l'identité le cas échéant, proposer l'accès individuel sans recréer la fiche. La responsabilité financière est distincte. Les mutations de famille sont soumises à validation humaine.

## Consentement et protection
- Lorsque le consentement est le fondement applicable : action explicite distincte, non précochée, finalité claire, texte versionné, date, auteur et preuve de consentement. Procédure de retrait, rectification et exercice des droits. Pour un enfant, appliquer le consentement du représentant légal ou la procédure prévue par la loi.
- L'organisation responsable du traitement doit qualifier nécessité, proportionnalité, base juridique, formalités ANPDP, durée de conservation et droits des personnes. Consentement et stockage local ne dispensent pas des autres obligations.
- Si la conservation du NIN est nécessaire et licite : chiffrement, index HMAC à clé secrète locale distincte, masquage, contrôle d'accès côté serveur, rotation et sauvegarde des clés, journalisation sans valeur brute. Aucune divulgation par erreurs, listes, journaux, exports ordinaires ou API publiques.
- Données, sauvegardes et traitements en Algérie. Aucun NIN ni empreinte transmise au serveur de licences ou centralisée entre organisations. La connexion fédérée future est distincte et soumise à une qualification spécifique.

## Critères de recette
1. Impossible de créer deux identités avec le même NIN par appels simultanés ; aucune fuite d'existence de dossier côté public.
2. Parent et enfants ont des NIN distincts ; mineur sans NIN suit un parcours provisoire.
3. Dossier existant réutilisé après réinscription, changement d'activité ou de famille, récupération et majorité.
4. Correspondances transitives et conflits d'intérêts pris en compte par activités et finance ; homonymes distincts ne sont pas fusionnés.
5. Consentement versionné, vérification d'identité et représentation distinguées ; droits et accès refusés lorsqu'ils ne sont pas autorisés.
6. NIN ni empreinte ne quittent l'instance ; stockage et sauvegarde privés ; rotation des clés et restauration testées.
7. Tests des éditions et profils, données fictives en recette, migrations additives, historique conservé. N3-01, N3-06 et N4-01 à consolider dans les PR concernées.

## Sources
- [Décret exécutif 23-316, art. 3–6, JO 60/2023](https://www.joradp.dz/FTP/JO-francais/2023/F2023060.pdf).
- [Loi 18-07, notamment art. 7–9 et formalités applicables](https://www.joradp.dz/FTP/JO-francais/2018/F2018034.pdf), [modifiée par la loi 25-11](https://www.joradp.dz/FTP/JO-FRANCAIS/2025/F2025048.pdf).
- [Code civil consolidé, art. 40](https://premier-ministre.gov.dz/fr/document/ordonnance-n0-75-58-portant-code-civil-modifiee-et-completee).

Références internes : [Fondation](../01-FONDATION.md), [SOCLE-001](SOCLE-001.md), [INSCRIPTION-001](INSCRIPTION-001.md), [FAMILLE-001](FAMILLE-001.md), [FINANCE-001](FINANCE-001.md), [SECURITE-001](SECURITE-001.md).
