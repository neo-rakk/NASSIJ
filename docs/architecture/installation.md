# Installation sur cPanel ou VPS

Procédure préparée et vérifiée en recette sur Linux avec MariaDB 11.4. Aucun essai sur un hébergement cPanel ou un VPS réel n'a été fait ([H01 à H12](qualification-hebergement.md) restent ouverts). Hébergement et données en Algérie uniquement.

## Paquets

`npm run package` produit dans `dist/packages/` les archives `nassij-<version>.tar.gz` et `nassij-licences-<version>.tar.gz`, identiques pour des sources identiques, et affiche leur empreinte SHA-256. Elles contiennent l’application compilée et minifiée, les migrations, le fichier d’entrée `app.cjs`, les modèles de `deploy/` et le verrou npm. Les dépendances s’installent depuis le panneau cPanel ou avec `npm ci --omit=dev`. Le dossier `dist/packages/distributions/` contient les trois paquets de recette (`NASSIJ-License-Server.zip`, `NASSIJ-VPS.tar.gz`, `NASSIJ-cPanel.zip`) avec leur [notice](recette-distributions.md). Le catalogue éditeur publie le manifeste signé des deux formats clients. Le client vérifie l’archive avec `licence.js verify-package`.

## Prérequis

Node.js 22.24 ou 24, une base MariaDB dédiée en `utf8mb4` avec un compte limité à elle, un domaine en HTTPS, un dossier privé hors de l'application et hors du site web.

## Préparer l'instance

Depuis le dossier de l'application, après extraction et `npm ci --omit=dev` :

```sh
node apps/nassij/src/install.js prepare ~/nassij/nassij.env ~/nassij/private https://votre-domaine.dz
```

La commande crée le fichier de configuration (mode `0600`) avec un identifiant d'installation et des secrets neufs, et le dossier privé (mode `0700`). Elle refuse d'écraser un fichier existant et d'écrire dans le dossier de l'application. Renseigner ensuite la base, puis :

```sh
export NASSIJ_ENV_FILE=~/nassij/nassij.env
node apps/nassij/src/install.js check
node --env-file="$NASSIJ_ENV_FILE" apps/nassij/src/migrate.js
node apps/nassij/src/install.js check
```

`check` écrit une ligne par contrôle (`OK`, `AVERTISSEMENT`, `ÉCHEC`) avec un code, sans aucune valeur de configuration, et sort en erreur s'il reste un échec. En production, l'ancre des licences et l'ancre des profils de l'éditeur sont nécessaires : tant qu'elles ne sont pas distribuées, les deux avertissements correspondants persistent et la mise en production n'est pas possible.

Sauvegarder le fichier de configuration à part de la base : il contient la clé des seconds facteurs.

Avec `NASSIJ_IDENTITY_KEY`, que la préparation renseigne, l'administrateur technique ne peut se connecter qu'après l'enrôlement de son second facteur (`technical.enrol`, voir [lot-1-identite](lot-1-identite.md)). L'activation du domaine exige que l'application réponde déjà en HTTPS.

## cPanel (« Setup Node.js App »)

1. Vérifier que l’hébergeur propose Node.js 22.24 ou 24, Passenger, MariaDB, les variables d’environnement et l’installation des dépendances depuis le panneau. Activer HTTPS sur le domaine de NASSIJ. [Application Manager](https://docs.cpanel.net/cpanel/software/application-manager/)
2. Extraire `NASSIJ-cPanel.zip` dans un dossier hors de `public_html`. Déclarer ce dossier comme racine de l’application et `app.cjs` comme fichier de démarrage. Lancer l’installation des dépendances npm depuis le panneau.
3. Dans le gestionnaire de fichiers, créer un dossier distinct du dossier de l’application et du dossier publié, avec permissions `0700`. Ajouter `NASSIJ_INSTALL_HOME` avec son chemin absolu et `NASSIJ_PUBLIC_ORIGIN` avec l’adresse HTTPS exacte du domaine, sans chemin ni barre finale. L’hôte MariaDB et le port sont `127.0.0.1` et `3306` par défaut. Renseigner `NASSIJ_DB_HOST` et `NASSIJ_DB_PORT` dans le panneau si l’hébergeur fournit d’autres valeurs.
4. Créer une base MariaDB vide et un utilisateur limité à cette base dans cPanel. Ouvrir `/install`, puis lire `acces-installation.txt` depuis le dossier privé. Saisir son code et les coordonnées MariaDB dans l’assistant FR/AR. Une reprise après interruption reconduit le plan existant. Pour préparer une autre base, utiliser une instance distincte ou la procédure de restauration.
5. À la confirmation, redémarrer l’application depuis le panneau et rouvrir `/install` pour la licence, le profil, l’organisation et l’administrateur. Sur Passenger, le fichier `tmp/restart.txt` peut être créé ou actualisé depuis le gestionnaire de fichiers si l’interface ne propose pas le bouton correspondant. [Redémarrage Passenger](https://docs.cpanel.net/knowledge-base/web-services/how-to-install-a-node.js-application/#restart-the-application)

6. À la dernière étape, scanner le QR avec une application d’authentification ou saisir la clé affichée dans celle-ci. Choisir le mot de passe de l’administrateur et saisir le code à six chiffres de l’application. À la première connexion, utiliser un nouveau code. En cas d’interruption, rouvrir `/install` et reprendre avec le code du dossier privé. Après validation du premier administrateur, cette reprise est fermée. Pour un compte déjà enrôlé, suivre [la procédure de récupération](lot-1-identite.md).

Conserver le dossier privé et son fichier `installation.json` avec les sauvegardes de configuration. L’environnement initial et les valeurs de base y sont enregistrés après validation. Une nouvelle copie vide du paquet peut relire ce dossier lors d’un redémarrage. Les documents et ancres de production de l’éditeur restent requis pour passer le contrôle initial en mode production.

Sur une installation déjà configurée, conserver `NASSIJ_ENV_FILE` et la procédure de préparation historique. Les deux modes d’entrée sont exclusifs. Renseigner `NASSIJ_TRUSTED_PROXY_IPS` après identification du mandataire immédiat.

### Tâches planifiées cPanel

Dans **Avancé → Tâches Cron**, créer les tâches avec le même compte d’hébergement que l’application Node.js. Le fichier `deploy/crontab.txt` du paquet donne les commandes pour les deux modes. Remplacer les chemins d’exemple par les chemins absolus du paquet, du binaire Node.js compatible indiqué par l’hébergeur et du dossier privé ou fichier de configuration. Saisir les cinq champs d’horaire séparément, puis la commande. L’interface doit être accessible dans le forfait d’hébergement. [Documentation cPanel des tâches Cron](https://docs.cpanel.net/cpanel/advanced/cron-jobs/)

- Programmer la vérification du bail à la minute 17 de chaque heure (`17 * * * *`). La commande renouvelle le bail au plus une fois par jour et retente une demande échouée au plus une fois par heure.
- Programmer la remise des avis toutes les dix minutes (`*/10 * * * *`) si le relais SMTP ou la commande d’envoi est configuré. Après avoir créé un avis de test, vérifier l’adresse d’expédition et sa réception. Une remise incertaine reste consultable dans NASSIJ et ne repart pas automatiquement.

En mode guidé, la commande utilise `NASSIJ_INSTALL_HOME` et les réglages du même fichier privé `installation.json` que l’application. Le modèle n’exige ni mot de passe dans la ligne cron, ni terminal, ni requête au site pour le réveiller. Pour une installation guidée préparée avant la prise en charge de Cron, renseigner aussi pour la tâche, si nécessaire, les chemins absolus des publications éditeur que l’hébergeur a fournis à l’application (`NASSIJ_TRUST_FILE`, `NASSIJ_REGULATORY_FILE` et, si publiée, `NASSIJ_CONTINUITY_FILE`). L’exécution sous Passenger et la réception réelle restent suivies dans [#86](https://github.com/neo-rakk/NASSIJ/issues/86).

Pour revenir à un paquet guidé antérieur à cette prise en charge, désactiver les nouvelles tâches. Si la préparation initiale a été effectuée avec le nouveau paquet, sauvegarder les fichiers privés, puis supprimer uniquement la propriété `services` à la racine de `installation.json` et d’`installation-en-cours.json` en conservant leurs permissions. Remettre les réglages de l’éditeur dans l’environnement du panneau avant le redémarrage. Les réglages MariaDB, d’identité et de courriel restent dans les fichiers privés.

## VPS ou serveur propre

### Installation guidée sur un VPS neuf

Ce parcours exige Debian ou Ubuntu avec systemd et nginx, Node.js 22.24 ou 24 installé pour le système, npm, OpenSSL, curl et MariaDB local avec accès administrateur par socket `/run/mysqld/mysqld.sock`. Le domaine doit pointer vers le VPS. Préparer son certificat HTTPS et sa clé privée ainsi que les publications de confiance et de profils remises par l’éditeur. La configuration nginx utilise les répertoires `sites-available` et `sites-enabled`. [Configuration HTTPS nginx](https://nginx.org/en/docs/http/configuring_https_servers.html)

1. Télécharger `NASSIJ-VPS.tar.gz` et son empreinte depuis le canal de confiance de l’éditeur. Comparer le résultat de `sha256sum NASSIJ-VPS.tar.gz` à l’empreinte fournie pour ce fichier, puis extraire l’archive dans un dossier réservé à l’opérateur. La vérification du manifeste signé fait l’objet de la procédure [de mise à jour](#mettre-à-jour-une-installation).
2. Depuis le dossier extrait, lancer la vérification puis l’installation. Remplacer les cinq valeurs d’exemple par le domaine et les chemins absolus des quatre fichiers. Le passage de `check` à `install` conserve les mêmes paramètres.

   ```sh
   sudo bash install-vps.sh check club.exemple.dz /etc/ssl/club/fullchain.pem /etc/ssl/club/privkey.pem /root/nassij-editeur/confiance.jwt /root/nassij-editeur/profils.jwt
   sudo bash install-vps.sh install club.exemple.dz /etc/ssl/club/fullchain.pem /etc/ssl/club/privkey.pem /root/nassij-editeur/confiance.jwt /root/nassij-editeur/profils.jwt
   ```

3. Ouvrir l’adresse FR ou AR affichée et saisir le code d’accès. L’installateur crée la base isolée et son compte. Le formulaire permet de tester et enregistrer le SMTP. Après la préparation, systemd relance l’application. Reprendre ensuite l’assistant pour saisir la clé de licence, l’identité et le profil, puis configurer le compte administrateur et son MFA.
4. Vérifier `/health` via HTTPS, la connexion de l’administrateur et la remise d’un avis fictif. En cas d’interruption avant la fin, relancer la même commande `install` avec le même paquet et les mêmes coordonnées. Le plan privé conserve la base et les identifiants. En cas d’erreur du service, consulter `sudo journalctl -u nassij.service`.

Le service s’exécute sous le compte dédié `nassij`, avec l’application et les fichiers de service en lecture seule. Nginx termine HTTPS, redirige HTTP et transmet l’adresse qu’il observe. Un VPS déjà installé conserve sa base, ses fichiers et son service. Pour la maintenance d’une installation historique avec un fichier d’environnement, continuer à utiliser `deploy/nassij.service` et `deploy/nginx.conf`. La qualification du VPS final reste suivie dans [#86](https://github.com/neo-rakk/NASSIJ/issues/86).

## Serveur de licences

Le serveur peut occuper un sous-répertoire : `LICENCE_ORIGIN=https://hote/nassij` préfixe liens, redirections, cookies et liens des courriels, et les requêtes sont acceptées avec ou sans le dossier. Sous cPanel, déclarer ce dossier comme « Application URL » ; les instances reçoivent la même adresse dans `NASSIJ_LICENCE_SERVER`. Changer d'adresse ensuite revient à changer ces deux réglages et à relancer l'activation. L'essai sur un cPanel réel reste à faire.

Le paquet de recette se configure comme décrit dans [l'exploitation](lot-0-exploitation.md) ; `LICENCE_TRUSTED_PROXY_IPS` déclare le mandataire immédiat. En recette il n'écoute que sur la boucle locale. Son mode production reste fermé : il ne sert que `/health`.

## Sauvegarder et restaurer

La base contient les données, les pièces déposées et les comptes. La sauvegarde n'utilise que la connexion de l'application : aucun outil du serveur de base de données n'est requis. Le fichier est compressé et chiffré (AES-256-GCM, clé dérivée d'une phrase secrète d'au moins 15 caractères), créé en `0600` sans écraser un fichier existant.

```sh
export NASSIJ_BACKUP_PASSPHRASE='phrase secrète conservée à part'
node --env-file="$NASSIJ_ENV_FILE" apps/nassij/src/backup.js save ~/sauvegardes/nassij-2026-12-26.nsb
```

Pour restaurer : préparer une base dédiée vide, installer **la même version** de l'application, renseigner la configuration d'origine (mêmes identifiant d'installation et clés), puis `backup.js restore <fichier>`. La restauration authentifie tout le fichier avant d'écrire, applique les migrations, remet les lignes dans une seule transaction et refuse une base déjà installée. Les sessions ouvertes et les liens à usage unique ne reviennent pas.

Sont à conserver à part, hors de la sauvegarde : le fichier de configuration (clés des seconds facteurs et des NIN) et la phrase secrète. La clé d'instance et l'activation du dossier privé ne sont pas copiées, pour qu'une sauvegarde restaurée ailleurs ne duplique pas une activation : sur un nouveau serveur, libérer le domaine puis activer à nouveau. Après une restauration, revalider les publications de l'éditeur les plus récentes avant réouverture.

Serveur de licences : mêmes commandes avec `apps/licence-server/src/backup.js` et `LICENCE_BACKUP_PASSPHRASE` ; sauvegarder à part ses clés et le dossier des distributions.

Planification : ajouter la commande à cron avec un nom de fichier daté, et copier le résultat hors du serveur, en Algérie.

### Point de reprise complet pour une mise à jour

Depuis la version en place, préparer le point de reprise avec `node apps/nassij/src/backup.js checkpoint`. Exécuter sous le compte de l’application avec ses variables de configuration. En mode guidé, le dossier transmis par `NASSIJ_INSTALL_HOME` permet de relire la configuration enregistrée. En mode historique, conserver l’option `--env-file`. Fournir la phrase de sauvegarde à l’aide de `NASSIJ_BACKUP_PASSPHRASE` et la conserver à part.

Le dossier indiqué par la commande contient deux fichiers chiffrés. `database.nsb` couvre la base, y compris les photos et pièces stockées dans MariaDB. `installation.nsb` contient la configuration utilisée, les fichiers privés et les preuves d’activation de l’instance, ainsi qu’une empreinte de `database.nsb`. Garder les deux fichiers et le marqueur de fin ensemble. La sauvegarde des distributions déjà téléchargées peut être effectuée séparément.

Vérifier avec `node apps/nassij/src/backup.js verify-checkpoint <dossier-absolu>`. Pour récupérer les fichiers, utiliser `unpack-checkpoint <dossier-absolu> <nouveau-dossier-absolu>` sous un parent privé. La commande refuse une destination existante. Restaurer `database.nsb` dans une base dédiée vide avec la version source. Préserver le même identifiant, les clés d’instance et de configuration, et le même domaine pour un retour sur le même hébergement.

Pour une bascule, effectuer la dernière capture après arrêt du service et de ses tâches planifiées. La récupération décrite ici prépare des données de reprise à part. La mise en service ou le retour de l’application restent des opérations distinctes.

## Courriels

Dans l’assistant, ouvrir **Courriels SMTP** pour renseigner l’hôte du relais, le port, l’identifiant, le mot de passe et l’adresse d’envoi. Sélectionner **TLS dès la connexion** ou **STARTTLS** selon les paramètres du prestataire. L’assistant vérifie la connexion chiffrée et l’authentification avant d’enregistrer ces réglages dans le dossier privé. Après installation, vérifier l’expéditeur en envoyant un avis à une adresse de test autorisée. [Contrôle de connexion du relais](https://nodemailer.com/smtp#verifying-the-configuration)

Pour une instance pilotée par fichier de configuration, renseigner `NASSIJ_SMTP_HOST`, `NASSIJ_SMTP_PORT`, `NASSIJ_SMTP_SECURITY` (`tls` ou `starttls`), `NASSIJ_SMTP_USER`, `NASSIJ_SMTP_PASSWORD` et `NASSIJ_SMTP_FROM`. En l’absence de SMTP, le chemin existant via `NASSIJ_MAIL_COMMAND` et `NASSIJ_MAIL_FROM` reste disponible. Sans relais ni commande d’envoi, les avis se consultent après connexion dans NASSIJ. Voir [Communication](lot-5-communication.md#courriel).

## Mettre à jour une installation

Lors du renouvellement du bail, l’instance envoie la version installée avec sa preuve d’activation. Le serveur de licences renvoie le manifeste de la version compatible disponible pour ce titre. La console technique affiche la version cible, les notes FR/AR et le prérequis MariaDB après contrôle de la signature. Une information non confirmée depuis 48 heures disparaît. Une notification ne déclenche aucun téléchargement ni changement de version.

Le bouton **Préparer l’archive** lance le contrôle préalable et le téléchargement depuis le serveur de licences. Choisir le format cPanel ou VPS selon l’installation. La préparation exige au moins 32 Mio de mémoire disponible et réserve 16 Mio d’espace libre en plus de la taille de l’archive. Le dossier privé `updates` reçoit le paquet et son manifeste après vérification de la taille et de l’empreinte signées. Après une interruption, relancer la même action. La préparation ne change ni la version active ni le schéma MariaDB.

Pour contrôler une migration à part, créer une base MariaDB dédiée vide dont le nom diffère de la base active. Dans un fichier JSON privé en mode `0600`, renseigner `host`, `port`, `database`, `user` et `password` pour la base de copie. Depuis la version source, reprendre la même configuration et la même phrase de sauvegarde que pour le point de reprise, puis lancer `node apps/nassij/src/update.js prepare <cpanel|vps> <point-de-reprise-absolu> <fichier-JSON-absolu>`.

La commande revalide l’archive, limite son extraction aux dossiers du programme et refuse les liens et chemins spéciaux. Elle restaure le point de reprise avec les migrations source, puis applique les migrations de l’archive à la copie. Relancer les mêmes paramètres après une interruption. Une base préexistante ou un plan différent est refusé. En cas de migration irrécupérable, préparer une autre base vide et garder la base initiale en service. Le résultat indique le dossier candidat et sa base pour le contrôle de la bascule.

### Bascule à froid d’une installation guidée

Le programme doit utiliser le fichier d’entrée `app.cjs` et le dossier de configuration `NASSIJ_INSTALL_HOME`. Connectez-vous à la console technique avec le compte administrateur protégé par MFA. Préparez l’archive correspondant à votre hébergement, puis ouvrez **Planifier ou lancer la mise à jour**. Créez une base MariaDB vide sur le même serveur et attribuez-lui un utilisateur autorisé sur cette base. Renseignez ces trois informations dans le formulaire. Choisissez une heure dans les 24 heures suivantes, en heure d’Algérie, ou laissez la date vide pour rendre la maintenance immédiatement disponible.

Sur le VPS installé avec `install-vps.sh`, systemd redémarre le programme à l’heure choisie. Sur cPanel, à partir de cette heure, arrêtez l’application Node.js dans le panneau, puis redémarrez-la. Attendez le résultat dans la console. Si le panneau signale que des processus de l’ancienne version tournent toujours, laissez-les se terminer avant de relancer. L’application vérifie de nouveau l’accès à la version et prépare la copie après l’arrêt, puis contrôle la santé du nouveau programme. Le résultat indique la version installée ou la reprise du service précédent. Une maintenance programmée peut être annulée avant le début de la préparation.

Pour la reprise technique, la sauvegarde de cette maintenance utilise la phrase générée dans le champ `passphrase` du fichier privé `update-recovery-key`. Conservez une copie de secours de cette phrase avec les autres informations de récupération, hors du dossier publié et séparée des fichiers chiffrés.

#### Dépannage par commande

Préparer l’archive dans la console et une base dédiée vide sur le même serveur MariaDB. Conserver les identifiants de la nouvelle base dans le fichier JSON privé décrit ci-dessus.

1. Arrêter le service depuis le panneau d’hébergement ou le gestionnaire systemd. Laisser finir les tâches planifiées démarrées. La commande refuse de commencer tant qu’un processus NASSIJ est encore actif.
2. Depuis le dossier du programme actuellement actif, avec la configuration du service et `NASSIJ_BACKUP_PASSPHRASE`, lancer `node apps/nassij/src/update.js queue <cpanel|vps> <fichier-JSON-absolu>`. Après une première bascule, `active-release.json` indique le dossier qui contient `app/`. La commande vérifie de nouveau l’accès au paquet, capture un point de reprise frais, restaure la copie, applique les migrations et installe les dépendances verrouillées. En cas d’interruption, relancer cette commande avant de redémarrer le service.
3. Redémarrer avec le même fichier d’entrée. Si la santé du programme candidat est confirmée, NASSIJ publie la nouvelle version et les tâches planifiées utilisent sa configuration. Une tentative échouée revient au programme et à la base précédents avant la réouverture des accès.

Le redémarrage du programme source avant la fin de la préparation annule la bascule en cours. Préparer une nouvelle base vide pour une tentative ultérieure. Après une bascule réussie et la reprise des saisies, un retour à l’ancienne base demande une reprise des nouvelles écritures. Ce retour tardif suit la procédure de restauration contrôlée.

### Mise à jour manuelle d’une installation historique

1. Télécharger l’archive et son manifeste signé depuis le portail. Vérifier le manifeste commun aux deux formats avec `node apps/nassij/src/licence.js verify-package <archive> <manifeste> <cpanel|vps>` en choisissant la plateforme de l’archive. En mode guidé, fournir `NASSIJ_INSTALL_HOME` à la commande. En mode historique, passer `--env-file="$NASSIJ_ENV_FILE"` après `node`. Pour un manifeste historique d’archive unique, omettre l’argument de plateforme.
2. Sauvegarder avec la version **en place** (`backup.js save`).
3. Arrêter l'application. Extraire la nouvelle version dans un nouveau dossier, sans écraser l'ancien, puis `npm ci --omit=dev`.
4. Depuis le nouveau dossier : `migrate.js`, puis `install.js check`.
5. Pointer le service ou l'application cPanel sur le nouveau dossier et redémarrer ; contrôler `GET /health`.

Retour en arrière : les migrations ne se défont pas. Créer une base vide, y restaurer la sauvegarde de l'étape 2 avec **l'ancienne** version, pointer la configuration sur cette base, puis redémarrer l'ancien dossier. Les saisies faites depuis la mise à jour sont perdues : décider du retour avant de rouvrir aux utilisateurs.

Mémoire et ressources à prévoir : [mesures](rapport-ressources.md).

## Non couvert par cette procédure

La mise à jour demande une confirmation dans la console ou une commande de dépannage. Mise à jour et restauration sur un hébergement réel : non essayées.
