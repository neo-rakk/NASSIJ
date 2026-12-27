# Registre de qualification V1

Le code et les essais automatiques démontrent la faisabilité sur des installations fictives. La V1 de production exige des preuves externes et une recette sur les deux cibles. Les références métier sont le [CDC directeur](../cdc/CDC-DIRECTEUR.md) et la [stratégie de tests](../../TEST-STRATEGY.md).

| Point | État observé | Preuve ou travail restant |
| --- | --- | --- |
| Éditions (#53) | Intégrées sur main par la PR #56. Vérification de la classe d’adhésion, des publics, de la signature et des permissions. | Recetter sur un bail réel de recette le transfert entre deux offres du même titulaire après libération. Renseigner les URL éditeur avant distribution. |
| Adhésions | Le moteur d’admission conserve l’historique et les contrôles du titulaire du dossier. Le renouvellement explicite réutilise ce moteur. | Confirmer les parcours cPanel/VPS et les paramètres réels applicables à l’organisation. |
| Gouvernance et identité (#4, #11) | Moteurs et scénarios intégrés, qualification réelle ouverte. | Avis métier sur profils et statuts, contrôle des preuves et des écrans de réexamen. Consentement et formalités NIN à qualifier. |
| Finances | Créances, écritures, paiements rapprochés et clôtures testés. | Plan comptable réel, fiscalité, états officiels et validation comptable. Ne pas ouvrir une qualification sur données fictives. |
| G3 — hébergement et exploitation | Paquets de recette et essais MariaDB/Chromium. | H01–H13 sur cPanel et VPS réellement autorisés, résidence Algérie, restauration et montée N-1, SMTP, scanner, mesures sous charge, recette multi-profils, sécurité et accessibilité. |
| G4 — vente | Fermée. | Qualifications juridiques, contractuelles, assurance des données, clés de production et paiement autorisé. |
| V1.1 (#47) | Regroupement V1/V1.1 dans main autorisé par le porteur ; release de qualification. | La qualification sur données fictives et les portes G3/G4 restent exigées avant production. Qualifier la collecte photo, la procédure de secours, la lecture et l’impression sur matériels réels. |

Autres travaux consignés dans la [feuille de route](../../ROADMAP.md) : import des activités, dépôt des pièces numérisées, prêts et entretien du matériel, rappels et livraison réelle des courriels, refonte de certains écrans et recette graphique FR/AR. Leur état ne se déduit pas des paquets de Claude ni d’une CI verte.
