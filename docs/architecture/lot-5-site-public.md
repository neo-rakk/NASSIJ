# Lot 5 — site public et publications (première tranche)

26 décembre 2026. Exigences : [WEB-PUBLIC-001](../cdc/WEB-PUBLIC-001.md), ED-043 et ED-044 d'[EDITIONS-001](../cdc/EDITIONS-001.md) (les deux éditions). Migration d'instance `023`.

## Ce qui fonctionne

- Une page d'accueil publique, des actualités sous un nom au choix, des pages libres (charte, histoire, règlement), les sections que l'on choisit de présenter, les campagnes d'inscription ouvertes, les contacts et l'accès aux espaces. FR et AR ; un texte sans version arabe est affiché en français et signalé comme tel aux lecteurs d'écran.
- Charte sans code : logos français et arabe, image d'accueil, couleurs principale et secondaire, polices du texte et des titres parmi trois, devise, présentation, pied de page. Une couleur illisible sous du texte blanc (contraste inférieur à 4,5) est refusée.
- Trois modèles de présentation (classique, bannière, colonnes) sur le même rendu ; les blocs de l'accueil (présentation, actualités, calendrier, inscriptions, sections, contact) se réordonnent ou se masquent, et les rubriques du menu se retirent.
- Aperçu avant publication : la page d'accueil est rendue avec les valeurs du formulaire sans rien enregistrer (droit `site.publish`).
- Événements (migration `025`) : un article peut porter un début, une fin et un lieu ; il apparaît au calendrier public `/site/events` tant qu'il n'est pas terminé, avec les mêmes lecteurs et la même publication que les articles.
- Publication avec brouillon, date de début choisie (sans tâche planifiée), mise en avant, archive, et lecteurs « tout le monde » ou « adhérents connectés ».
- Tant que le site n'est pas mis en ligne, `/` reste la page de connexion et les adresses `/site/` répondent « introuvable ». `/login` reste toujours disponible.

## Droits

| Permission | Permet |
| --- | --- |
| `site.edit` | rédiger et corriger des brouillons, ajouter des images |
| `site.publish` | publier, retirer, modifier un texte déjà publié, présenter les sections, changer la charte, retirer une image |

Les deux s'attribuent par mandat, comme les autres. Chaque changement est journalisé. Sans licence valide, plus rien ne change et le site publié reste lisible.

## Protection des contenus et des personnes

- Aucun HTML ni script saisi n'est interprété : paragraphes, `## ` pour un intertitre, `- ` pour une liste, liens `https`.
- Images PNG ou JPEG de 2 Mo au plus, comptées dans le quota de pièces, passées à l'antivirus s'il est configuré. Les métadonnées (position, appareil, date de prise de vue, commentaires) sont retirées ; seule l'orientation est gardée.
- Chaque image exige la référence de l'accord de publication. Elle n'est servie au public que si un contenu public la montre.

## Limites

- Audiences « familles », « membres d'une section » et « interne » non faites.
- Formulaire de contact, messages et notifications : voir [lot-5-communication](lot-5-communication.md).
- Un seul texte de présentation d'accueil ; pas de blocs libres, d'export de calendrier ni de pièces jointes aux articles.
- Images gardées telles quelles (pas de redimensionnement) ; description de l'image d'accueil et du logo traitée comme décorative.
- Droit à l'image et traitement des données de mineurs à qualifier avant production ; relecture arabe humaine à faire.

## Recette

`tests/site.test.ts` (images, texte, couleurs) et `tests/integration/site.test.ts` sur MariaDB, pour une association et un CSA fictifs : refus par rôle, audiences, programmation, images, navigateur en largeur mobile avec contrôle axe en FR et AR, licence expirée.
