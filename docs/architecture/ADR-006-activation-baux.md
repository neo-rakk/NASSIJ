# ADR-006 — Éditions, activation par domaine et baux

26 décembre 2026. Met en œuvre D-OFFRE-004 à 006 et D-ACTIVATION-001 ([ACTIVATION-001](../cdc/ACTIVATION-001.md)). Développé et testé sur données fictives, en recette seulement. Aucune clé réelle, aucun paiement réel, aucun déploiement.

## Contrat version 3

Un bail (`nassij-lease-v3+jwt`, EdDSA) porte le titre, le titulaire opaque, l'édition (`essentiel`, `pro`), la durée du titre (`annual`, `perpetual`), la version acquise, l'installation, le domaine canonique, l'empreinte de la clé locale de l'instance et la génération. Il dure au plus 30 jours et ne dépasse jamais la fin d'un titre annuel. Un titre définitif n'a pas d'échéance commerciale mais reçoit lui aussi des baux bornés. Une licence v1 ou v2 reste lisible et n'ouvre que les fonctions communes : aucun droit Pro implicite.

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

## Deux durées distinctes

| | Durée commerciale de la licence | Durée technique du bail |
| --- | --- | --- |
| Nature | droit acquis : abonnement annuel ou usage permanent | preuve d'exploitation à renouveler |
| Fin | échéance du titre annuel ; aucune pour l'usage permanent | 7 jours par défaut, 1 à 30, jamais au-delà du titre |
| Réglée par | la commande et le paiement | le seul serveur éditeur (`LICENCE_LEASE_DAYS`) |

La fin d'un bail ne met pas fin à la licence. Aucun réglage, fichier ou écran de l'installation ne prolonge un bail.

## Renouvellement, hors ligne et révocation

- L'application renouvelle elle-même : elle vérifie chaque heure si 24 heures ont passé depuis le dernier renouvellement. Aucun cron ni worker permanent n'est requis ; `licence.js renew` reste disponible. Sur un hébergement qui arrête le processus au repos (Passenger), la vérification a lieu à chaque démarrage.
- Une indisponibilité du serveur de licences est tolérée jusqu'à la fin du dernier bail, avec une nouvelle tentative au plus toutes les heures. L'avertissement apparaît quand il reste deux jours.
- Une installation connectée reçoit à son renouvellement un **avis signé** de révocation ou de libération et cesse aussitôt de modifier. Seul un message signé par l'éditeur l'arrête ; une réponse falsifiée ou une panne ne l'arrête pas.
- **Délai maximal d'application** : 24 heures environ pour une installation connectée ; pour une installation coupée du serveur, la fin du dernier bail, soit au plus la durée configurée (7 jours par défaut).
- Sans bail valide ou après un avis : aucune modification ; lecture, audit, export et récupération restent. Aucune donnée n'est effacée ni chiffrée.
- Horloge reculée de plus d'un jour par rapport à la dernière date vue : modifications refusées.

## Libération d'un domaine

Une nouvelle activation (autre domaine, autre serveur ou autre clé) est refusée (`RELEASE_PENDING`) tant que l'ancienne installation n'a pas été désactivée de manière vérifiable ou que son dernier bail n'a pas expiré.

- **Désactivation vérifiable** : une libération signée par la clé de l'ancienne instance, après qu'elle a cessé de modifier. C'est le cas de la libération lancée depuis l'installation, et de l'accusé renvoyé après une libération faite depuis le portail. La nouvelle activation est alors possible aussitôt.
- **Sans preuve** (installation détruite ou injoignable) : attente de la fin du bail.
- **Procédure exceptionnelle** : commande éditeur `title.force-release`, avec opérateur, motif et référence de la preuve détenue, inscrite au journal (`activation.forced-release`) avec la date de fin du bail abandonné. Elle n'arrête pas une ancienne installation restée hors ligne.
- La même installation avec la même clé peut reprendre aussitôt le même domaine, car aucun second détenteur n'apparaît.
- Une installation libérée ne se réactive pas seule : il faut une nouvelle activation, avec un bail signé après la libération.

Cette règle remplace, sur décision du porteur, l'exigence d'ACTIVATION-001 §5 d'attendre l'expiration même après une preuve locale de désactivation. Risque accepté : la preuve vaut pour la distribution intacte ; une copie de la base et de la clé gardée hors ligne continue jusqu'à la fin de son bail.

## Continuité des licences à usage permanent

Si le service de licences cesse définitivement, une **déclaration de continuité** signée (`nassij-continuity-v3+jwt`) est remise aux clients. L'installation la lit dans le fichier désigné par `NASSIJ_CONTINUITY_FILE`.

**Clé distincte, hors ligne (D-073).** Elle est signée par une clé de continuité, jamais par une clé d'exploitation : son identifiant commence par `<environnement>-continuity-`, et le même matériel ne peut servir aux deux usages. La prise du serveur de licences ne permet donc pas de la produire. En production, les clés publiques de continuité figurent dans la liste de confiance signée (`continuityKeys`, huit au plus), ce qui permet une succession ou une clé détenue par un tiers ; elles doivent être diffusées **avant** toute cessation. Une clé de continuité compromise se révoque par `revokedKeys`. En recette : `NASSIJ_CONTINUITY_PUBLIC_KEYS`.

**Autorisation limitée.** La déclaration ne délivre aucun titre. Elle agit seulement sur un bail déjà reçu à usage permanent, sur la même installation et la même clé d'instance, et lève :

- sa date de fin ;
- la liaison au domaine, **seulement** si la déclaration porte `domainRelease: true`.

Une licence gratuite ou annuelle n'est jamais transformée. Restent sans effet : un bail pas encore valable, une clé ou une licence révoquée, un transfert inscrit dans la liste de confiance, une fenêtre d'émission dépassée, un titre de `excludedTitles` (révoqués), et un bail d'une génération inférieure à `minimumGenerations` (installation remplacée ou libérée). Une libération déjà enregistrée par l'installation continue de la bloquer.

**Conditions de libération du domaine.** `domainRelease: true` n'est à choisir que si plus aucun service ne peut enregistrer un nouveau domaine : après la cessation, le titre peut alors suivre la même instance (base et clé d'instance restaurées) sous une autre adresse. Deux copies de cette instance ne sont plus détectables : c'est le risque accepté de la cessation, et le contrat doit maintenir un seul domaine actif. Tant qu'un successeur reprend le service, signer `domainRelease: false` ou ne rien publier.

**Production de la déclaration.** Le registre fournit les exclusions (`operate.js`, action `continuity.export`), à conserver et à actualiser régulièrement hors du serveur, car il ne sera peut-être plus disponible le jour venu. La signature se fait sur un poste hors ligne, sans base ni réseau : `node apps/licence-server/src/continuity.js <clé-privée.pem> <identifiant> < declaration.json`, avec `environment`, `domainRelease`, `excludedTitles` et `minimumGenerations`, tous explicites. Un titre libéré sans nouvelle activation ne pourra plus être réactivé après la cessation : avertir les clients avant.

**Garde (D-077).** L'éditeur détient la clé hors ligne et en conserve des sauvegardes chiffrées. En production, l'outil refuse une clé en clair ; la phrase secrète est donnée à l'exécution par `NASSIJ_CONTINUITY_PASSPHRASE` et ne se conserve pas avec la clé. La déclaration ne se publie qu'en cas de cessation définitive ; elle ne convertit aucun titre gratuit ou annuel en permanent et ne réactive aucun titre révoqué.

À arrêter avant toute vente (procédure contractuelle) : qui succède, quelle condition juridique déclenche la publication, comment les clients la reçoivent, comment migre une installation en mode continuité, et le choix de `domainRelease`. Aucune clé de continuité de production n'a été créée.

## Pages client

Servies par le serveur de licences, en français et en arabe, sans script : offres, inscription, connexion, licences (durée commerciale et bail affichés séparément), commandes, clé affichée une fois, renouvellement gratuit, libération. Session par cookie `HttpOnly`, `SameSite=Strict` (`Secure` en HTTPS) d'une heure ; tout formulaire d'une autre origine est refusé. La double authentification est obligatoire (D-077) : sans elle, le compte n'atteint que sa sécurité. La génération d'une clé, la libération et le changement de mot de passe redemandent le mot de passe et un code neuf, y compris par l'API (`password`, `code`). Vérification de l'adresse, double authentification, récupération, sessions et avis : D-076 ; limitation des essais : D-075.

## Espace éditeur

Sous `/editeur`, présent seulement avec `LICENCE_ORIGIN` et `LICENCE_OPERATOR_KEY` : commandes à rapprocher, licences (libération, libération exceptionnelle, révocation), assistance, retrait de paquets. Double authentification et journal (D-072).

La récupération des clés de licence nouvellement générées s’appuie sur un chiffrement authentifié lié au titre et au titulaire, avec une clé dédiée dérivée de `LICENCE_OPERATOR_KEY`. Sauvegarder cette configuration avec les secrets de l’éditeur, en plus de sauvegarder la base. L’activation vérifie toujours l’empreinte de la clé présentée. En cas de perte de la configuration, les clés déjà détenues par les clients restent utilisables. Le titulaire doit remplacer explicitement une clé qu’il ne détient plus et que l’éditeur ne peut plus déchiffrer. Aucun bail déjà signé n’est écourté par ce remplacement.

Configurer `NASSIJ_LICENCE_SERVER` pour proposer l’activation par clé dans l’assistant. Cette adresse est fixée sur le serveur de l’instance. La confirmation signée inclut la nature du profil choisi. L’éditeur refuse une incompatibilité avant de rendre la liaison active. L’assistant vérifie ensuite le bail signé et ses liens à l’instance, au domaine et au profil. La clé saisie est retirée des brouillons du navigateur et absente de la réponse. La preuve d’accès initial reste requise. Une interruption après la confirmation se reprend avec la même clé sur la même instance et le même domaine. Le registre de renouvellement reste dans le dossier privé.

### Recette SlickPay côté éditeur

- Avec un accès de test valide, configurer `LICENCE_SLICKPAY_SANDBOX_BEARER`, `LICENCE_SLICKPAY_SANDBOX_ACCOUNT` et `LICENCE_SLICKPAY_SANDBOX_CONTACT` sur le seul serveur éditeur de recette. Les deux UUID désignent le compte bénéficiaire et un contact de test. Les adresses du fournisseur sont limitées à sa sandbox HTTPS. La vitrine publique conserve son mode de pré-lancement.
- Depuis une commande Pro, ouvrir le paiement de test puis demander la vérification depuis le récapitulatif ou l’espace éditeur. La création utilise le prix du registre et l’identifiant de commande. La lecture indépendante de la facture doit attester le statut payé, le montant effectivement encaissé, la devise DZD, la référence de commande et le compte bénéficiaire. Un paiement tardif reste rapprochable sur cette même commande. Une commande en ligne réservée ne peut plus être traitée par la délivrance manuelle ou un paiement manuel concurrent.
- Le [guide de création](https://developers.slick-pay.com/invoices/create) documente le lien de paiement et la note. Le [guide de lecture](https://developers.slick-pay.com/invoices/details) montre `completed` et le [guide d’intégration](https://developers.slick-pay.com/quick-integration) mentionne `payment_status`. Les champs détaillés du retour financier restent à qualifier. Le lecteur exige des valeurs explicites et concordantes et n’utilise aucun statut transmis par le navigateur. Il n’enregistre aucune information de carte. Aucune route de notification fournisseur n’est activée tant que son contrat et son authentification ne sont pas confirmés.
- Après un refus certain du fournisseur, corriger la configuration puis reprendre la commande. Après une interruption dont l’issue est inconnue, rechercher la facture par référence de commande chez SlickPay. L’éditeur peut renseigner son identifiant dans la commande pour relancer la vérification côté serveur. Le rapprochement exige la preuve complète avant de rattacher et délivrer. La sandbox publique a répondu `401 Unauthenticated` le 30/12/2026. Les résultats du transport fictif de test ne qualifient ni l’accès sandbox ni les capacités du compte marchand. Voir [#86 Q03](https://github.com/neo-rakk/NASSIJ/issues/86).

## Domaine du service

Le domaine envisagé est nassij.org (nassij.com est indisponible). Aucun domaine n'est codé : le serveur est donné à l'activation ou par `NASSIJ_LICENCE_SERVER`, puis mémorisé à côté de la clé d'instance. Changer de domaine du service demande aujourd'hui de relancer l'activation.

## Limites

L'administrateur d'un serveur peut modifier le code, l'horloge ou recopier la clé et la base. Le mécanisme garantit seulement que l'éditeur ne signe pas de bail à un second détenteur tant que le premier n'a pas prouvé son arrêt ni vu son bail expirer, hors procédure exceptionnelle, pour la distribution intacte.

## Non réalisé

MFA et notifications du titulaire, journal des tentatives refusées, adaptateur de paiement (seul le rapprochement manuel existe), cérémonie de clés de production (le serveur reste fermé en production), preuve DNS, vérification sur hébergement cPanel réel (notamment le passage de `/.well-known/` jusqu'à Node).
