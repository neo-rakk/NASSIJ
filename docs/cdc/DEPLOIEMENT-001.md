# DEPLOIEMENT-001 — Cible mutualisé, VPS et serveur propre

Spécification de compatibilité fixée, essais réels non effectués : aucun code/app/hébergeur acquis. Références : [cPanel Application Manager](https://docs.cpanel.net/cpanel/software/application-manager/), [cPanel Cron Jobs](https://docs.cpanel.net/cpanel/advanced/cron-jobs/). Le fournisseur peut désactiver ces interfaces.

## Contrat technique de base
- Deux applications autonomes Node.js, HTTP(S), monolithe modulaire par application, API et contrats communs versionnés ; runtime Node.js 22 comme minimum de recette initial envisagé (support confirmé par documentation cPanel actuelle), versions encore maintenues à la livraison ; ne pas promettre toute version de cPanel.
- Base transactionnelle relationnelle MySQL/MariaDB avec InnoDB, versions maintenues et vérifiées ; unicité et contraintes, transactions, verrouillage, migrations. Choix du moteur SQL et version(s) exactes figés après démonstration de compatibilité ; pas d'émulation fragile ni de double branche métier. Aucune dépendance obligatoire à PostgreSQL spécifique, container, Redis, daemon root, WebSocket, worker permanent ou SaaS payant. Tâches asynchrones via file persistante en base et cron avec protection anti-chevauchement.
- Distribution préparée en CI : paquet reproductible et signé, build hors serveur si nécessaire, configuration locale séparée des sources, stockage persistant privé, variables d'environnement/secrets hors dépôt, scripts d'installation et migration à réaliser ultérieurement. HTTP derrière Passenger / Node.js Selector lorsque disponible ; VPS/serveur propre via service non privilégié et reverse proxy HTTPS, option conteneur non obligatoire.
- E-mail SMTP configurable, TLS, réception webhooks HTTPS, taille de fichiers et téléchargement compatibles quotas, backups chiffrés et restauration. Pas de données de carte ni de collecte centrale des dossiers. Portail de licences hébergement conforme D-023, capacité et résidence de données confirmées.
- Cible de qualification indicative initiale petite structure : 2 Go RAM et 10 Go stockage disponible par instance, à confirmer par charge réelle et politique pièces ; ce ne sont pas des minima certifiés ni une garantie. Sizing calculé sur charge, stockage, CPU, DB, mémoire et volume des pièces.

## Matrice de recette d'hébergement (non exécutée)
| Test | Attendu |
| --- | --- |
| H01 runtime/Passenger | Démarrage sans root, HTTPS, redémarrage et gestion process |
| H02 base | Transactions, contraintes, Unicode AR/FR, restauration, accès DB |
| H03 stockage | Pièces privées, permissions, quotas et limite d'upload, persistance après redéploiement |
| H04 cron | Tâches écrites et relancées sans concurrence ni doublon |
| H05 mail/webhook | Livraison SMTP et retour vérifié côté serveur, paiement idempotent |
| H06 secrets | Clés privées protégées, aucun secret exposé, rotation |
| H07 paquet/migration | Installation vierge, mise à jour, sauvegarde préalable, scénario échec |
| H08 sauvegarde/export | Restauration complète sur autre environnement, contrôle intégrité |
| H09 charge | Concurrence multi-profils, RAM/CPU/temps de réponse mesurés, pas d'échec silencieux |
| H10 panne centrale | Instance locale valide continue, renouvellement après retour |
| H11 commercial | Commande, confirmation, licence, paquet, activation, environnement indépendant |
| H12 sécurité | Permissions négatives, TLS, protection fichiers, journalisation et tests ASVS |
 
Qualifier cPanel et VPS avant commercialisation, ne vendre que les configurations testées. L'hébergeur cPanel à sélectionner plus tard doit fournir les capacités requises et les justificatifs de localisation. La recette doit être réalisée sur environnement réel autorisé, avec application ou paquet de qualification après autorisation du passage au code.

## Consolidation du lot 0

Le plan [H01–H12](../architecture/qualification-hebergement.md) distingue les preuves locales et CI des essais encore requis sur cPanel/VPS réel.

## Exigence H13 — Territorialité exclusive Algérie (décision du porteur 26/12/2026)

Toutes les installations exploitées en production, y compris le serveur commercial de licences, sont limitées aux infrastructures situées physiquement en Algérie, quel que soit le mode contractuel. Avant activation commerciale réelle : recueillir justificatif contractuel de localisation du centre de données, cartographie stockage/traitement, prestataires et sous-traitants, réplication/sauvegardes/journaux et support ; contrôler changements d'hébergeur. Pas de preuve simpliste par géolocalisation IP ou nom de domaine. La recette fictive isolée (aucune donnée réelle) ne qualifie pas un hébergement de production ; le dépôt de code et la CI ne doivent contenir aucune donnée utilisateur réelle ni secret de production.

Test H13 : hébergeur cPanel algérien, VPS algérien, serveur propre local, restauration en Algérie, refus de qualification d'un hébergement dont la localisation ou la sauvegarde reste indéterminée/étrangère, contrôle des dépendances et flux sortants. Aucun dispositif de surveillance invasive ou blocage sur IP seule. Respecter le cycle de licence et les droits légitimes de lecture/export ; procédure de régularisation contractuelle. Voir [COMMERCIAL-002](COMMERCIAL-002.md) et [SECURITE-001](SECURITE-001.md). Preuve H13 ouverte, pas de qualification ni test déclaré réalisé par cette décision.

### Hébergement candidat — HOSTARTS Non Lucratif (26 décembre 2026)

Signalé par le porteur, à étudier sans engagement ni exclusivité. [Offre associations](https://hostarts.dz/hebergement-web-non-profit-association#demande-eligibilite) : annonce hébergement à Alger, 0 DZD pour organismes éligibles, 10 Go SSD, 1 cœur CPU / 1 Go RAM LVE, bases et email, sauvegardes quotidiennes et domaine .dz/.asso.dz sous conditions. L'offre affiche 50 processus PHP ; ce chiffre ne prouve ni disponibilité de Node.js/Passenger ni capacité Node. L'éligibilité CSA, les extensions de capacité à tarif réduit signalées par le porteur (devis à confirmer), les quotas exacts et la localisation des sauvegardes restent à vérifier.

La pile actuelle (ADR-001, package.json) requiert Node compatible avec `^22.24.0 || ^24.0.0`, Fastify, SQL transactionnel MariaDB 11.4 de référence (autre version/moteur à qualifier), stockage privé persistant, cron et proxy configurables. Demander confirmation écrite de Node.js Application Manager/Passenger, commandes npm et migrations SQL, version DB et quotas CPU/RAM/I/O/processus/inodes, cron, SSL/proxy, SMTP local, sauvegardes/restauration et conditions d'usage application associative. L'installation client n'a pas besoin du serveur de licences sur le même hébergement.

Cible d'optimisation à tester : paquet précompilé sans devDependencies, un processus local si compatible, traitements par lots, pagination et export streaming, pièces comprimées dans le respect de leur intégrité et quotas suivis, aucune dépendance obligatoire à une infrastructure externe. Mesurer H01–H13 sur compte réel autorisé avec données fictives et charge de référence (petit club, moyenne association, pics simultanés d'inscriptions), RAM/CPU, concurrence, stockage base/pièces et restauration. Définir les seuils et recommandations par résultats ; ne pas promettre une capacité d'adhérents ni une compatibilité de l'offre gratuite avant recette. Aucun compte ouvert, achat ou partenariat conclu.
