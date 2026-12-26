# Qualification cPanel et VPS

La recette GitHub Actions exécute les deux paquets sous Node 22 avec MariaDB et Chromium. Le tableau ci-dessous sépare ces preuves des essais à mener sur les infrastructures réelles.

| Contrôle | Procédure et preuve à conserver | Situation du lot 0 |
| --- | --- | --- |
| H01 Runtime | Installer deux comptes ou applications distinctes, pointer Passenger vers chaque point d'entrée, vérifier HTTPS, `GET /health` et le redémarrage | Démarrage autonome en CI. Test Passenger/VPS à faire |
| H02 SQL | Utiliser deux comptes MariaDB limités à leur base. Tester connexion, refus croisés, UTC, transactions, migrations et restauration | MariaDB et isolement testés en recette. Paramètres et quotas de l'hébergeur à relever |
| H03 Stockage | Créer le répertoire propriétaire mode 0700, hors racine web et déploiement. Tester les accès, la persistance après redémarrage et les quotas | Préflight et absence d'exposition HTTP vérifiés localement. Pièces privées et quotas à qualifier |
| H04 Tâches | Vérifier Cron, environnement et absence de chevauchement sur un cas autorisé | Aucune tâche en arrière-plan requise au lot 0 |
| H05 Courriel et webhooks | Exercer la livraison, la preuve et l'idempotence avec des comptes de recette | Prestataires et flux hors lot 0 |
| H06 Secrets | Injecter les secrets indépendamment, contrôler fichiers, permissions, journaux et rotation | Mode et signature testés. Ancres et secrets réels à installer sur infrastructure autorisée |
| H07 Migration | Construire, installer et démarrer les deux paquets. Réexécuter après interruption puis vérifier la version | CI avec base vierge, état antérieur, journal et reprise de DDL. Test hébergeur à faire |
| H08 Restauration | Restaurer sur une base distincte, réinstaller le manifeste courant et vérifier les données, l'historique et l'export | Sauvegarde logique locale et export testés. Restauration des fichiers privés et reprise sur hébergeur à faire |
| H09 Charge | Mesurer démarrage, mémoire, concurrence et taille des exports avec les quotas réels | Premières [mesures locales](mesures-ressources.md) ; aucune qualification de charge réelle |
| H10 Indépendance | Arrêter le serveur de licences après émission de recette et contrôler la continuité, les dates et la révocation locale | Démarrage et parcours indépendants testés en CI. Horizon opérationnel des mises à jour à formaliser |
| H11 Commercial | Tester une activation de production à partir d'une véritable émission et de preuves autorisées | Émission commerciale et qualification juridique hors lot 0 |
| H12 Sécurité | Tester TLS, provenance, proxy, contrôle des pairs, limitations, sessions et permissions du stockage | Refus côté serveur, limitations et contrôles applicatifs de recette testés. Audit ASVS complet et tests du réseau réel à faire |

Avant tout test réel, relever versions, mode Passenger, IP du proxy immédiat, port ou mode de démarrage imposé, TLS, droits, périmètre SQL et chemins. Démarrer derrière un proxy qui réécrit `X-Forwarded-For` à partir de l'adresse du client. Limiter l'accès direct au port Node, fixer `NASSIJ_PUBLIC_ORIGIN` sur l'origine HTTPS et ne déclarer dans `NASSIJ_TRUSTED_PROXY_IPS` que les adresses IP des pairs immédiats maîtrisés. Avec la variable absente, les en-têtes transmis ne participent pas à l'identification du client. Le limiteur par compte persiste dans MariaDB et reste efficace quand plusieurs clients arrivent via le même proxy. Enregistrer les redémarrages, le chemin des preuves et les résultats observés.
