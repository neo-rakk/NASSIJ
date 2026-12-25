# ADR-004 — Cycle de vie et accès aux données

Les états hors ligne sont évalués à partir du jeton signé et des informations éditeur locales.

| État | Condition | Droits dans le périmètre du lot 0 |
| --- | --- | --- |
| Non activée | Jeton absent ou date d’effet future | Assistant disponible pour une base vierge, finalisation uniquement avec une licence entrée en vigueur |
| Valide | Date d’effet atteinte, expiration future, aucune décision locale contraire | Finalisation possible. Pour une instance installée, lecture, export, audit et renouvellement selon habilitation |
| Arrivant à expiration | Date d’alerte explicite atteinte avant expiration | Mêmes droits, avec indication de l’état |
| Grâce | Date d’expiration atteinte avant la date de grâce signée | Lecture, audit, export et renouvellement autorisés. Aucune nouvelle installation |
| Expirée | Date d’expiration atteinte, sans grâce signée encore applicable | Lecture, audit, export et renouvellement autorisés |
| Révoquée | Clé ou licence identifiée dans le document local signé | Préservation de la lecture, de l’audit, de l’export et de la procédure de renouvellement |
| Invalide | Signature, format, identité ou fenêtre d’émission incorrecte | Même conservation des données sur une instance installée. Aucun droit d’installation |
| Renouvelée | Jeton v2 effectif reliant la licence courante à son remplaçant pour la même instance | Transition enregistrée atomiquement avec l’audit. L'état courant est ensuite réévalué avec le nouveau jeton |
| Transférée | Instance initiale informée d’un transfert signé, ou activation de la cible avec un jeton v2 de transfert | L’origine garde lecture, audit et export autorisés. La cible s'active uniquement avec un jeton destiné à son identifiant. Les bases ne sont ni déplacées ni purgées automatiquement |

Le lot 0 n'implémente pas de droits de mutation métier en grâce. Le contrat v2 porte éventuellement `warnAt` et `graceUntil` en secondes Unix, avec bornes cohérentes. Sans borne de grâce signée, aucune durée ne s'applique après `exp`. Le renouvellement est contrôlé côté serveur et refuse le rejeu ou la référence à une licence autre que la courante. Les transitions sont conservées avec les références précédentes dans la base associative. L’extension commerciale et les décisions de transfert inter-instances relèvent du lot 6.
