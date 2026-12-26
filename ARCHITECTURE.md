# Architecture technique de référence — NASSIJ

Référence 1.0 de préparation. Le lot 0 applique les [choix techniques](docs/architecture/ADR-001-pile.md) et les [procédures de recette](docs/architecture/lot-0-exploitation.md). Applique [CDC directeur](docs/cdc/CDC-DIRECTEUR.md), [SOCLE-001](docs/cdc/SOCLE-001.md), [DEPLOIEMENT-001](docs/cdc/DEPLOIEMENT-001.md), [LICENCE-SRV-001](docs/cdc/LICENCE-SRV-001.md) et [Règle 0](docs/03-PRINCIPES-DIRECTEURS.md). Les choix dépendant d'un essai réel restent conditionnels ; aucune compatibilité n'est encore certifiée.

## 1. Frontières système

```mermaid
flowchart TD
  R[Depot NASSIJ] --> A[Application associative]
  R --> B[Serveur commercial et licences]
  R --> C[Contrats versionnes et tests communs]
  A --> D[Instance association A]
  A --> E[Instance CSA B]
  D --> F[Base et stockage prives A]
  E --> G[Base et stockage prives B]
  B --> H[Base commerciale et cle privee]
  B -. Licence signee et paquet .-> D
  B -. Licence signee et paquet .-> E
  C --> A
  C --> B
```

Une instance = une entité juridique, plusieurs sections. Pas de SaaS multitenant central obligatoire. Isolation physique/logique par base, stockage et secrets indépendants. Les modules actifs sont choisis par profil et objet statutaire, indépendamment des offres commerciales. Les échanges licence ne transportent que des identifiants techniques opaques, métadonnées minimales et droits ; aucune recherche transversale d'adhérents, aucun accès aux dossiers. NASSIJ Connect est hors V1.

## 2. Architecture et choix techniques

| Domaine | Choix de référence | Validation restante |
| --- | --- | --- |
| Organisation | Monorepo, deux applications déployables séparément ; monolithes modulaires | Choix outillage de workspace à qualifier |
| Langage | TypeScript côté serveur et client pour contrats typés | Versions stables à fixer et verrouiller au lot 0 |
| Runtime | Node.js ; 22 comme cible de recette initiale, runtime maintenu à la livraison | Test sur cPanel cible et VPS |
| Serveur | HTTP/HTTPS via processus Node, compatible Passenger/Node.js Selector et reverse proxy VPS | Framework léger et adaptateur retenus après essai |
| Client | Web responsive, composants accessibles, bundles statiques lorsque possible ; rendu serveur minimal si nécessaire au public | Framework UI après preuve de build et déploiement |
| DB | MySQL ou MariaDB transactionnel InnoDB, contraintes SQL, transactions et migrations versionnées | Choisir moteur/version de référence et qualifier compatibilité réelle ; pas deux branches métier |
| Stockage | Système de fichiers persistant privé, abstraction de stockage, métadonnées en DB | Quotas, chemins, permissions et restauration |
| Tâches | File durable en DB, cron, verrouillage et reprise idempotente | Fréquence et capacités réelles |
| Authentification | Comptes locaux, sessions sécurisées, MFA rôles sensibles, hachage de mots de passe adapté, récupération contrôlée | Bibliothèques maintenues, tests contre risques ASVS |
| Paiement et mail | Adaptateurs prestataires autorisés / SMTP, sans dépendance payante obligatoire | Contrat réel et intégration contrôlée |
| Distribution | Artefacts signés, build CI, vérification locale de licence, API versionnée | Contrat, gestion de clés et compatibilité |
| CI | GitHub Actions, analyse statique, tests sur DB réelle et parcours end-to-end | Workflows à créer après autorisation |

Le framework, l'ORM éventuel et versions exactes ne sont pas fixés arbitrairement. Lot 0 : documenter un ADR par choix, comparant cPanel sans root, maintenance, sécurité, portabilité, tests, build, dépendances et coût ; préférer la solution la moins complexe qui prouve les critères. Pas de Redis, Docker, WebSocket, worker permanent, Supabase/Vercel ou API SaaS requis. Docker peut servir en CI/VPS si utile, jamais à rendre cPanel incompatible. Ne pas imposer à l'hébergeur la compilation lourde : utiliser un artefact construit dans CI si nécessaire.

## 3. Arborescence cible

| Chemin | Responsabilité |
| --- | --- |
| apps/nassij/ | Application métier, site public et espaces privés |
| apps/licence-server/ | Catalogue commercial, comptes clients, commandes, licences, distribution, support |
| packages/contracts/ | Schémas versionnés d'échanges, métadonnées de licence et artefacts, types et fixtures non sensibles |
| packages/shared/ | Primitives techniques réellement partagées ; pas de données ni règles métier couplées |
| tests/ | Contrats et scénarios inter-applications, fixtures fictives |
| docs/ | Documentation et ADR datés |
| scripts/ | Préflight, installation, maintenance, migration, vérification et opérations autorisées |
| .github/workflows/ | CI et livraison contrôlée |

Chaque application porte ses migrations, configuration, stockage, tests métier et artefact de release propres. Les packages partagés n'importent pas les applications. Ne pas créer de répertoires vides pour simuler un avancement.

## 4. Modules et frontières métier

| Module propriétaire | Responsabilités / interfaces |
| --- | --- |
| Installation & profil | Assistant, identité administrative, référentiel réglementaire versionné, capacité/modules, statuts et validation des configurations |
| Identité & habilitations | Personnes, comptes, sessions, rôles, mandats et délégations ; autorisation par action/ressource/état/périmètre |
| Gouvernance | Organes, membres statutaires/votants, réunions, quorum selon règles, résolutions, PV, formalités et passation |
| Adhérents & familles | Dossier stable, adhésion, lien familial, représentation, mutations sur décision habilitée |
| Organisation | Sections, disciplines, activités, catégories, groupes, affectations et mouvements |
| Catalogue & inscription | Campagnes, formulaires/justificatifs, éligibilité, capacité, dossiers et confirmation |
| Workflow transversal | Définitions versionnées, demandes, décisions, étapes, tâche, notification et exécution ; le domaine revalide les invariants |
| Temps & calendrier | Saisons, exercices, mandats et dates d'effet distincts, sessions et présences |
| Finance & tarification | Tarifs, engagements, créances, affectations, encaissements, partie double, budget, fonds, rapprochement, clôture |
| Documents & contenus | Modèles, séquences, justificatifs, archives, CMS, visibilité, références et versions |
| Notification & conformité | File durable, audiences, échéances sourcées, preuves de transmission ; aucune décision par simple échéance |
| Audit & reporting | Événements traçables, vues projetées, contrôles, exports autorisés et agrégats réconciliés |
| Licence locale & exploitation | Vérification signée, droits d'usage, préflight, mise à jour, export et restauration |
| Commercial (app séparée) | Offres, contrats, commandes, paiements commerciaux, droits, licences, distribution et tickets support |

Dépendances : profil/identité/temps/audit en fondation ; workflow utilise identité et permissions ; les opérations d'adhésion et d'inscription appellent règles, organisation et finance via services explicites. Finance est seule source de vérité des créances, allocations et écritures ; CMS ne modifie pas ces tables. Rapports lisent les données de référence ou projections explicites ; un rapport ne réécrit pas la source. Chaque module expose des services et read models, sans écriture directe dans les tables d'un autre module sauf transaction orchestrée par contrat documenté. Pas de dépendance circulaire ni duplication de modèles métier.

## 5. Couches et contrats

- UI (routes publiques, privées et back-office) → API/contrôleurs (validation schéma, auth et politique appliquées) → cas d'usage → domaine → persistance/adaptateurs. Ni logique de pouvoir ou tarification dans les composants UI, ni SQL dans les vues. Erreurs métiers typées, identifiant de corrélation, message localisable sans fuite de données sensibles.
- API HTTP versionnée (p. ex. /api/v1) ; schémas d'entrée/sortie, validation stricte, pagination, filtrage autorisé et changement incompatible explicite. Pas de liste globale accessible en dev seulement. Les écritures sensibles ont un identifiant d'opération, verrou adaptés, contrôle serveur et audit dans transaction. Séparer état de décision, effet métier et notification.
- Intégration fiable : événements durables/outbox pour tâches non transactionnelles (mail, documents, relances), consommateurs idempotents et reprises limitées ; jamais attester une action externe avant preuve. File locale DB/cron, aucun broker externe imposé.
- API licence : formats versionnés, identifiant opaque d'instance, titulaire et droits contractuels, date d'émission/validité et compatibilité ; choix de signature asymétrique et format éprouvé par ADR, identifiant de clé et rotation, vérification locale avec clé publique seulement. Contrat de compatibilité anciens/nouveaux clients, refus licences falsifiées et paquets non vérifiés. Pas de clé privée embarquée, ni de secret client déduit d'un identifiant.
- Poste paiement : webhook signé ou preuve de rapprochement, vérification montant/devise/commande, unicité transaction fournisseur, journal, idempotence ; ne pas prendre le retour navigateur pour preuve. Les montants métier et commerciaux restent dans bases distinctes.

### Consolidation du lot 0

Le socle obligatoire, les exigences par profil, les fonctions métier et les options commerciales suivent des autorités distinctes. Le contrat v2 porte les options commerciales. L’application applique les obligations et interdictions du profil publié sur la base de ses preuves vérifiées. L’export autorisé et son audit restent accessibles en fin de validité. Le renouvellement est atomique et conserve l’ancienne référence.

Voir la [classification](docs/architecture/ADR-002-classification.md), la [confiance des licences](docs/architecture/ADR-003-confiance-licences.md), leur [cycle de vie](docs/architecture/ADR-004-cycle-licences.md) et la [publication des profils](docs/architecture/ADR-005-publication-profils.md).

## 6. Exploitation et qualité

Cible : un processus applicatif par instance, DB transactionnelle, fichiers privés et cron, TLS, secrets hors dépôt. Déploiement atomique ou versionné avec préflight, migration contrôlée et sauvegarde ; distinguer remplacement de code et restauration des données. Ne pas exposer répertoires uploads ni logs. Chiffrement des sauvegardes, politique de rétention et restauration périodique ; objectifs RPO/RTO contractualisés après mesures, pas inventés. Journal de sécurité protégé, minimisé, accès habilité ; erreurs structurées corrélées, surveillance de quotas et tâches échouées.

Les contrôles H01–H12 sont détaillés dans DEPLOIEMENT-001, complétés par [TEST-STRATEGY](TEST-STRATEGY.md). Toute incompatibilité constatée sur un hébergeur doit être corrigée dans le socle ou déclarée dans la matrice des configurations prises en charge, pas masquée. Le portail commercial doit satisfaire D-023 et ses exigences territoriales lorsque applicables ; aucune acquisition ni mise en ligne maintenant.

## 7. Évolutivité

La stabilité des identifiants, API et contrats prépare NASSIJ Connect sans implémenter l'échange global, SSO, annuaire ou stockage central. Les futurs produits de ligues/fédérations sont indépendants ; seules les références d'affiliation nécessaires au club sont gérées ici. Aucune intégration externe ne contourne le profil ou le consentement. Déployer séparément et maintenir compatibilité des artefacts ; ne pas forcer la mise à niveau de toutes les instances lors de chaque publication commerciale.

## 8. Identité et familles

Le [lot 1](docs/architecture/lot-1-identite.md) sépare compte, personne, adhésion, mandat, famille et autorité. Toute mutation métier vérifie le contexte réglementaire et la licence sous le verrou transactionnel du socle. Le mécanisme de reprise locale des archives utilise les comptes nominatifs, le MFA et les mandats sans relever le refus applicatif dû à une publication invalide.
