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

## Complété après la première version de cette recette

| Écart initial | Traitement | Preuve |
|---|---|---|
| Documents publics | Bloc de documents PDF : contenu contrôlé, accord de publication, téléchargement forcé | #191 |
| Équipe et partenaires sans image | Photo ou logo et lien propres à chaque élément | #191 |
| Réglages de présentation sans brouillon | Brouillon enregistré puis publié par une personne habilitée | #191 |
| Publication depuis la fiche | « Afficher sur le site » depuis la séance ou la campagne, titre arabe seul possible | #191 |
| Justificatifs illisibles après l'échéance de la licence | Lecture conservée avec les mêmes droits, ajout toujours refusé | #190 |
| Codes à saisir à la reprise | Fonction choisie par son nom statutaire | #193 |
| Espace de responsable | Attentes en tête, rubriques expliquées, aucun titre vide ; la prise de fonction ne dépend pas de la transmission des dossiers | #194 |
| Mon dossier et opérateur | Liens rangés par usage, habilitations nommées, référentiel choisi comme fichier | #195 |
| Finances | Rubriques et justificatifs expliqués | #196 |
| Espace famille | Démarches et pièces demandées expliquées | PR espace famille |
| Captures « avant » | Rejouées à la révision `a1ef75a` sur environnement jetable de la CI | #192 (non fusionnée) |

## Écarts restants

- Simplification des parcours de gestion : à valider avec des utilisateurs ; les écrans de détail (réunions, organes, activités, finances) gardent de longs formulaires.
- Vidéo : liens YouTube et Vimeo seulement, par décision du porteur.
- Opérateur : le référentiel statutaire est préparé hors de l'interface, puis chargé comme fichier ; aucun éditeur de référentiel n'est fourni.
- Écarts du comparateur commercial : voir [la correspondance](CORRESPONDANCE-COMMERCIALE-V11.md).

## Reste à qualifier

Revue par le porteur des captures et des textes arabes ; performance sur HP-LAB ; lecteurs d'écran et téléphones réels ; droit à l'image et accords des personnes photographiées.

Parcours manuels préparés : [recette HP-LAB](RECETTE-HP-LAB-V11.md).
