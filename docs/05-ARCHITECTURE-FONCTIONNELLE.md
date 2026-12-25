# Architecture fonctionnelle — esquisse

Statut : proposition de travail, non spécification finale. Aucun choix de framework, moteur de base, fournisseur d'hébergement ni architecture technique définitive.

## Organisation

Une instance = une entité juridique, comprenant une administration commune et plusieurs sections possibles. Une section peut comporter des disciplines, catégories, équipes ou groupes. La hiérarchie exacte et les cas d'une association à activité unique restent à préciser.

Chaque section pourrait disposer de responsables, encadrants, tarifs, planning, équipements et suivi budgétaire. Les services transversaux (adhérents, familles, finances, documents, communication) demeurent cohérents à l'échelle de l'association.

## Modèle métier proposé

- Association → sections → disciplines/activités → groupes ou catégories (structure à valider).
- Dossier adhérent unique dans l'instance → une ou plusieurs inscriptions.
- Compte famille/représentant → un ou plusieurs enfants ; un enfant peut avoir plusieurs représentants, avec des permissions définies.
- Adhésion à l'association et inscription à une activité : notions distinctes, même lorsqu'une règle locale les associe.
- Cotisation associative, frais de pratique, échéance, paiement, affectation du paiement et justificatif : notions à distinguer, afin d'éviter le double comptage.
- Vue section et vue consolidée : filtrer les opérations sans créer de doublon financier.

## Espaces proposés

Administration, encadrement, adhérents, familles. Une personne peut avoir plusieurs rôles ; le modèle d'accès reste à définir, y compris les responsabilités et délégations.

## Exemple fictif (sans valeur tarifaire)

Un club omnisports comporte football, natation et judo. Un enfant pratique football et natation : un seul dossier adhérent, deux inscriptions. Son parent peut suivre les échéances et celles de ses autres enfants dans le même compte, sans doublonner leurs dossiers.

## Déploiement et fédération

Chaque instance fonctionne seule, avec ses propres comptes, données, configuration et adresse. Les trois cibles d'hébergement validées devront être testées. Concevoir des frontières d'interopérabilité compatibles avec une éventuelle connexion globale, mais exclure la fédération opérationnelle du lancement.

## Inscriptions transversales (D-014)

Proposition : catalogue de types compatibles avec le profil, campagnes/sessions paramétrables, dossier de demande, pièces, règles d'éligibilité, statut, décisions, échéances et inscriptions résultantes. Distinguer demande d'adhésion, adhésion et inscription à une activité ; le compte utilisateur, le dossier et le statut juridique de membre ne sont pas équivalents. Voir [INSCRIPTION-001](cdc/INSCRIPTION-001.md).

## Groupes (D-015)

La structure organisationnelle doit permettre des groupes d'adhérents configurables, distincts de leurs inscriptions aux activités. Le modèle proposé distingue catégorie ou critère de classement (âge, grade, niveau, etc.), groupe opérationnel (p. ex. U17 A / U17 B) et affectation datée d'un adhérent. Ne pas imposer une hiérarchie unique à tous les profils. Voir [GROUPES-001](cdc/GROUPES-001.md).

## Gouvernance et exploitation

Voir [ADMIN-GOUV-001](cdc/ADMIN-GOUV-001.md) : proposition de séparation entre personne, qualité de membre, organe, mandat, fonction statutaire, poste opérationnel, délégation et permission applicative. L'administration technique n'accorde pas de pouvoir légal. Historiser les mandats et les changements, séparer décisions collectives et actes d'exécution, appliquer les droits selon la fonction et le périmètre.

## Identité et famille (D-017)

Voir [FAMILLE-001](cdc/FAMILLE-001.md). Compte individuel ou famille à l'entrée, dossier stable par personne, liens évolutifs et autorisés entre compte et membres. Le payeur et le bénéficiaire sont distincts, créances et restrictions demeurent individualisées ; aucun blocage familial par propagation. Le regroupement familial peut évoluer sans effacer inscriptions, paiements ou parcours ni conférer automatiquement un droit légal de représentation.

Toute mutation familiale d'un dossier existant est une demande instruite, soumise à une décision explicite d'un responsable habilité, puis appliquée de manière historisée (D-018). Pas de mutation directe déclenchée par l'usager ; gérer séparément les mesures de protection des accès lorsque les autorisations ne sont plus valides.

## Moteur transversal de demandes et validations (D-019)

[WORKFLOW-001](cdc/WORKFLOW-001.md) est un socle fonctionnel partagé. Les modules gèrent les objets et leurs règles métier ; le moteur orchestre les demandes, acteurs, étapes, décisions, relances et traces. Il ne remplace pas les droits, décisions statutaires ou contrôles métier et n'autorise pas d'application avant les validations imposées.

## Cartographie du socle commun

[SOCLE-001](cdc/SOCLE-001.md) propose les frontières et priorités des moteurs transversaux nécessaires ou à anticiper, en s'appuyant sur les difficultés connues d'EGCSO ERP et MIHWAR. Le but est d'éviter la duplication, les règles en dur et les réécritures, sans construire prématurément des moteurs universels. Les nouveaux moteurs attendent validation.

## Deux composantes du dépôt commun (D-021)

NASSIJ autonome et serveur de licences nassij.com sont deux applications distinctes développées ensemble, déployables et administrables séparément, avec contrat de licence/distribution et versions compatibles testées. Voir [LICENCE-SRV-001](cdc/LICENCE-SRV-001.md). La cartographie des moteurs est désormais une cible validée D-020 ; elle ne dicte ni framework ni découpage technique figé.
