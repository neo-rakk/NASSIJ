# NASSIJ — نسيج

Le numérique au service du tissu associatif

NASSIJ est un projet de plateforme autonome de gestion des associations et clubs sportifs amateurs, conçue en priorité pour le contexte algérien. Chaque structure installe sa propre instance et conserve la maîtrise de ses données, y compris lorsqu'elle comporte plusieurs sections et disciplines.

**Hors périmètre :** gestion des ligues et fédérations, réservée à une plateforme distincte future. NASSIJ Connect désigne uniquement la connexion facultative des instances NASSIJ.

**Notre différenciation :** accompagner les bénévoles et dirigeants dans leurs fonctions statutaires autant que simplifier l'exploitation quotidienne. NASSIJ est à la fois un outil de gestion et un assistant de gouvernance associative.

**Deux applications complémentaires dans ce dépôt :** NASSIJ (logiciel installé chez chaque association) et serveur commercial de licences (futur portail commercial cPanel conforme à D-023 ; nassij.com comme vitrine envisagée). Déploiements indépendants ; contrat de compatibilité commun. NASSIJ Connect reste distinct et reporté.

**État : lot 0 audité et intégré. Lot 1 réalisé, soumis à recette et à audit indépendant.**

## Documentation de référence

- [Fondation](docs/01-FONDATION.md) — raison d'être et périmètre initial.
- [Vision et objectifs](docs/02-VISION-ET-OBJECTIFS.md) — utilisateurs, services et évolution fédérée.
- [Principes directeurs](docs/03-PRINCIPES-DIRECTEURS.md) — contraintes de conception.
- [Cadre juridique](docs/04-CADRE-JURIDIQUE.md) — programme d'étude, non encore validé.
- [Architecture fonctionnelle](docs/05-ARCHITECTURE-FONCTIONNELLE.md) — propositions à approfondir.
- [Registre des décisions](docs/06-DECISIONS.md) — décisions actées et questions ouvertes.
- [Feuille de route](docs/07-FEUILLE-DE-ROUTE.md) — avancement du cadrage.
- [Glossaire métier](docs/08-GLOSSAIRE-METIER.md) — vocabulaire de travail.

## Développement et exploitation

- [Compiler, installer et tester le socle](docs/architecture/lot-0-exploitation.md).
- [Configurer et tester l’identité, les accès et les familles](docs/architecture/lot-1-identite.md).
- [AGENTS.md](AGENTS.md) — règles permanentes de travail de Codex et des autres agents.
- [ARCHITECTURE.md](ARCHITECTURE.md) — architecture technique et frontières des deux applications.
- [DATA-MODEL.md](DATA-MODEL.md) — modèle conceptuel, relations et invariants.
- [TEST-STRATEGY.md](TEST-STRATEGY.md) — stratégie CI, cas de recette et portes de validation.
- [ROADMAP.md](ROADMAP.md) — réalisation par lots et suivi des preuves.
- [CDC directeur V1](docs/cdc/CDC-DIRECTEUR.md) — référence fonctionnelle.

## Cahiers des charges par domaine

Les idées et besoins exprimés au fil des discussions sont classés dans [l'index des exigences](docs/cdc/README.md).

La fondation et le registre des décisions priment sur les propositions de travail. Les choix techniques et les règles juridiques détaillées restent à étudier. Le mandat actuel porte sur le lot 1, après clôture du socle.
