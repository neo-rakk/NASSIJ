# Interface NASSIJ — système de design et conventions

Lot UI/UX V1, fil A. Ce document est la référence pour tout nouvel écran des deux applications.

## Où se trouvent les choses

| Élément | Fichier |
|---|---|
| Feuille de style unique (variables, contrôles, composants, gabarit) | `packages/ui/src/styles.ts` |
| Composants : carte, indicateurs, badge, tableau, état vide, étapes, filtres, pagination | `packages/ui/src/kit.ts` |
| Gabarit connecté et document HTML | `packages/ui/src/shell.ts` |
| Script (repli du menu, confirmation) | `packages/ui/src/script.ts` |
| Polices locales et logos officiels | `packages/ui/assets/` |
| Menu de l'instance selon les droits | `apps/nassij/src/shell/navigation.ts` |
| Blocs du tableau de bord | `apps/nassij/src/dashboard/blocks.ts` |

Le serveur de licences n'importe que `packages/` : il appelle `registerUiAssets(app)` puis `htmlDocument` et `frame`,
avec `base` égal à son sous-répertoire (vide à la racine). Les adresses de la feuille de style sont relatives.

## Écrire un écran

- Dans l'instance, appeler `page(lang, titre, contenu, recette, route)`. Avec une session, le gabarit (menu, en-tête,
  notifications, compte) est ajouté seul ; sans session, la page reste nue.
- Ajouter une entrée de menu dans `navigation.ts` avec son prédicat `when`. **Masquer une entrée ne protège rien** :
  la route garde son contrôle serveur.
- Utiliser les composants de `kit.ts` et les classes `nj-`. Ne pas créer de seconde feuille par module ; un besoin
  commun s'ajoute à `styles.ts`.
- Écran long à titres `<h2>` : `sections(lang, contenu)` en fait une carte par titre, avec un sommaire dès trois cartes.
- Aucun attribut `style` ni script en ligne (politique de sécurité du contenu).
- Action sensible : `<button data-confirm="Question ?">` ouvre une confirmation. Sans script, le formulaire part
  directement : la règle métier reste vérifiée par le serveur.
- Toujours les deux langues ; utiliser les propriétés logiques (`inline-start`, `inline-end`), jamais `left`/`right`
  (sauf le fond du menu, écrit pour les deux sens). Texte saisi par une personne : `<bdi>`.

## Couleurs et typographie

Variables `--nj-*`. Vert profond `#073633`, vert `#134c46`, or `#cc9848`, fond `#f7f8f5`, texte `#20312f`.
L'or sert d'accent (fil de la rubrique active, bande tissée) ; il n'est pas utilisé pour du texte sur fond clair.
Ces valeurs sont indicatives tant que les logos officiels ne sont pas fournis.

Polices IBM Plex Sans et IBM Plex Sans Arabic (licence OFL), servies par l'application ; la face arabe n'est
téléchargée que si la page contient de l'arabe.

## Tableau de bord

Une donnée se calcule dans `dashboard/queries.ts` sous le droit correspondant, puis un bloc l'affiche. Un bloc sans
donnée ne s'affiche pas : des fonctions cumulées donnent l'union des blocs, sans doublon. Les chiffres viennent
exclusivement des moteurs existants.

## Logos

Voir [`packages/ui/assets/brand/LISEZMOI.md`](../../packages/ui/assets/brand/LISEZMOI.md). Aucun logo n'est dessiné
par le développement. Les originaux sont dans [`docs/identite/`](../identite/). Le logo
français ou arabe suit la langue de l'écran ; le site public d'une association garde le logo de l'association.

## Captures et données fictives

`scripts/demo-interfaces.ts` crée un club fictif (président, secrétaire, trésorier, entraîneur, responsable de
famille) sur une MariaDB de test, puis photographie les écrans (`shots <dossier>`) en français et en arabe, ou sert
le club (`serve`). Le rapport signale tout débordement horizontal et toute entrée de menu refusée.

## Ressources mesurées

`scripts/measure-resources.ts`, mêmes conditions avant et après, un cœur dédié au serveur :

| Mesure | Avant | Après |
|---|---:|---:|
| Paquet installé | 25,7 Mo | 26,1 Mo |
| Mémoire au repos | 100 Mo | 101 Mo |
| Page connectée `/private`, 10 accès simultanés | 1 553 req/s, p95 11 ms | 1 031 req/s, p95 15 ms |
| Page connectée `/private`, 50 accès simultanés | 1 716 req/s, p95 36 ms | 1 174 req/s, p95 52 ms |

La baisse sur une page connectée vient du menu calculé à chaque page (droits relus en base) et d'un HTML plus long.
Les polices (au plus 280 Ko) sont mises en cache un jour par le navigateur.
