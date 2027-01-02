# Recette manuelle HP-LAB V1.1 sur profils fictifs

Préparée le 2 janvier 2027, **non exécutée**. Données fictives uniquement, aucune donnée réelle, aucune vente. Elle complète la recette automatisée et ne remplace ni la qualification réelle (#86) ni la validation finale du porteur.

## Préparation

1. Installer deux instances de recette isolées selon [l'installation fictive](../architecture/lot-0-exploitation.md) : bases dédiées, `NASSIJ_MODE=recette`, `npm run seed:recette`, clés de recette.
2. Instance A : « Association fictive Rivage de Papier », édition Gratuit. Instance B : « CSA fictif Terrain de Papier », édition Pro.
3. Créer des comptes fictifs distincts : président, secrétaire général, trésorier, second contrôleur, parent, adhérent individuel, rédacteur du site, responsable de la publication.
4. Vérifier que le bandeau « Environnement de recette » est affiché sur chaque instance.

## Parcours

Pour chacun : le faire en arabe puis en français, sur ordinateur et sur téléphone. Noter « réussi », « bloqué » (à quelle étape) ou « incompris » (quel mot).

| N° | Acteur | Parcours | Résultat attendu |
|---|---|---|---|
| H1 | Opérateur | Inviter le vérificateur, proposer les statuts (fichier) et le premier mandat, faire contre-signer | Rien ne prend effet avant la contre-signature ; le proposant ne peut pas valider |
| H2 | Secrétaire général | Reprendre un mandat en cours en choisissant la fonction par son nom | Aucune saisie de code ; vérification par une autre personne |
| H3 | Président | Ouvrir « Mon espace de responsable » et traiter la première attente | L'attente est en tête de page et comprise sans aide |
| H4 | Président et successeur | Succession au bureau sans transmission de dossiers préparée | Le successeur prend sa fonction après vérification ; les accès de l'ancien titulaire cessent |
| H5 | Parent | Inscrire un enfant et joindre les pièces demandées | Les pièces sont annoncées avant l'envoi ; suivi visible dans l'espace famille |
| H6 | Adhérent seul | Consulter « Mon dossier », ses cotisations, télécharger ses données | Aucune donnée d'une autre personne |
| H7 | Trésorier et contrôleur | Constater une cotisation, enregistrer un règlement, le rapprocher, joindre le justificatif | Le règlement n'est acquis qu'après le contrôle par une autre personne |
| H8 | Rédacteur et responsable | Composer l'accueil, préparer un brouillon, prévisualiser, publier ; ajouter un document et un partenaire | Rien n'est public avant la publication habilitée |
| H9 | Secrétaire | Afficher une séance sur le site depuis sa fiche, puis l'annuler | Aucune ressaisie ; l'annulation apparaît sur le site |
| H10 | Trésorier | Avec une licence de recette échue, consulter un justificatif puis tenter d'en ajouter un | Lecture possible, ajout refusé avec un message clair |

## Relevé

Pour chaque anomalie : numéro de parcours, profil, langue, appareil, ce qui était attendu, ce qui s'est passé, capture sans donnée réelle. La performance mesurée sur HP-LAB, les lecteurs d'écran et les téléphones réels sont relevés à part (#86). La démonstration vient après cette recette.
