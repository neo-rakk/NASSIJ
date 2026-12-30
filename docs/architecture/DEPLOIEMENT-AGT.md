# NASSIJ — Pré-lancement de nassij.org par AGT

Le paquet `NASSIJ-License-Server.zip` s’installe côté éditeur. Il livre la vitrine FR/AR et sa préinscription. Les comptes, commandes, paiements et délivrances commerciales restent fermés tant que P2 et P3 ne sont pas finalisés et que leur mise en service n’est pas autorisée. Les installateurs des associations et clubs sont distribués séparément.

AGT mène l’opération après validation de Ghemri M. Relever le commit dans `VERSION.txt` et vérifier l’empreinte reçue avec `sha256sum -c SHA256SUMS.txt` avant extraction.

## Prérequis et configuration

- Linux/cPanel avec Node.js **22.24 ou ultérieur sur la branche 22**, ou Node.js **24**, accès Terminal et Passenger ou mandataire HTTPS. Utiliser le Node sélectionné par cPanel aussi dans le Terminal. Le test CI utilise Node 22.24 et MariaDB 11.4.
- MariaDB est requise au démarrage dans les deux modes. Créer une base éditeur dédiée en `utf8mb4` et un utilisateur aux droits limités à cette base, avec les droits DDL nécessaires aux migrations. SQLite conserve les préinscriptions. Les bases MariaDB de recette et de production doivent être distinctes. Une base déjà utilisée avec un autre mode sera refusée.
- Créer une racine Node privée hors de `public_html`, par exemple `~/nassij-editeur`, avec `app.cjs` comme fichier d’entrée. Activer dans le Terminal l’environnement Node affiché par cPanel. Extraire l’archive et exécuter `npm ci --omit=dev` dans cette racine. Les dépendances déclarées sont installées pour le système cible à partir du lockfile.
- Conserver la configuration dans un fichier possédé par le compte d’exécution, en mode `0600`, hors de la racine Node et de `public_html`. Dans cPanel, fournir son chemin absolu avec `NASSIJ_ENV_FILE`. Les exemples ci-dessous contiennent des valeurs à remplacer sur le serveur.

```dotenv
LICENCE_MODE=production
LICENCE_ORIGIN=https://nassij.org
LICENCE_DB_HOST=127.0.0.1
LICENCE_DB_PORT=3306
LICENCE_DB_NAME=BASE_EDITEUR
LICENCE_DB_USER=COMPTE_EDITEUR
LICENCE_DB_PASSWORD=VALEUR_A_RENSEIGNER_SUR_LE_SERVEUR
LICENCE_PREINSCRIPTION_DIR=/chemin/prive/vers/nassij-preinscription
LICENCE_MAIL_COMMAND=/usr/sbin/sendmail
```

- Adapter l’adresse MariaDB au cPanel. Renseigner `LICENCE_TRUSTED_PROXY_IPS` uniquement avec l’adresse observée du mandataire immédiat lorsqu’il fournit l’adresse des visiteurs. Sans ce réglage, des visiteurs vus derrière le même mandataire peuvent partager une limite. Configurer le mandataire pour réécrire les en-têtes transférés venant des clients. Passenger fournit `PORT`. Pour un service Node manuel derrière un mandataire, conserver l’écoute en boucle locale et configurer `LICENCE_PORT`.
- Préparer la MariaDB avant le démarrage depuis la racine extraite avec `node --env-file=/chemin/absolu/nassij-editeur.env apps/licence-server/src/migrate.js`. Utiliser la même configuration pour lancer `app.cjs`.
- Pour répéter la bascule sur un environnement isolé, reproduire ce mode `production` avec une origine HTTPS de recette, une MariaDB jetable, un SQLite fictif et un sendmail collecteur. Le mode applicatif `recette` du portail est réservé aux essais d’émission de licences sur boucle locale et requiert les clés générées sur place. Consulter la notice de recette incluse dans le ZIP pour ce second usage.

## Réutilisation du registre et sauvegarde

1. Relever les chemins utilisés par le PHP actuel, sa configuration de routage et le propriétaire des fichiers. Confirmer les tables `preinscriptions` et `rate_limits`. Pointer le nouveau serveur vers **le même répertoire privé**. Il doit appartenir au compte exécutant Node, être en mode `0700` et se trouver hors de la racine Node et de `public_html`.
2. Conserver `preinscriptions.sqlite` et `.hmac_secret` à leurs emplacements, protégés en mode `0600`. Prévoir l’accès privé aux fichiers SQLite WAL/SHM. Le démarrage ajoute la table de suivi `preinscription_notice` et conserve les identifiants existants.
3. Réserver une fenêtre de bascule. Suspendre les soumissions PHP puis prendre un instantané cohérent avec la commande SQLite `.backup`, vers un dossier privé protégé. Exemple hors de tout répertoire web, avec les chemins du serveur adaptés.

```sh
umask 077
sqlite3 /chemin/prive/nassij-preinscription/preinscriptions.sqlite \
  ".backup '/chemin/prive/sauvegardes/preinscriptions-avant-bascule.sqlite'"
sqlite3 /chemin/prive/sauvegardes/preinscriptions-avant-bascule.sqlite \
  'PRAGMA quick_check; SELECT count(*), max(id) FROM preinscriptions;'
```

4. Noter les résultats et l’heure de l’instantané. Conserver les éléments permettant de relancer le PHP, avec leurs permissions. Utiliser la base active pour la bascule et conserver l’instantané comme sauvegarde.

## Routage HTTPS, mail et contrôles

1. Configurer le certificat de `nassij.org` et la redirection HTTP vers le domaine HTTPS canonique. Acheminer `/`, les pages publiques, `/ui/`, `/health` et `POST /preinscription` vers Node. Conserver l’en-tête `Origin` et le corps des requêtes. Fermer l’écriture de l’ancien `/api/preinscription.php` tant que Node reçoit les soumissions. Les répertoires privés et fichiers de configuration doivent rester inaccessibles par HTTP.
2. Vérifier que le compte cPanel peut exécuter le programme sendmail indiqué, avec les options `-t -i -f noreply@nassij.org`. Contrôler que l’hébergeur accepte cet expéditeur et que la boîte `contact@nassij.org` reçoit puis transfère les avis vers Gmail. La redirection est gérée par la messagerie existante. Le statut SQLite `accepted` indique seulement l’acceptation par sendmail.
3. Sur la cible préparée, vérifier la réponse `ready` de `/health`, les deux langues, le RTL, les logos, les images et les interactions à 375 et 1440 px. Vérifier que la connexion commerciale est fermée. Confirmer qu’une demande avec origine étrangère est refusée et qu’une demande sans consentement n’est pas stockée.
4. Tester en recette une ancienne adresse fictive, une nouvelle adresse autorisée et un doublon. Attendre un seul avis pour la nouvelle demande, puis vérifier séparément le parcours boîte de contact → Gmail lors de la bascule autorisée. Comparer le nombre de lignes et le dernier identifiant au point de départ. Surveiller les réponses HTTP et les états `failed` et `uncertain`, sans publier de coordonnées. Rechercher dans la messagerie les remises incertaines avant toute nouvelle tentative.

## Retour arrière sans perte

1. Suspendre les soumissions Node et arrêter proprement l’application. Faire un nouvel instantané cohérent de la **base courante**, avec contrôle d’intégrité, nombre de lignes et dernier identifiant.
2. Rétablir le routage et le formulaire PHP en les pointant vers **cette même base courante** et sa clé existante. Réactiver un seul chemin d’écriture. Les demandes recueillies après la bascule restent présentes. Réserver la sauvegarde antérieure à un incident de corruption et réconcilier toute inscription postérieure avant de la restaurer.
3. Contrôler le routage et la continuité des inscriptions. Réconcilier les avis en file ou incertains avec les journaux sendmail et la boîte de contact pour éviter une perte d’avis ou un doublon. Consigner l’heure du retour et les vérifications effectuées sans exporter de données personnelles dans le compte rendu.
