# Recette logicielle de la refonte UI/UX V1.1 (#78)

État au 2 janvier 2027. Recette logicielle sur données fictives. Elle ne vaut ni qualification réelle (#86), ni autorisation de production ou de vente.

## Preuves

Les parcours sont rejoués par `tests/integration/site-scenarios.ts` sur deux profils fictifs (association en édition Gratuit, CSA en édition Pro), avec contrôle automatique WCAG A et AA (axe), lien d'évitement au clavier et absence de débordement horizontal à 375 px, en français et en arabe. La CI joint à chaque exécution des captures mobile et ordinateur (`captures-recette-<sha>`), destinées à la revue humaine.

| Exigence #78 | État | Preuve |
|---|---|---|
| Arabe en premier, RTL, français en second, réglable, liens alternatifs | Développé | #181 |
| Langue choisie par le visiteur conservée | Développé | ce lot |
| Composition sans code : ajouter, masquer, déplacer, dupliquer, variantes, brouillon, aperçu, publication habilitée | Développé | #182 et ce lot |
| Titre d'accueil, sous-titre, image, deux boutons vers des parcours réels | Développé | #181 et ce lot |
| Colonne des événements à venir, en miroir en arabe, en ligne sur téléphone | Développé | #181 |
| Publication depuis les séances et campagnes : public ou adhérents, date, image, adresse stable, annulé, reporté, complet, terminé | Développé | #183 |
| Favoris du visiteur distincts de la mise à la une | Développé, sur la page du calendrier | #185 |
| Images WebP et vignettes, légendes FR/AR, galerie, quota, vidéo par lien HTTPS seulement | Développé | #184 |
| Équipe, partenaires, lieux et horaires | Développé en blocs de texte | ce lot |

## Écarts à décider ou à traiter

- Documents publics autorisés : aucun bloc de publication de fichiers ; à concevoir avec les règles de diffusion.
- Équipe et partenaires : texte seul, sans portrait ni logo propre à chaque élément (la galerie couvre les images).
- Couleurs et espacements : réglés pour tout le site ; par bloc, seule l'apparence se choisit.
- Vidéo : liens YouTube et Vimeo seulement ; la liste des fournisseurs reste à confirmer par le porteur.
- Brouillon : il porte sur les blocs ; les réglages de présentation s'enregistrent directement, après aperçu.
- Espaces de gestion : le cadre commun et les corrections du site et des publications sont faits ; la simplification des autres parcours (gouvernance, famille, dossier, finances) reste à mener avec des utilisateurs.
- Captures « avant » : non produites ; seul le dépôt à la révision `1665113` permet de les rejouer.

## Reste à qualifier

Revue par le porteur des captures et des textes arabes ; performance sur HP-LAB ; lecteurs d'écran et téléphones réels ; droit à l'image et accords des personnes photographiées.
