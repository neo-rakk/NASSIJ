# Lot 5 — messages, notifications et contact (seconde tranche)

26 décembre 2026. Exigence : [WEB-PUBLIC-001](../cdc/WEB-PUBLIC-001.md). Migration d'instance `024`.

## Ce qui fonctionne

- Une personne mandatée `communication.send` écrit à tous les adhérents, à une section ou à un groupe, en français avec version arabe facultative. Le serveur calcule les destinataires ; un message envoyé n'est plus modifié.
- Chaque compte concerné reçoit le message une fois, sur `/notifications`, et le marque comme lu. Les représentants légaux d'un mineur le reçoivent aussi. Les personnes sans compte ni représentant avec compte sont comptées et annoncées à l'expéditeur.
- Courriel facultatif : un avis annonce le message et renvoie vers l'instance, sans en recopier le texte. La file est en base, cinq essais au plus, sans processus permanent.
- Sur le site public en ligne, un formulaire `/site/contact` avec consentement. Les demandes sont lues, marquées traitées et effacées par la personne mandatée. Trois demandes en attente au plus par adresse et par jour, deux cents en tout, cinq envois par minute et par visiteur.

Sans licence valide, aucun nouveau message n'est envoyé ; les messages reçus restent lisibles.

## Courriel

Les avis sont mis en file si un relais SMTP ou une commande compatible `sendmail` avec son adresse d’expédition est configuré. Le serveur vide la file chaque minute. La [tâche Cron](installation.md#tâches-planifiées-cpanel) peut traiter la même file avec Passenger arrêté.

## Limites

- Pas de SMS, de réponse depuis l'application, de pièce jointe ni d'audience « famille ».
- Aucun envoi réel par le courriel d'un hébergeur n'a été essayé.
- Durée de conservation des messages et des demandes à fixer par l'association ; l'effacement des demandes est manuel.
