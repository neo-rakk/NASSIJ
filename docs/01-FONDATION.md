# Fondation de NASSIJ

Date de référence : 25 décembre 2026. Statut : fondation initiale validée par le porteur du projet dans la discussion de cadrage.

## Identité

- Nom : **NASSIJ — نسيج** (tissu).
- Signature : Le numérique au service du tissu associatif.
- Dépôt de référence : https://github.com/neo-rakk/NASSIJ

## raison d'être

Faciliter la gestion quotidienne des associations et clubs amateurs relevant du cadre algérien : administration, adhérents, communication, familles et enfants, paiements, cotisations, recouvrement et suivi des activités. L'outil doit être accessible aux petites structures et aux responsables bénévoles.

NASSIJ n'est pas limité au sport. Il vise le tissu associatif dans sa diversité : associations culturelles, scientifiques, de jeunesse, de quartier, environnementales, caritatives, clubs sportifs amateurs, sous réserve des besoins et régimes juridiques propres à chaque catégorie.

## Raison d'être distinctive : accompagnement statutaire

Le porteur du projet, membre et bénévole dans plusieurs associations et CSA, identifie la gouvernance et l'exercice des responsabilités statutaires comme une difficulté majeure de terrain. NASSIJ doit simplifier conjointement la gestion quotidienne et le fonctionnement général de l'association. L'accompagnement des dirigeants et bénévoles dans leurs fonctions statutaires est un pilier fondateur et un avantage distinctif recherché, pas un module accessoire ou une option reportée. Il doit rendre compréhensibles les responsabilités, procédures, obligations, échéances et documents propres à la structure et à la fonction, sans se substituer aux décisions humaines ni à l'autorité compétente.

## Pilier fondateur — accessibilité économique et sobriété technique (26 décembre 2026)

NASSIJ doit être accessible aux associations et CSA de toutes tailles, en priorité aux petites structures et aux bénévoles disposant de budgets et de ressources modestes. L'objectif est que le coût de l'infrastructure ne devienne pas une barrière à l'adoption, à la gouvernance et au respect des obligations statutaires. La sobriété fait partie de l'identité du produit, au même titre que l'autonomie et l'accompagnement statutaire.

Concevoir le logiciel pour les hébergements mutualisés algériens à faibles ressources, y compris les programmes gratuits pour organisations à but non lucratif lorsque leur compatibilité est effectivement démontrée. Cible d'optimisation initiale : 1 cœur CPU, 1 Go RAM, 10 Go de stockage, avec Node.js et une base transactionnelle compatibles. Cette cible n'est ni une garantie de capacité ni une limitation maximale : la croissance doit rester possible par simple montée en gamme, jusqu'au VPS et serveur propre en Algérie, sans changement de produit ni perte d'historique.

Aucun service externe payant obligatoire ; licence et prestations optionnelles distinctes. Ne jamais sacrifier la sécurité, la confidentialité, l'intégrité des données, la conformité ou les fonctions statutaires pour réduire les ressources. Ne pas imposer un fournisseur : les hébergeurs algériens compatibles peuvent être qualifiés par des tests réels. L'exploitation et les traitements de production restent exclusivement en Algérie, selon la décision du porteur et [DEPLOIEMENT-001](cdc/DEPLOIEMENT-001.md). Voir [les principes directeurs](03-PRINCIPES-DIRECTEURS.md) pour les exigences transversales.

## Pilier fondateur — identité unique et consentement (D-IDENTITE-001, 26 décembre 2026)

Une personne possède une identité technique interne permanente, distincte de ses comptes, adhésions, familles, activités, fonctions et mandats. Son NIN personnel vérifié, lorsqu'il est disponible et que son traitement est juridiquement autorisé, constitue la référence prioritaire de rapprochement et de prévention des doublons. Un changement d'activité, de famille ou le passage à la majorité n'entraîne ni recréation du dossier ni perte d'historique.

Ce moteur transversal appartient au socle commun Gratuit et Pro. Le consentement approprié, la validation humaine des cas litigieux, les droits des personnes, la confidentialité et le stockage exclusivement en Algérie sont indissociables de l'identification. Aucun NIN ni empreinte de NIN ne remonte au serveur de licences. Voir [IDENTITE-001](cdc/IDENTITE-001.md) et [issue #11](https://github.com/neo-rakk/NASSIJ/issues/11).

## Limite explicite du périmètre

NASSIJ gère uniquement les associations et clubs sportifs amateurs. Les ligues et fédérations, y compris celles ayant juridiquement un statut associatif, sont exclues comme structures clientes à gérer. Leur gestion relèvera d'une autre plateforme future, distincte du produit NASSIJ. Le suivi éventuel d'une affiliation d'un club ne constitue pas une gestion de ligue ou de fédération.

## Modèle de départ

Une installation autonome par association ou club, et non une plateforme centralisée regroupant toutes les structures. Chaque installation peut accueillir autant de sections et disciplines que nécessaire sous la même entité juridique. L'association utilise son propre hébergement, son adresse Internet, sa base de données, ses comptes et son identité.

Cibles prioritaires : VPS, serveur propre exposé sur Internet et mutualisé cPanel prenant en charge Node.js. La compatibilité avec ce dernier doit être anticipée dès la conception, puis vérifiée concrètement.

## Horizon

Si un nombre suffisant d'associations adopte NASSIJ, une connexion globale facultative pourra relier les instances, notamment pour permettre à un parent d'utiliser un compte commun dans plusieurs structures. Cette perspective ne transforme pas la version initiale en service centralisé et ne justifie pas de développer cette connexion maintenant.

## Phase actuelle

Étudier le métier et le cadre réglementaire, consolider le cahier des charges directeur puis, seulement après validation, commencer le développement. Le présent dépôt est la référence documentaire.

## Distribution et serveur de licences (D-021)

Le même dépôt documente et, après autorisation de développement, hébergera le code de NASSIJ et son serveur de licences. Ce dernier sera destiné au futur hébergement mutualisé cPanel de nassij.com : création de compte client, achat ou renouvellement, règlement et téléchargement de la distribution compatible avec l'offre. Il ne remplace pas les installations autonomes et ne centralise pas leurs dossiers d'adhérents. Le futur réseau NASSIJ Connect demeure un chantier distinct. La cartographie des moteurs SOCLE-001 est validée comme cible (D-020), sans obligation de tout réaliser au même lot.

## Règle 0 (25 décembre 2026)

La loi algérienne en vigueur est la source première du fonctionnement ; les statuts licites de chaque structure puis les standards métier et paramètres autorisés complètent les silences du droit. D-022 et [REGLES-001](cdc/REGLES-001.md) sont la référence pour trancher les questions fonctionnelles. La disponibilité des preuves de conformité reste une condition de livraison, pas une affirmation anticipée.
