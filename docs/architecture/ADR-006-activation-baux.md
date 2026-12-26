# ADR-006 — Éditions, activation par domaine et baux

26 décembre 2026. Met en œuvre D-OFFRE-004 à 006 et D-ACTIVATION-001 ([ACTIVATION-001](../cdc/ACTIVATION-001.md)). Développé et testé sur données fictives, en recette seulement. Aucune clé réelle, aucun paiement réel, aucun déploiement.

## Contrat version 3

Un bail (`nassij-lease-v3+jwt`, EdDSA) porte le titre, le titulaire opaque, l'édition (`essentiel`, `pro`), la durée du titre (`annual`, `perpetual`), la version acquise, l'installation, le domaine canonique, l'empreinte de la clé locale de l'instance et la génération. Il dure au plus 90 jours et ne dépasse jamais la fin d'un titre annuel. Un titre définitif n'a pas d'échéance commerciale mais reçoit lui aussi des baux bornés. Une licence v1 ou v2 reste lisible et n'ouvre que les fonctions communes : aucun droit Pro implicite.

## Qui décide quoi

| Mécanisme | Décide | Où |
| --- | --- | --- |
| Profil juridique | obligations et règles métier | publication réglementaire |
| Licence | édition commerciale | bail signé, `packages/contracts/src/editions.ts` |
| Configuration | choix non imposés | administration de l'instance |
| Habilitations | actes d'une personne | mandats et rôles |

Le profil n'ouvre jamais Pro ; Pro ne lève aucune règle. Un CSA sans Pro ne peut ni s'installer ni modifier (`LICENCE_EDITION_INCOMPATIBLE`), et aucune activation n'est automatique.

## Activation

1. Le client s'inscrit, commande, reçoit un titre et une clé affichée une fois (seule son empreinte est conservée).
2. `node apps/nassij/src/licence.js activate <serveur>` lit la clé sur l'entrée standard. L'instance envoie sa clé publique et son domaine.
3. Le serveur rend un défi ; il le relit en HTTPS sur `/.well-known/nassij-activation/<défi>`, sans redirection, sur une adresse publique épinglée, et compare l'empreinte.
4. Sous verrou du titre, il active au plus une instance par titre et un titre par domaine, puis signe le bail.
5. Avant installation, le bail est rendu à coller dans l'assistant.

Le domaine est ramené à une seule écriture : minuscules, punycode, sans point final, sans `www.`, port ignoré, HTTPS obligatoire, adresses IP et noms sans point refusés. Les requêtes suivantes sont signées par la clé de l'instance, valables cinq minutes et à usage unique. Aucun en-tête du client ou d'un proxy n'est pris pour preuve.

## Hors ligne, libération et délai maximal

- L'instance vérifie seule la signature, l'installation, le domaine déclaré, la clé et les bornes. Une panne de nassij.com n'arrête rien avant la fin du bail.
- Durée du bail : 30 jours par défaut, réglable de 1 à 90 (`LICENCE_LEASE_DAYS`). Le renouvellement (`licence.js renew`) est à planifier chaque jour par cron ; rien ne le planifie encore automatiquement.
- **Délai maximal hors ligne** : après une révocation ou une libération faite depuis le portail ou par l'éditeur, une instance peut continuer à modifier jusqu'à la fin du dernier bail signé, soit au plus la durée de bail configurée. La révocation n'est pas instantanée.
- Libération depuis l'instance : elle cesse d'abord de modifier, puis prévient le serveur.
- Un nouveau domaine ou un nouveau serveur (autre clé) attend la fin de tous les baux signés (`RELEASE_PENDING`). Seule la même instance (même installation, même clé) peut reprendre aussitôt le même domaine, car aucun second détenteur n'apparaît.
- Sans bail valide : aucune modification ; lecture, audit, export et récupération restent. Aucune donnée n'est effacée ni chiffrée.
- Horloge reculée de plus d'un jour par rapport à la dernière date vue : modifications refusées.

## Limites

L'administrateur d'un serveur peut modifier le code, l'horloge ou recopier la clé et la base. Le mécanisme garantit seulement que l'éditeur ne signe pas deux baux pour deux détenteurs sur des périodes qui se chevauchent, pour la distribution intacte.

## Non réalisé

Pages web des espaces client et éditeur, MFA et notifications du titulaire, journal des tentatives refusées, catalogue et téléchargement des distributions, support, adaptateur de paiement (seul le rapprochement manuel existe), cérémonie de clés de production (le serveur reste fermé en production), preuve DNS, vérification sur hébergement cPanel réel (notamment le passage de `/.well-known/` jusqu'à Node).
