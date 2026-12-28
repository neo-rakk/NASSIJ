# CARTES-001 — Cartes, présence et contrôle d’accès

Jalon V1.1. Référentiel produit : [issue #47](https://github.com/neo-rakk/NASSIJ/issues/47). La CI vérifie la recette technique. L’ouverture de la collecte et l’installation commerciale exigent la qualification prévue au [CDC directeur](CDC-DIRECTEUR.md).

## Socle commun

- Le menu Cartes présente le dossier personnel, les personnes sous représentation active et les dossiers administrables par un titulaire de membership.manage. La personne qui paie sans pouvoir de représentation conserve son accès financier.
- Le remplacement de photo passe par un dépôt limité, un décodage borné côté serveur, une normalisation d’orientation et un encodage WebP carré sans EXIF. Le dérivé en attente est distinct du dérivé approuvé. Le bureau valide la version soumise, refuse avec motif, demande un remplacement ou retire les photos. Un changement de représentant ferme son accès courant. La politique de traitement en production est requise via NASSIJ_CARD_PHOTO_POLICY.
- La carte est liée à une adhésion existante et reçoit une date de fin explicite. Elle peut être remplacée, déclarée perdue ou révoquée. Le lien QR à l’impression ne fournit aucune donnée nominative. Les opérateurs doivent confirmer l’identité de la personne présentée.
- Le QR identifie une carte par un identifiant aléatoire authentifié avec la clé d’identité de l’installation. Le changement d’offre ne change pas le code. Le remplacement invalide l’ancien QR. Aucun QR n’est transmis au serveur de licences.
- L’impression utilise la fiche numérique et la charte publique lorsqu’elle est définie. Utiliser l’échelle 100 % pour CR80. Depuis le bureau, la commande d’impression groupée génère la planche A4. Le navigateur peut l’enregistrer en PDF. Vérifier la taille et la lisibilité sur l’imprimante retenue.
- Le droit organisationnel cards.verify permet uniquement la vérification simple sans journal de fréquentation nominative. Le QR se lit à la caméra, depuis une image ou par saisie du code lu.

## Exploitation Pro

- ED-025 contrôle le pointage par carte, le contrôle d’entrée et le contrôle des installations. Le pointage d’une séance reprend le même contrôle de séance et d’affectation que la saisie manuelle. Un deuxième scan ne remplace jamais une présence ou une rectification existante.
- Une arrivée en réunion s’inscrit dans un registre provisoire limité à l’organe habilité. Le contrôle statutaire et la validation du quorum suivent le processus de gouvernance existant.
- L’entrée événementielle exige une inscription confirmée à la campagne et une vérification dans sa période. Un droit consommé ne s’utilise qu’une fois pour cette personne, même avec une carte remplacée.
- Les droits cards.access.manage et cards.access.check autorisent séparément l’administration des points et le contrôle. Chaque poste appartient à une zone, possède un créneau journalier à l’heure d’Algérie et vise tous les adhérents actifs, une personne, un groupe ou une campagne. Le contrôle manuel requiert une référence et les mêmes critères d’éligibilité.
- Un administrateur crée un terminal lié à un seul poste et reçoit le jeton une fois. Le terminal appelle POST /api/v1/cards/reader par HTTPS avec le jeton Bearer. Le JSON contient requestId (UUID), at (ISO UTC, écart maximal de 90 secondes) et code. L’équipement agit uniquement si allowed est vrai et replayed est faux. Un rejet, une indisponibilité, une réponse non conforme ou une répétition n’ouvrent rien. La sortie de sécurité reste indépendante.
- La politique NASSIJ_CARD_ACCESS_RETENTION_DAYS est requise en production. La recette utilise 30 jours par défaut. La purge est bornée et s’exécute à chaque opération d’accès. Le rapport de fréquentation F1a, réservé à cards.access.manage et ED-025, filtre les décisions conservées par période glissante (7, 30 ou 90 jours), zone exacte et poste. La durée de lecture ne dépasse jamais la politique de conservation. Il ventile les autorisations et refus par jour, heure d’Algérie et motif de refus. Il compte des décisions, pas des personnes uniques ni des passages physiques ; aucun identifiant de personne, QR, jeton, référence manuelle ou détail nominatif n’est retourné. Le rapport HTML FR/AR et la route authentifiée GET /api/v1/cards/statistics partagent la même lecture sans stockage supplémentaire. Les limites de sélection des postes sont signalées. Les équipements et la charge réelle restent à qualifier.

## Recette

Vérifier l’association Gratuit, le CSA Pro et la transition sur la même instance, le remplacement et la révocation, la lecture réelle du QR, une image malformée, le refus d’un tiers, la représentation, le double pointage, un terminal révoqué et la répétition d’une décision. Qualifier les équipements réels et la procédure manuelle sur site.


## Lecteurs en mode clavier — D-122

Le champ Code lu accepte les lecteurs USB/Bluetooth configurés comme clavier (HID) ; un lecteur terminant la saisie par Entrée soumet le formulaire courant. Après vérification simple, le champ est vide et reprend le focus ; après un scan Pro, le contexte sélectionné est conservé uniquement s'il reste dans les choix autorisés, le formulaire reste ouvert, le champ est vide et reprend le focus. Une tentative de lecture d'image ou de caméra efface le code précédent avant de lire le nouveau. Recette navigateur par émulation clavier ; qualification sur matériel réel toujours requise. Les habilitations et l'API de terminaux restent inchangées.


## Comptes dédiés au scan (D-132)

Les comptes de scan sont des comptes nominatifs distincts de type `scanner`, sans lien `account_person`, ni mandat ou droit métier hérité. Ils sont créés par un titulaire des habilitations organisationnelles `membership.manage` **et** `access.delegate`, par invitation temporaire et activation MFA réutilisant le moteur d'identité. Ce choix d'habilitation technique ne crée aucune compétence statutaire. Révocation possible même après expiration de licence ; l'invitation et les sessions sont invalidées. Les autres espaces refusent ce rôle côté serveur.

Le compte désigné pour Gratuit est unique par organisation. En Gratuit, ce seul compte est opérationnel et ne fait que l'identification simple. Toute deuxième création est refusée quand le compte unique existe, même si son invitation est en attente ; les créations concurrentes sont sérialisées. Pro n'a pas de plafond commercial de comptes de scan ; le compte désigné reste le seul utilisable lors d'un déclassement volontaire vers Gratuit, les autres comptes étant conservés mais bloqués pour les scans et l'activation tant que la licence ne le permet pas. Le choix explicite du compte réservé reste modifiable par le gestionnaire habilité. Aucune suppression des comptes historiques. Les capacités Pro paramétrables (pointage, admission, accès) sont ajoutées au rôle dédié dans B3 ; les fonctions existantes des opérateurs habilités ne changent pas. Aucun accès à un dossier, aucune action de gestion et aucune autorité statutaire n'est conférée par ce rôle. La vérification ne constitue pas une preuve de passage physique.


## Affectations de contrôle Pro — B3 (D-132)

Un compte de scan Pro peut recevoir des affectations explicites à une séance, une campagne d'activité/événement ou un point d'accès ; l'identification simple reste paramétrable indépendamment. L'administrateur du compte doit détenir en plus l'habilitation métier adéquate (`activities.manage`, `registration.decide` ou `cards.access.manage`) pour ajouter l'affectation. Son retrait ne dépend pas de la licence. Les moteurs existants restent seuls maîtres des conditions de séance, présence, inscription et entrée, horaires, zones et révocations. Le compte ne reçoit aucun droit de gestion, aucun accès à l'API métier générale, aucune possibilité de présence manuelle, de modification d'inscription ou de gestion de point. Le pointage statutaire des réunions reste réservé aux opérateurs disposant des habilitations statutaires existantes ; ce rôle ne les acquiert pas.

L'affectation exacte est vérifiée à chaque scan côté serveur dans la transaction du moteur correspondant ; une action hors périmètre ou après retrait est refusée. En Gratuit, aucun contrôle Pro n'est utilisable même par le compte réservé, et l'identification simple est disponible pour ce compte indépendamment du réglage Pro conservé. Le choix des cibles est recherchable, limité à 100 résultats par type avec message explicite, sans plafond commercial du nombre de comptes ou d'affectations. Les contrôles sont recettés sur données fictives ; les équipements réels restent à qualifier.
