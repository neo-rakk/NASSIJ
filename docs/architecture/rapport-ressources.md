# Mesure des ressources

26 décembre 2026. Paquets construits par `npm run package`, dépendances de production seules, Node 22.24, MariaDB 11.4 locale, machine de recette à 4 cœurs et 16 Go, base neuve sans données. Ces chiffres ne valent pas pour un hébergement réel.

| Mesure | Instance | Serveur de licences |
| --- | --- | --- |
| Démarrage jusqu'à `/health` | 0,35 s | 0,30 s |
| Mémoire du processus au repos | 98 Mo | 90 Mo |
| Après 100 pages successives | 111 Mo | 95 Mo |
| Temps d'une page, médiane et 95e centile | 3 ms et 4 ms (`/`) | 1 ms et 2 ms (`/connexion`) |
| Base neuve | 89 tables, 3,3 Mo | 22 tables, 0,7 Mo |
| Archive | 0,4 Mo | 0,1 Mo |
| `node_modules` de production | 40 Mo | 40 Mo |

## Mots de passe

Chaque vérification de mot de passe prend environ 0,2 s et 32 Mo (scrypt). Node en exécute au plus quatre à la fois : 16 demandes simultanées ajoutent 128 Mo et se terminent en 0,8 s. Avec `UV_THREADPOOL_SIZE=2`, la pointe tombe à 64 Mo et l'attente augmente.

## Conséquences pour l'installation

- Prévoir au moins 512 Mo pour le processus de chaque application ; la pointe mesurée approche 250 Mo.
- Sur une offre plus limitée, définir `UV_THREADPOOL_SIZE=2` dans l'environnement du processus avant le démarrage de Node (variables de l'application cPanel, ou `Environment=` du service systemd), et non dans le fichier chargé par l'application.
- Aucune optimisation de code n'est justifiée par ces mesures. L'affaiblissement de scrypt n'est pas retenu.

## Non mesuré

Base remplie, pièces jointes volumineuses, sauvegarde d'une grande base, charge prolongée, hébergement réel cPanel ou VPS.
