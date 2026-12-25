# ADR-001 — Pile du lot 0

Node.js 22 LTS est la cible de qualification et Node.js 24 permet le développement local. TypeScript vérifie les frontières. npm fournit un verrou unique et une installation reproductible. Les deux processus démarrent depuis des points d'entrée distincts, avec leur propre configuration et leur propre compte SQL.

Fastify fournit validation des limites HTTP, gestion des erreurs, écoute Node standard et injection de requêtes pour la recette. Un rendu HTML côté serveur évite une compilation navigateur et reste utilisable sans JavaScript. Les services échangent des schémas versionnés validés par Zod. MariaDB 11.4 LTS et InnoDB constituent la référence. mysql2 et les migrations SQL permettent de contrôler les transactions, contraintes et verrous sans ajouter un ORM. La compatibilité MySQL et la recette Passenger/cPanel restent à démontrer.

Pour le lot 0, le stockage est local et hors racine publique. Les opérations de maintenance ponctuelles sont des commandes sans processus permanent. Aucune tâche différée n'est nécessaire au parcours du lot 0. La future file DB et son exécution Cron sont décrites dans l'architecture de référence.

Le contrat d'activation utilise JWS compact et Ed25519 via jose, avec clés par environnement et identifiant de clé vérifié. Le serveur associatif ne reçoit que les clés publiques. Les comptes locaux utilisent scrypt de Node et des sessions opaques conservées sous forme d'empreinte en base. La validation de cette pile sur hébergement réel reste inscrite dans la feuille de route.
