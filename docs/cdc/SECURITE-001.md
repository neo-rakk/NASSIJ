# SECURITE-001 — Protection des données, sécurité et exploitation

Statut : base retenue D-022. Loi 18-07 modifiée 25-11, et loi 26-02 services de confiance : voir [cadre juridique](../04-CADRE-JURIDIQUE.md). Formalités ANPDP, qualification des responsables/sous-traitants, transferts, conservation, données sensibles et preuve à vérifier par traitement. Aucun hébergement étranger présumé licite.

## Conception et standards

- Instance indépendante, stockage local à l'organisation, portail licences sans données adhérents. Configurer rôles et délégations par périmètre ; contrôle d'accès côté serveur sur chaque ressource, moindre privilège, comptes nominatifs, MFA pour rôles sensibles, sessions et récupération sécurisées, révocation à fin de mandat, pas de compte admin omnipotent métier.
- Distinguer identité, représentant légal, personne de contact et payeur ; données mineurs et santé accessibles uniquement si nécessité et autorisation. Minimiser pièces/NIN, vérifier base juridique, consentement approprié si nécessaire, preuve de représentation, droit à l'image, restriction des accès en litige. Droits d'information, accès, rectification/opposition/effacement selon régime et obligations d'archives ; pas de suppression contraire à une conservation obligatoire.
- Journal d'audit protégé, daté, distinct des données métier, consultation habilitée, aucune donnée sensible inutile (ni secret/token). Dossier de preuve avec version, acteur, décision, pièce et horodatage. Validation interne distincte d'une signature qualifiée, prévoir intégration d'un service habilité si requis.
- TLS, secrets hors dépôt, clés séparées, chiffrement sauvegardes, stockage privé des pièces, contrôle types/taille et fichiers malveillants, protection injections/CSRF/brute force, contrôle dépendances, correctifs et procédure incidents. Pas de collecte de données carte.
- Cible OWASP ASVS 5 niveau 2 (vérifications documentées) et WCAG 2.2 AA ; français/arabe RTL, mobile, clavier, formulaires et contrastes. Standards volontaires de conception, pas de certification.
- Installation guidée, diagnostic prérequis, configuration et clés propres à instance, migrations versionnées et sauvegarde préalable, retour arrière documenté, tests d'intégrité, restauration périodique vérifiée, export ouvert des données et pièces. Politique de conservation et fréquence de sauvegarde selon risque, obligations et contrat ; ne pas inventer RPO/RTO garantis.
- Mutualisé Node.js/cPanel : vérifier runtime maintenu, démarrage/restart, base transactionnelle, stockage persistant non public, tâches planifiées, TLS, mail, quotas, webhooks, sauvegarde/restauration, journaux, migration ; aucune dépendance obligatoire à Redis, conteneurs permanents, service SaaS payant ou workers impossibles sur la cible. VPS/serveur propre : même socle et mêmes contrats, configuration adaptée. Aucun déploiement incompatible vendu.
- CI dès autorisation du code : tests unitaires, intégration DB, parcours bout en bout, permissions négatives, concurrence, installation sur chaque cible, migration avec données existantes, restauration, contrat serveur licence, analyse dépendances/secrets et tests de code inutilisé. Jeux de données fictives, pas de données personnelles réelles ni cas EGCSO codés en dur.

## Recette et preuves

Registre des traitements et finalités, matrice des accès et durées, formalités et contrats applicables, tests ASVS et accessibilité, tests d'isolement familial/sections, vérification accès après mandat, sauvegarde restaurée, export complet, migration sans perte, panne centrale, incident et retour à une version compatible. Qualifier contraintes du serveur et les procédures réelles avant promesse contractuelle.

## Consolidation du lot 0

Le lot 0 ajoute un compteur persistant par identifiant de compte normalisé en plus de la limitation HTTP, une configuration explicite des adresses de proxy approuvées et un export technique journalisé. L'enrôlement MFA, le recouvrement des accès et les mandats relèvent du lot 1. Voir [qualification](../architecture/qualification-hebergement.md).

## Implémentation du lot 1

L’identité nominative, la vérification TOTP avec anti-rejeu, la récupération avec preuve et l’export d’archives soumis à mandat sont documentés dans la procédure du lot 1. Les audits complets et la restauration sur infrastructure réelle restent des portes de qualification. Voir [le lot 1](../architecture/lot-1-identite.md).

## Localisation exclusive en Algérie (décision du porteur 26/12/2026)

La politique de produit et de contrat NASSIJ interdit l'exploitation sur infrastructure étrangère. Le périmètre comprend bases, fichiers, documents médicaux, journaux, backups, répliques, analyses et services traitant des données personnelles, ainsi que support et messagerie transactionnelle lorsque ces services manipulent des données utilisateurs. Pas de service tiers externe traitant ces données sans respecter la politique ; préférer services locaux et désactiver les flux non nécessaires (télémétrie, CDN/proxy avec traitement, IA externe, diagnostic). Examiner les éventuels flux sortants, sous-traitants et accès de support ; un accès depuis l'étranger ne doit pas être assimilé sans examen à un hébergement à l'étranger. Prévoir export et réversibilité licites, sans transfert étranger implicite. Voir [conditions de commercialisation](COMMERCIAL-002.md) et [H13](DEPLOIEMENT-001.md).

Cette politique réduit les risques liés aux transferts internationaux visés notamment à l'art.44 de la [loi 18-07](https://www.joradp.dz/FTP/JO-FRANCAIS/2018/F2018034.pdf), modifiée par la loi 25-11. Elle ne dispense pas de qualifier le droit applicable, les traitements, formalités ANPDP, représentants des mineurs, minimisation, sécurité, accès, droits, conservation, DPO, registre et incidents. Aucun engagement de conformité exhaustive fondé seulement sur la localisation.


## Reprise D-122 — accès individuel et conservation

L’export JSON `/api/v1/identity/me/export` est dérivé uniquement du compte individuel connecté, sans sélecteur de personne ni habilitation statutaire requise. Il contient l’identité, le compte courant, les adhésions, l’historique civil et des demandes familiales concernant le sujet, l’état de l’identification et l’historique des bases enregistrées, les inscriptions rattachées et métadonnées de leurs pièces. Ni données des personnes représentées, ni réponses libres ou contacts du foyer, ni contenu binaire, NIN, empreinte du NIN, secrets ou identifiants de session. Le téléchargement est journalisé et non mis en cache ; la licence expirée ne l’interdit pas. Il ne constitue pas un export exhaustif de tous les traitements : autres pièces, données et rectifications restent à traiter avec l’organisation, sans supprimer l’accès existant aux espaces métier.

La conservation des pièces de candidature réemploie `document_retention`, la file des dossiers clos et la commande `application.purge-documents` existantes. Aucun délai par défaut : la purge due exige une catégorie et une durée configurées, un dossier refusé ou retiré et la date de clôture de son état courant. Elle conserve la trace de la pièce, ne contourne pas les habilitations et reste possible après expiration de licence. La qualification des règles et exceptions de conservation, l’exercice intégral des droits, l’audit ASVS 5 niveau 2 et l’exploitation réelle restent ouverts.
