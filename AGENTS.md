# NASSIJ — Instructions permanentes de travail

## 1. Phase et autorisation

NASSIJ est en phase de cadrage. Ce fichier n'autorise pas à démarrer le code : attendre une demande explicite du porteur précisant le premier lot ou autorisant le développement. La préparation de documents, maquettes conceptuelles et critères de recette est distincte de l'implémentation. Ne pas acheter, déployer, activer de service payant, modifier une production ou engager un contrat sans autorisation correspondante. Une fois le développement autorisé, avancer de façon autonome dans le périmètre demandé ; ne pas multiplier les demandes de validation d'arbitrages ordinaires couverts par la Règle 0. Ne pas conclure qu'une autorisation relative à un autre projet s'applique ici.

## 2. Lire avant d'agir

- [README](README.md), [fondation](docs/01-FONDATION.md), [principes](docs/03-PRINCIPES-DIRECTEURS.md), [décisions](docs/06-DECISIONS.md).
- [CDC directeur](docs/cdc/CDC-DIRECTEUR.md), [index du CDC](docs/cdc/README.md), [référentiel juridique](docs/cdc/JURIDIQUE-001.md), [Règle 0 et arbitrages](docs/cdc/REGLES-001.md).
- [Architecture technique](ARCHITECTURE.md), [modèle de données](DATA-MODEL.md), [stratégie de tests](TEST-STRATEGY.md), [roadmap de réalisation](ROADMAP.md) et [feuille de route de cadrage](docs/07-FEUILLE-DE-ROUTE.md).
- Lire les fiches du domaine concerné et inspecter branche, HEAD, état de travail, migrations et tests existants. Ne pas écraser le travail parallèle. Si contradiction, identifier la source applicable, corriger la documentation ou inscrire l'incertitude ; ne jamais arbitrer silencieusement contre une règle supérieure.

## 3. Règle 0 et périmètre

Législation algérienne applicable et en vigueur → textes réglementaires et statuts licites de la structure → standards métier reconnus → cahier des charges directeur → préférences techniques et ergonomiques. Distinguer obligation vérifiée, règle statutaire, bonne pratique et hypothèse. Conserver source officielle, article, version et date d'effet, profil et contrôle/test. Ne pas inventer formalités, délais, taux, pièces, seuils ou présumer une exonération ; ne pas implémenter une règle réglementaire non qualifiée comme si elle était certaine. Les conditions non vérifiées restent des points bloquants du contrôle concerné, signalés explicitement. Ne pas promettre la conformité avant preuve compétente.

NASSIJ = une entité juridique indépendante par installation, multisections, disciplines et groupes. Associations et CSA exclusivement. Aucun module de gestion des fédérations, ligues ou clubs professionnels. NASSIJ Connect est facultatif et reporté ; aucune fédération d'identité centrale obligatoire. L'accompagnement des bénévoles et responsables dans leurs missions statutaires est aussi important que l'exploitation.

## 4. Invariants obligatoires de conception

- Un socle générique, aucun nom de club ni logique EGCSO/MIHWAR codés en dur. Les profils sont des configurations versionnées, testées sur des organisations fictives distinctes. Pas de fork par client, discipline, offre commerciale ou environnement.
- Séparer socle obligatoire, règles réglementaires, modules métier configurables et options commerciales. Une licence ne contrôle jamais la journalisation, les exercices applicables ou les droits légitimes de lecture et d’export. Toute publication de profils réels et de clés de production est authentifiée par une ancre éditeur distribuée. La qualification ne peut pas être attribuée par l’administrateur technique. Voir les [ADR de consolidation](docs/architecture/ADR-002-classification.md).
- Deux applications autonomes dans le même dépôt : NASSIJ installé chez les clients et serveur commercial/licences. Bases, accès, clés et données séparés. Contrats et tests de compatibilité partagés ; aucun dossier adhérent/famille au serveur de licences. Panne centrale ne doit pas interrompre les opérations autorisées par une licence locale valide. Accès aux archives et export préservés selon la politique contractuelle. Ne pas intégrer NASSIJ Connect maintenant.
- Rôles statutaires, fonctions opérationnelles, mandats, délégations, permissions et périmètres distincts. Contrôles côté serveur sur chaque ressource, pas seulement dans l'interface. Pas de super-administrateur métier implicite ni de contournement via API. Respecter décisions collectives, signatures, séparation des tâches et révocation des droits.
- Identité stable, compte, adhésion, inscription, famille, autorité légale, payeur et dette distincts. Toute mutation familiale nécessite décision d'un responsable habilité, avec preuve et contrôle des droits. Aucune sanction croisée pour impayé d'un membre. Aucune réécriture rétroactive des dettes, paiements ou historiques.
- Réutiliser les moteurs SOCLE-001 : profil/règles, permissions, workflow, catalogue, tarification, comptabilité, documents, temps, audit, notifications, rapports, import/export. Le module métier reste propriétaire de ses invariants ; ne pas créer de moteur universel arbitraire ou de doublon local.
- Comptabilité en partie double, montants exacts, écriture équilibrée, correction tracée, périodes verrouillées, rapprochement et justificatifs ; séparer créance, paiement, affectation, écriture et document. Espèces désactivées tant que l'autorisation applicable n'est pas vérifiée. Respect des fonds affectés. Aucun statut payé sur simple retour navigateur.
- Données minimisées, pièces privées, protection des mineurs et données sensibles, habilitations vérifiées, secrets hors code et journaux. Une validation interne n'est pas une signature légalement qualifiée ; ne pas introduire un mécanisme juridique sans vérifier les conditions.
- Français/arabe avec RTL, mobile, accessibilité WCAG 2.2 AA cible ; charte et contenu publics configurables sans code exposé arbitraire. Les erreurs et refus sont explicables et traduisibles.
- Compatibilité cPanel Node.js mutualisé, VPS et serveur propre dès le socle ; aucun service SaaS payant supplémentaire obligatoire, Docker/Redis/worker permanent non requis. Préflight, migrations versionnées, sauvegarde et restauration testée, réversibilité. Vérifier la réalité de chaque cible avant de promettre sa prise en charge.

## 5. Méthode de réalisation après autorisation

1. Reprendre le lot et les exigences stables ; noter les prérequis et risques. Mettre à jour ROADMAP avec état réel et preuves. Distinguer les contraintes déjà arrêtées des décisions techniques à qualifier.
2. Construire une tranche verticale utilisable : modèle, validation métier, API, droits, interface, tests, documentation. Ne pas créer de fonctionnalités artificielles, fichiers morts, endpoints inaccessibles ou interfaces simulant des actions non opérationnelles. Les fixtures et adaptateurs factices de test restent explicitement isolés.
3. Préférer des changements cohérents et limités, fonctions explicites, contrats versionnés, type-checking, gestion d'erreurs, transactions et opérations idempotentes. Ne pas réimplémenter des règles transversales dans des pages ou scripts. Rechercher les usages réels avant de supprimer ou remplacer un composant.
4. Ajouter les tests positifs, négatifs et de non-régression correspondant au comportement. Exécuter les contrôles du dépôt et joindre des preuves. Aucun contournement de la CI (désactivation de test, seuil artificiellement abaissé, faux succès).
5. Migrations : préserver données et historique ; tester création vierge et migration sur copie fictive, sauvegarde, contrôles d'intégrité, stratégie de retour compatible. Ne pas exécuter sur production ni supprimer des données sans autorisation spécifique.
6. Documentation : conserver décisions et motifs dans docs/06-DECISIONS.md, références et critères de recette dans les fiches CDC, avancement dans ROADMAP.md. Une tâche n'est terminée qu'avec preuve ; reporter explicitement travaux partiels, blocages et limites.
7. Git : travailler sur branche du lot lorsque le code est autorisé ; commits cohérents ; PR et CI verte avant intégration, sans forcer l'historique ni supprimer les branches/travaux d'autrui. Ne pas publier secrets ou données personnelles réelles. L'autorisation de pousser des documents ne vaut pas celle de fusionner du code ou déployer.

## 6. Definition of Done (DoD)

Exigences et tests reliés, fonction réellement accessible aux acteurs autorisés, refus côté serveur pour acteurs non habilités, intégrité et historique démontrés, erreurs traitées, FR/AR et mobile si UI, migration sans perte si applicable, CI exécutée et verte, documentation et ROADMAP mises à jour, limites et preuves externes restantes explicites. Un résultat non testé n'est pas déclaré validé. La conformité globale, la qualification réelle d'hébergement et la commercialisation ont leurs portes distinctes (voir ROADMAP et TEST-STRATEGY).

### Suivi obligatoire des deux axes (D-133)

Mettre à jour EDITIONS-001 et ROADMAP après chaque fusion : T seulement si fonctionnalité implémentée, tests automatisés pertinents réussis et CI verte ; P pour manque logiciel ou de recette, N non livré, H hors périmètre. Qualification réelle indépendante, [issue #86](https://github.com/neo-rakk/NASSIJ/issues/86) : Q0/Q1/Q2/QX. Ne jamais classer P uniquement parce qu'un hébergement, équipement, validation métier ou juridique reste à qualifier. Ne jamais cocher un test non exécuté ni assimiler CI verte à une autorisation de production. Fermer une issue de développement seulement lorsque ses critères logiciels sont satisfaits ; préserver les réserves externes avec référence #86. Finaliser le développement avant pilote, sans repousser les qualifications/autorisation préalables à la collecte ou à la vente.
