# Suivi des cases de l’issue #78 sur preuves (2 janvier 2027)

Une case n’est cochée que si tous ses critères logiciels ont un test dans la CI. Aucune qualification réelle (#86) n’est cochée ni présumée. Les cases non citées ici restent ouvertes : leurs critères n’ont pas été vérifiés un par un.

## Cochées

| Case | Preuves |
|---|---|
| B — SlickPay éditeur | `tests/integration/commercial-states.test.ts` : facture unique sous appels concurrents, montants et références discordants mis en examen, double rapprochement concurrent, une seule délivrance, renouvellement, refus réessayable, issue inconnue. Fournisseur simulé ; compte et sandbox réels : #86 Q03. |
| E — Mise à jour guidée | `tests/integration/update-candidate.test.ts` : archives compilées cPanel et VPS, point de sauvegarde, copie isolée, migrations, données et licence conservées, redémarrage, retour puis bascule. Hébergeur réel : #86. |
| I — Détection des dénominations CSA | `apps/licence-server/src/standing.ts` (catalogue `csa-name-v1`, contrôle serveur, normalisation) ; variantes FR/AR et faux positifs dans `commercial-states.test.ts`. |

## Écarts logiciels constatés

| Case | Ce qui manque |
|---|---|
| E — Publication et notification | Publication signée et droits de distribution testés ; aucune notification d’actualisation aux responsables dans l’instance. |
| SMTP — assistant | Pas d’adresse de réponse, pas de préremplissage du port, pas d’aide cPanel/VPS. |
| SMTP — transport | Pas de courriel de test envoyé à une adresse saisie par l’installateur. |
| SMTP — configuration après installation | Pas de centre de configuration (modifier, tester, désactiver) ni d’indication au tableau de bord. |
| SMTP — recettes | Ne couvrent pas les fonctions absentes ci-dessus. |
| H — Paiements métier SlickPay (ED-037) | Reporté en V1.2 ; rien dans l’application installée. |
