# WEB-PUBLIC-001 — Site web public et publications

Domaine : site public / communication / CMS.
Source : discussion avec le porteur du projet, 25 décembre 2026.
Statut : besoin validé, détails à consolider avant réalisation.

## Exigences exprimées

- Chaque instance NASSIJ comprend une landing page ou un site web public de l'association ou du club, consultable par les adhérents comme par les non-adhérents.
- Depuis ce site, les adhérents et membres peuvent se connecter à leur espace.
- La présentation du site est entièrement personnalisable selon la charte graphique de la structure.
- Une rubrique éditoriale de type blog permet de communiquer sur l'activité de l'association ou du club avec les adhérents et les non-adhérents. Son appellation est adaptable (Actualités, Vie du club, Journal, etc.).
- L'ensemble reste dans le modèle autonome par association, multisection et multidiscipline ; aucune connexion globale obligatoire.

Le site public est également un point d'entrée des inscriptions aux adhésions et activités (D-014). Voir [INSCRIPTION-001](INSCRIPTION-001.md) pour les dossiers, parcours et règles ; la visibilité d'une activité ne vaut pas éligibilité à son inscription.

## Déclinaison proposée (à préciser)

### CMS intégré, administrable sans modification du code

Logo, favicon, couleurs, typographies, menus, bannières, images, sections de page d'accueil, pages personnalisées, présentation des disciplines, dirigeants, coordonnées, réseaux sociaux et pied de page. Nom de domaine propre à l'installation ; modalités de configuration à définir. Prévoir français/arabe et affichage mobile selon les axes généraux du projet.

### Publications

Articles, catégories, médias et pièces jointes, brouillons, programmation, mise en avant, archives, auteurs et droits de publication. Visibilités à étudier : publique, adhérents, familles, membres d'une section, interne. Les publications publiques doivent être séparées des informations privées, notamment celles relatives aux enfants.

### Authentification

Connexion depuis le site public ; orientation vers les espaces autorisés selon rôles et permissions, sans exposition des données internes. Le détail du parcours, de l'inscription et de la récupération de compte dépendra des exigences d'identité.

## Critères de recette envisagés

- Deux installations de test affichent des chartes distinctes après configuration, sans modification du code ni mélange de contenu.
- Un visiteur non authentifié accède aux contenus publics et ne peut pas consulter les contenus privés.
- Un membre peut atteindre son espace autorisé depuis la vitrine.
- Un responsable habilité peut créer et publier une actualité, et personnaliser l'intitulé de la rubrique.
- Les changements de contenu et de charte ne perturbent pas les fonctions de gestion de l'association.

## Questions ouvertes

- Étendue exacte de la personnalisation, composants de page, modèles initiaux et règles de mise en page.
- Workflow éditorial, auteurs, validation et modération.
- Segmentation d'audiences et règles de consentement pour photographies et informations de mineurs.
- Multilinguisme, référencement, stockage des médias, limites propres au mutualisé cPanel.
- Priorisation détaillée du périmètre V1 ; aucune technologie CMS choisie à ce stade.

Références : D-008, D-009, D-010 du registre des décisions.

## Application de D-022

Les arbitrages fonctionnels de [REGLES-001](REGLES-001.md) complètent cette fiche et priment sur les propositions historiques incompatibles. Distinguer obligation juridique applicable, statut, standard et configuration. Les textes consolidés, cas limites, matrices granulaires et critères de recette restent à établir ; aucune décision de conception ne vaut certification.

## Signature du site

Le pied des pages publiques Gratuit affiche « Propulsé gratuitement par Nassij » en français et « مدعوم مجانًا من نسيج » en arabe. ED-054 autorise l’éditeur du site Pro à afficher ou masquer sa signature. Le lien officiel HTTPS est fourni par l’éditeur via `NASSIJ_OFFICIAL_SITE`. La mention s’affiche aussi sur les installations historiques où cette URL reste à configurer. Aucun chargement externe n’est nécessaire à l’affichage. La présentation des activités et des tarifs reste commune, même lorsque les inscriptions en ligne exigent Pro.
