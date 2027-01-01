# Notice d'installation de recette

**Cette notice décrit la recette.** Les clés et données de recette sont fictives. Le paquet éditeur contient aussi la notice `DEPLOIEMENT-AGT.md` pour le pré-lancement public de la vitrine lorsque ce déploiement est autorisé. La mise en service commerciale reste fermée.

| Paquet | Contenu | Destination |
| --- | --- | --- |
| `NASSIJ-License-Server.zip` | serveur de licences et portail | cPanel `connect-gm.com/nassij` |
| `NASSIJ-cPanel.zip` | instance d'une association | hébergement mutualisé cPanel, à la racine d'un domaine ou sous-domaine |
| `NASSIJ-VPS.tar.gz` | même instance | VPS Linux avec nginx et systemd |

La CI ordinaire reconstruit les trois distributions deux fois à partir des mêmes sources, vérifie leurs sommes SHA-256, leur identité octet pour octet, le commit, les fichiers essentiels et l’absence de l’autre application ou de dépendances installées dans les archives. Cette recette technique ne remplace pas la qualification sur les hébergements réels ni la signature commerciale.

Le programme et le lanceur sont compilés et minifiés. Les migrations, les ressources graphiques et les fichiers nécessaires au démarrage gardent leurs chemins. Les archives contrôlées excluent les sources TypeScript, les cartes de sources, les bases, les fichiers d’environnement et les clés privées. Le verrou npm fixe les dépendances d’exécution installées sur l’hébergement.

Chaque paquet contient `VERSION.txt` avec le commit d’origine et, pour une RC GitHub, le tag de recette. Vérifier les archives depuis leur dossier avec `sha256sum -c SHA256SUMS.txt`.

Le [workflow Distributions de recette](../../.github/workflows/distributions-recette.yml) s’exécute sur les tags de forme `vX.Y.Z-rc.N`. Il rejoue la CI complète sur le commit du tag puis produit les trois paquets et leurs empreintes. Le compte GitHub de publication récupère l’artefact `nassij-distributions-<tag>` depuis cette exécution et joint ses quatre fichiers à une préversion GitHub du même tag. Le tag de recette identifie la distribution publiée. Pour la consolidation v1.1.0, le [workflow dédié](../../.github/workflows/release-v1.1.0.yml) reconstruit les trois paquets depuis main, après la CI complète, et publie la préversion de qualification avec les empreintes. La version interne des paquets est 1.1.0. Le serveur de licences délivre les titres selon le catalogue publié : publier le paquet de l’instance en version 1.1.0 avant de délivrer les nouveaux titres de cette recette. Les anciennes versions et droits acquis restent inchangés.

Ordre à suivre : le serveur de licences, puis les instances.

## Ce qu'il faut sur chaque hébergement

- Node.js **22.24 ou plus** (branche 22) ou Node.js 24. Avec une version plus ancienne, l'application ne convient pas : demander à l'hébergeur.
- **MariaDB** (pas MySQL), une base dédiée en `utf8mb4` par application, avec un compte limité à cette base. La recette complète est faite en 11.4 ; en 10.6 et 10.11 seules les migrations ont été essayées.
- Pour une instance cPanel guidée, accès au gestionnaire de fichiers, au panneau Node.js et à la création des bases MariaDB. Le Terminal ou SSH sert aux procédures historiques ou au VPS.
- HTTPS avec un certificat valide.
- Pour chaque instance : son propre domaine ou sous-domaine public (par exemple `club1.connect-gm.com`). Une instance ne s'installe pas dans un sous-répertoire.

## 1. Serveur de licences sur connect-gm.com/nassij

1. Dans cPanel, créer la base MariaDB et son compte.
2. Dans « Setup Node.js App » : version 22.24+ ; **Application mode : Development** (en mode Production le serveur de recette refuse de démarrer) ; *Application root* `nassij-licences` (hors de `public_html`) ; *Application URL* `connect-gm.com/nassij` ; *Startup file* `app.cjs`.
3. Extraire `NASSIJ-License-Server.zip` dans `~/nassij-licences`, puis « Run NPM Install ».
4. Ouvrir le Terminal, activer l'environnement Node avec la commande `source …` affichée en haut de la page de l'application, puis :

```sh
cd ~/nassij-licences
node apps/licence-server/src/install.js prepare ~/nassij-licences-config/licences.env ~/nassij-licences-private https://connect-gm.com/nassij
```

   La commande génère sur votre serveur les clés de recette. Elle écrit la configuration et, à côté, `licence-recette-publique.json` : seul ce fichier public est à copier vers les instances.
5. Dans `licences.env`, renseigner `LICENCE_DB_HOST`, `LICENCE_DB_NAME`, `LICENCE_DB_USER`, `LICENCE_DB_PASSWORD` et retirer le `#` devant `LICENCE_TRUSTED_PROXY_IPS=127.0.0.1` (adresse observée avec Apache et Passenger en essai ; sans elle tous les visiteurs partagent les mêmes limites d'essais).
6. Migrer : `node --env-file=$HOME/nassij-licences-config/licences.env apps/licence-server/src/migrate.js`
7. Dans « Setup Node.js App », ajouter la variable `NASSIJ_ENV_FILE` avec le chemin **absolu** de `licences.env`, puis redémarrer.
8. Contrôler `https://connect-gm.com/nassij/health` : réponse `ready`.

### Compte éditeur et publication du paquet

La commande lit un objet JSON sur l'entrée standard. Choisir un mot de passe d'au moins 15 caractères propre à la recette.

```sh
E=$HOME/nassij-licences-config/licences.env
echo '{"action":"operator.create","email":"vous@exemple.dz","password":"…"}' | node --env-file=$E apps/licence-server/src/operate.js
```

Le secret affiché ne l'est qu'une fois : l'enregistrer dans une application d'authentification. L'espace éditeur est à `https://connect-gm.com/nassij/editeur`. Pour publier le paquet des instances (après l'avoir déposé sur le serveur) :

```sh
echo '{"action":"distribution.publish","file":"/chemin/absolu/NASSIJ-VPS.tar.gz","version":"1.1.0","offered":true,"operator":"recette"}' | node --env-file=$E apps/licence-server/src/operate.js
```

Publier le `.tar.gz` : le portail nomme toujours le téléchargement en `.tar.gz`. Un numéro de version ne se publie qu'une fois.

### Comptes d'essai et clés de licence

Sur `https://connect-gm.com/nassij`, inscrire une association fictive, activer la double authentification, commander l'offre Gratuit (ou Pro : la confirmer avec `{"action":"payment.confirm","orderId":"…","reference":"RECETTE-1","operator":"recette"}`), puis « Licences » → « Générer une clé ». Une licence vaut pour **un seul domaine** : prévoir un compte par instance essayée en parallèle. Les courriels ne sont pas nécessaires à la recette.

Donner à chaque compte d'essai un nom d'organisation et une référence d'enregistrement différents. Une demande gratuite qui reprend ceux d'un autre compte, ou qui suit une suspension ou une révocation, est mise à l'examen sans licence : l'accorder ou la refuser dans l'espace éditeur, ou avec `order.review-approve` / `order.review-refuse` (`orderId`, `reason`, `operator`). Les autres états (suspension, levée, révocation, réactivation) sont décrits dans [COM-LICENCE-001](../cdc/COM-LICENCE-001.md#états-dune-licence-et-changements).

## 2. Instance sur cPanel

### Installation guidée

1. Créer le sous-domaine HTTPS et une base MariaDB vide avec un utilisateur autorisé sur cette base.
2. Extraire `NASSIJ-cPanel.zip` hors de `public_html`. Dans le panneau Node.js, sélectionner Node 22.24 ou 24 et le mode **Development**. Choisir ce dossier, définir `app.cjs` comme fichier de démarrage et installer les dépendances avec le bouton du panneau.
3. Créer un dossier privé distinct en mode `0700`. Dans le panneau Node.js, renseigner `NASSIJ_INSTALL_HOME` avec son chemin absolu, `NASSIJ_PUBLIC_ORIGIN` avec l’adresse HTTPS exacte et `NASSIJ_MODE=recette`. Renseigner `NASSIJ_LICENCE_SERVER` avec l’adresse de l’éditeur de recette et `NASSIJ_LICENCE_PUBLIC_KEYS` avec le contenu JSON des clés publiques de recette. Si l’hébergeur fournit d’autres valeurs, préciser `NASSIJ_DB_HOST` et `NASSIJ_DB_PORT`.
4. Démarrer le service et ouvrir `/install`. Lire le code dans `acces-installation.txt` du dossier privé. Valider MariaDB et, si disponible, le relais SMTP de test, puis redémarrer depuis le panneau. Reprendre `/install` pour saisir la clé unique de recette, sélectionner un profil fictif, renseigner l’identité fictive et créer l’administrateur avec MFA.
5. Vérifier `/health`, puis les parcours FR/AR. Pour les tâches planifiées, la maintenance et le retour de service, suivre le [guide d’installation et de mise à jour](https://github.com/neo-rakk/NASSIJ/blob/main/docs/architecture/installation.md).

### Installation historique avec fichier d’environnement

1. Créer la base MariaDB et son compte, et le sous-domaine avec son certificat.
2. « Setup Node.js App » : version 22.24+, mode **Development**, *Application root* `nassij`, *Application URL* le sous-domaine, *Startup file* `app.cjs`.
3. Extraire `NASSIJ-cPanel.zip` dans `~/nassij`, « Run NPM Install », copier `licence-recette-publique.json` dans votre dossier personnel.
4. Dans le Terminal, environnement Node activé :

```sh
cd ~/nassij
node apps/nassij/src/install.js prepare ~/nassij-config/nassij.env ~/nassij-private https://club1.connect-gm.com ~/licence-recette-publique.json https://connect-gm.com/nassij
```

5. Renseigner la base dans `nassij.env` et retirer le `#` devant `NASSIJ_TRUSTED_PROXY_IPS=127.0.0.1`.
6. Migrer, charger les profils fictifs et contrôler :

```sh
export NASSIJ_ENV_FILE=$HOME/nassij-config/nassij.env
node --env-file=$NASSIJ_ENV_FILE apps/nassij/src/migrate.js
node apps/nassij/src/install.js recette-profiles
node apps/nassij/src/install.js check
```

7. Ajouter la variable `NASSIJ_ENV_FILE` (chemin absolu) dans « Setup Node.js App », redémarrer, contrôler `/health`.
8. Suivre « Mise en service d'une instance » ci-dessous.
9. Ajouter la tâche cron de `deploy/crontab.txt`, avec les chemins absolus de l’application, du fichier d’environnement historique et de Node.

Pour exercer l’installateur VPS livré par l’archive, utiliser une machine jetable Debian/Ubuntu disposant de systemd, nginx et MariaDB local. Vérifier l’empreinte du paquet avant extraction. Générer un certificat de recette pour un domaine `.test` et fournir le fichier public `licence-recette-publique.json` de l’éditeur de recette. Appeler `sudo bash install-vps.sh check DOMAINE CERTIFICAT CLE_TLS --recette CLES_PUBLIQUES`, puis la même commande avec `install`. Le mandataire de recette écoute sur la boucle locale et l’assistant de clé pointe vers l’éditeur de recette en boucle locale sur le port 3001. Après la préparation MariaDB, vérifier le redémarrage sous systemd et la reprise via `/install`. La procédure [VPS guidée](https://github.com/neo-rakk/NASSIJ/blob/main/docs/architecture/installation.md#installation-guid%C3%A9e-sur-un-vps-neuf) décrit les paramètres de production.

## 3. Instance sur VPS

En root, après avoir installé Node.js (`/usr/bin/node`), MariaDB, nginx et un certificat :

```sh
useradd --system --create-home --home-dir /srv/nassij nassij
mkdir /srv/nassij/app && tar -xzf NASSIJ-VPS.tar.gz -C /srv/nassij/app
cp licence-recette-publique.json /srv/nassij/
chown -R nassij:nassij /srv/nassij
cd /srv/nassij/app && sudo -u nassij npm ci --omit=dev
sudo -u nassij node apps/nassij/src/install.js prepare /srv/nassij/nassij.env /srv/nassij/private https://vps.exemple.dz /srv/nassij/licence-recette-publique.json https://connect-gm.com/nassij
```

Renseigner la base dans `/srv/nassij/nassij.env`, retirer le `#` devant `NASSIJ_TRUSTED_PROXY_IPS`, puis :

```sh
export NASSIJ_ENV_FILE=/srv/nassij/nassij.env
sudo -u nassij node --env-file=$NASSIJ_ENV_FILE apps/nassij/src/migrate.js
sudo -u nassij env NASSIJ_ENV_FILE=$NASSIJ_ENV_FILE node apps/nassij/src/install.js recette-profiles
sudo -u nassij env NASSIJ_ENV_FILE=$NASSIJ_ENV_FILE node apps/nassij/src/install.js check
cp deploy/nassij.service /etc/systemd/system/ && systemctl enable --now nassij
cp deploy/nginx.conf /etc/nginx/sites-available/nassij
```

Remplacer `exemple.dz` et les chemins des certificats dans le site nginx, l'activer (`ln -s` vers `sites-enabled`), `nginx -t`, recharger.

## Mise en service d'une instance

Les commandes se lancent depuis le dossier de l'application, avec `E` désignant le fichier de configuration (sur VPS, préfixer par `sudo -u nassij`). L'application doit déjà répondre en HTTPS : le serveur de licences interroge le domaine pour le vérifier.

1. **Activer le domaine.** La clé se saisit sans rester dans l'historique :

```sh
read -rs CLE; printf %s "$CLE" | node --env-file=$E apps/nassij/src/licence.js activate; unset CLE
```

   Copier la valeur de `lease` de la réponse.
2. **Assistant.** Ouvrir le domaine. Le secret d'installation est `NASSIJ_SETUP_SECRET` dans la configuration ; coller la valeur `lease` dans « Licence signée » ; choisir un profil (versions fictives) et créer le compte administrateur.
3. **Second facteur de l'administrateur**, obligatoire avant la première connexion :

```sh
echo '{"mode":"operate","operatorEvidence":"RECETTE","command":{"action":"technical.enrol","email":"adresse-de-l-administrateur","reference":"RECETTE"}}' | node --env-file=$E apps/nassij/src/identity/operate.js
```

   Saisir le code `invitation` obtenu dans « Activer une invitation » sur la page de connexion, ajouter la clé affichée à l'application d'authentification et choisir le mot de passe.

## Contrôler un paquet signé

Depuis le portail, télécharger le paquet et son manifeste, puis :

```sh
node --env-file=$E apps/nassij/src/licence.js verify-package paquet.tar.gz paquet.manifeste
```

La commande affiche l'empreinte signée ; un fichier modifié donne `PACKAGE_ALTERED`.

## Sauvegarder et restaurer

Phrase secrète d'au moins 15 caractères, conservée à part avec la configuration (qui contient les clés).

```sh
read -rs NASSIJ_BACKUP_PASSPHRASE; export NASSIJ_BACKUP_PASSPHRASE
node --env-file=$E apps/nassij/src/backup.js save ~/nassij-AAAA-MM-JJ.nsb
```

Restaurer : base **vide**, **même version** de l'application, même configuration (seul le nom de la base change), puis `backup.js restore <fichier>`. Serveur de licences : `apps/licence-server/src/backup.js` avec `LICENCE_BACKUP_PASSPHRASE`.

La clé d'instance et l'activation ne sont pas dans la sauvegarde. Sur un autre serveur ou un autre domaine : libérer (`licence.js release`, ou depuis le portail) puis activer de nouveau.

## Mettre à jour

1. Contrôler le paquet (`verify-package`), puis sauvegarder avec la version **en place**.
2. Arrêter l'application. Extraire la nouvelle version dans un **nouveau** dossier et installer ses dépendances.
3. Depuis le nouveau dossier : `migrate.js`, puis `install.js check`.
4. Pointer le service ou l'application cPanel sur ce dossier, redémarrer, contrôler `/health`.

Retour en arrière : les migrations ne se défont pas. Restaurer la sauvegarde de l'étape 1 dans une base vide avec l'ancienne version.

## Ce qui a été essayé, et ce qui reste à essayer chez vous

Essayé en laboratoire avec les paquets : Apache 2.4 et Passenger 6 (serveur dans `/nassij`, instance), nginx (instance), MariaDB 11.4, activation par domaine, assistant, signature, sauvegarde et restauration, mise à jour depuis une version antérieure et retour. Les certificats et les domaines y étaient fictifs.

Non essayé : votre cPanel (CloudLinux), un vrai VPS et son unité systemd, les courriels, les certificats publics. À relever chez vous : versions de Node et de MariaDB, adresse du mandataire, arrêt des applications inactives, mémoire consommée.
