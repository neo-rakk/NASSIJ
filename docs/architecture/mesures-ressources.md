# Mesures de ressources

26 décembre 2026, branche `socle/editions-activation`. Données fictives. **Ces mesures ne qualifient aucun hébergement** : elles ont été prises sur un conteneur de développement, pas sur cPanel.

## Conditions

Paquets construits (`dist/releases`, `npm ci --omit=dev`), Node 22.24.0, processus serveur fixé sur un seul cœur (`taskset`), machine de 4 cœurs et 16 Go sans plafond de mémoire, MariaDB dans un conteneur séparé avec sa configuration par défaut, requêtes locales sans TLS ni proxy. Base presque vide : une instance installée, aucun adhérent. Reproduction : `npm run build`, `npm ci --omit=dev` dans chaque paquet, puis `node --experimental-strip-types scripts/measure-resources.ts`.

## Résultats

| Mesure | NASSIJ | Serveur de licences |
| --- | --- | --- |
| Paquet avec dépendances | 25 Mo | 24 Mo |
| Migration sur base vide | 0,5 s | 0,3 s |
| Démarrage jusqu'à `/health` | 0,4 s | 0,4 s |
| Mémoire au repos | 92 Mo | 86 Mo |
| Mémoire maximale observée | 209 Mo | non mesurée sous charge |

| Page | Requêtes simultanées | Requêtes par seconde | Médiane | 95e centile | Échecs |
| --- | --- | --- | --- | --- | --- |
| Accueil | 1 / 10 / 50 | 978 / 6 113 / 7 795 | 1 / 1 / 5 ms | 2 / 4 / 11 ms | 0 |
| Espace connecté | 1 / 10 / 50 | 304 / 1 564 / 1 810 | 3 / 6 / 27 ms | 4 / 11 / 35 ms | 0 |

Chaque palier dure 10 secondes. Une connexion prend environ 0,22 s (hachage volontairement coûteux). Sauvegarde logique de la base (73 tables, 95 Ko) : 0,2 s ; restauration sur une base distincte : 0,4 s, nombre de tables vérifié. MariaDB occupait 405 Mo avec sa configuration par défaut.

## Défaut trouvé et corrigé

À 50 requêtes simultanées, une part importante des réponses échouait en erreur interne : la file d'attente des connexions à la base (24) débordait. Elle passe à 200 et un débordement répond désormais 503 avec `Retry-After`.

Remesuré le même jour après les fusions des lots (83 tables) : 97 Mo au repos, 211 Mo au maximum, aucun échec ; les autres ordres de grandeur sont inchangés.

## Après la refonte des interfaces

27 décembre 2026, main `744aef7` et habillage des espaces familles, mêmes conditions et même script. 98 Mo au repos (216 Mo après charge, 217 Mo au maximum), démarrage 0,5 s, paquet de 26 Mo, aucun échec.

| Page | Requêtes simultanées | Requêtes par seconde | Médiane | 95e centile |
| --- | --- | --- | --- | --- |
| Accueil | 1 / 10 / 50 | 721 / 4 392 / 5 230 | 1 / 2 / 9 ms | 2 / 5 / 15 ms |
| Espace connecté | 1 / 10 / 50 | 330 / 1 417 / 1 430 | 3 / 7 / 35 ms | 5 / 11 / 40 ms |

L'écart avec les chiffres ci-dessus vient de deux campagnes distinctes sur des pages devenues plus riches ; il n'a pas été isolé page par page.

## Hébergement gratuit Hostarts

Lu le 26 décembre 2026 sur [la page de l'offre](https://hostarts.dz/hebergement-web-non-profit-association) : réservée aux associations enregistrées en Algérie, 1 cœur, 1 Go de RAM, 10 Go SSD (la foire aux questions de la même page dit 5 Go), bases MySQL annoncées illimitées, TLS et sauvegardes quotidiennes. La page **ne mentionne ni Node.js, ni cPanel pour cette offre, ni SSH, ni tâches planifiées**, et cite « 50 processus PHP ».

La mémoire et le disque mesurés tiendraient dans ces limites, mais la prise en charge de Node.js n'est pas établie. **NASSIJ ne doit pas être annoncé compatible avec cette offre** avant une réponse écrite de l'hébergeur et un essai réel.

## Non mesuré

Passenger et cPanel, plafond mémoire réel, MariaDB partagé, TLS et proxy, volume d'une vraie association (adhérents, écritures, pièces), taille des exports, sauvegarde et restauration des fichiers privés, endurance.
