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
