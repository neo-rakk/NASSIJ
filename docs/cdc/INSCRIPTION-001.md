# INSCRIPTION-001 — Inscriptions en ligne, adhésions et activités

Statut : besoin validé (D-014), détails et critères à consolider. Source : discussion fondatrice avec le porteur du projet, 25 décembre 2026.

## Exigence exprimée

NASSIJ permet depuis sa landing page les nouvelles adhésions avec gestion du dossier d'inscription et les inscriptions aux activités proposées : stages, formations, passages de grade, etc. Les activités, documents et circuits possibles sont adaptés au profil d'organisation sélectionné à l'installation (INSTALL-PROFIL-001), à l'objet statutaire et aux sections et disciplines applicables. CSA et association culturelle ne disposent pas nécessairement des mêmes activités. La gestion de ligues/fédérations demeure exclue (D-013).

## Identification et consentement (D-IDENTITE-001)

Le parcours d'inscription utilise le moteur commun [IDENTITE-001](IDENTITE-001.md) : NIN personnel vérifié lorsque licite et disponible, consentement selon le fondement applicable, rapprochement sans duplication ni divulgation et validation des identités provisoires. Le représentant légal dispose de son propre NIN ; ne jamais utiliser celui-ci pour identifier ses enfants. À la majorité, réexaminer les droits sans créer une nouvelle fiche ni perdre l'historique.

## Modèle transversal proposé

- Types de demande distincts : candidature à l'adhésion, renouvellement (à valider), inscription à une discipline, stage/formation, événement, passage de grade ou autre activité compatible.
- Campagne ou session d'inscription paramétrable : intitulé, dates, lieu, capacité/liste d'attente si pertinente, conditions d'accès, audience, frais ou gratuité éventuelle, mode de validation, formulaires et pièces.
- Moteur de formulaires/dossiers partagé : tronc commun d'identité et champs spécifiques ; exigences du profil non neutralisables ; pièces réutilisables seulement si valides et nécessaires, accès et durée de conservation appropriés.
- Parcours visiteur, adhérent existant, nouveau demandeur et représentant légal ; permettre la demande pour un enfant sans multiplier les comptes ni les dossiers.
- Distinguer création du compte, demande déposée, adhésion acceptée, et inscription à une activité ; une activité accessible à des non-membres ne confère pas automatiquement la qualité de membre.
- Règles d'éligibilité configurables : statut d'adhérent, âge/catégorie, discipline, niveau/grade préalable, document et disponibilité lorsque pertinents. Aucune règle sportive ou administrative précise n'est déclarée vérifiée sans source.
- Proposition de traitement : brouillon → soumis → dossier à compléter ou en examen → décision acceptée/refusée (liste d'attente éventuelle) → paiement si applicable → inscription confirmée, selon le circuit choisi ; conserver décisions, motifs et historique. Les conditions et ordre du paiement et de la validation restent à définir pour chaque type.
- Demandeur : suivi du dossier, échanges et justificatifs. Agent habilité : file de traitement, dossier et contrôle, retour pour complément, décision et notification. Paiements liés au dossier selon le futur module finances.
- Publication depuis le CMS : seules les offres actives et autorisées sont affichées, visibilité publique ou restreinte selon règles. Accès privé et pièces non exposés publiquement.

## Exemples illustratifs, non liste réglementaire

| Structure / discipline | Campagnes possibles |
| --- | --- |
| CSA football | Adhésions, inscription à une catégorie, stage sportif |
| CSA judo | Adhésions, entraînements, stage, demande de passage de grade si applicable |
| Association culturelle | Adhésions, atelier théâtre ou musique, stage artistique, formation |
| Association scientifique | Adhésions, atelier, formation, conférence |

Le passage de grade est associé aux disciplines concernées et à leurs conditions, pas à tout CSA. L'inscription à une évaluation ne signifie pas que le grade est attribué ; règles et autorités compétentes à vérifier.

## Recette envisagée

- Deux installations de profils distincts offrent des catalogues, formulaires et pièces adaptés sans forks du produit.
- Nouveau demandeur dépose un dossier depuis le site public ; agent habilité peut examiner et demander un complément.
- Un parent peut déposer une demande au nom d'un enfant ; l'adhérent existant réutilise son dossier sans duplication, selon autorisations.
- Activité ouverte aux non-adhérents ne crée pas une adhésion automatique.
- Une activité incompatible avec le profil ou les prérequis ne peut être publiée/validée en contournant le moteur.
- Une offre clôturée, complète ou réservée respecte les règles paramétrées ; accès à la décision et aux justificatifs réservé aux personnes autorisées.

## À préciser

Formulaires et documents exacts par profil, personne habilitée à statuer par type de dossier, gestion des mineurs, dates et quotas, barèmes et paiement, remboursements, conservation, approbation de la publication, délivrance d'attestations, suivi des formations et passages de grade. Étudier les règles statutaires, sportives et de protection des données avant de figer toute obligation.

Références : D-014, WEB-PUBLIC-001, INSTALL-PROFIL-001, futur cahier des charges adhérents/familles et finances.

## Lien avec les groupes (D-015)

Une inscription peut conduire à une affectation dans un groupe compatible, après validation des critères applicables. Ne pas confondre l'inscription à l'activité et cette affectation ; un changement de groupe ne crée pas un nouveau dossier adhérent. Le choix éventuel par l'inscrit, l'affectation automatique ou manuelle, la capacité et la gestion des transferts restent à préciser. Voir [GROUPES-001](GROUPES-001.md).

## Choix du compte (D-017)

L'inscription initiale propose compte individuel ou famille. Le responsable du compte famille peut inscrire plusieurs membres, régler leurs frais et consulter leurs parcours et nouvelles autorisés. Une créance ou restriction propre à un membre ne bloque jamais les autres membres de la famille. Les liens, transferts et droits doivent suivre le modèle [FAMILLE-001](FAMILLE-001.md) sans duplication de dossier ni exposition indue des informations.

Les mutations du rattachement familial et du type de compte associées à un dossier existant suivent la demande et validation humaine obligatoire D-018 ; une invitation ou une action d'inscription ne peut contourner cette validation. Voir FAMILLE-001.

Le socle de demandes, instruction et validations [WORKFLOW-001](WORKFLOW-001.md) est validé (D-019). Le type d'inscription garde ses propres règles d'éligibilité, de dossier, de paiement et de confirmation ; ne pas imposer un circuit manuel à tous les types sans nécessité.

## Application de D-022

Les arbitrages fonctionnels de [REGLES-001](REGLES-001.md) complètent cette fiche et priment sur les propositions historiques incompatibles. Distinguer obligation juridique applicable, statut, standard et configuration. Les textes consolidés, cas limites, matrices granulaires et critères de recette restent à établir ; aucune décision de conception ne vaut certification.

## Moteur unique d'admission (N3-12)

Toute création d'adhésion, par un acte enregistré ou par la confirmation d'un dossier, passe par `identity/admission.ts` : identité interne, habilitation et absence d'intérêt du décideur, litige ou contradiction, adhésion en cours, historique, doublons directs et transitifs, représentation du mineur, justificatif de cotisation d'un club sportif. Un membre connu sous une autre fiche, aujourd'hui ou autrefois, bloque l'admission jusqu'à un verdict enregistré ; rien n'est fusionné. Un renouvellement réutilise la fiche et ajoute une période à l'historique.

Les conditions propres aux statuts (parrainage, avis d'un organe, âge statutaire) ne sont pas encore enregistrées dans le produit : aucune n'est inventée, elles restent à la charge de la structure. Le contrôle financier actuel est un justificatif déclaré ; le lot finance le remplace à cet endroit.

## Inscription depuis le compte (chantier C)

Le compte inscrit sa propre fiche ou un membre qu'il représente, avec l'offre et les contrôles du formulaire public. Le nom et la date de naissance viennent de la fiche ; la date saisie ne sert que si la fiche n'en porte pas. Le dossier désigne la personne : l'acceptation ne peut ni créer une seconde fiche ni en choisir une autre. Une personne n'a qu'un dossier actif par offre. Les numéros d'identification s'enregistrent depuis l'espace prévu, avec son consentement propre.

## Consolidation V1

L’adhésion à l’association relève d’ED-022 et les campagnes des autres activités d’ED-053. Une personne externe suit le même parcours d’identité qu’un adhérent, sans adhésion implicite. Les restrictions peuvent viser les adhérents, les externes, les invités ou une section, un groupe ou une catégorie vérifiée. Les restrictions liées aux dossiers internes se vérifient sur une personne authentifiée ou valablement représentée, puis à la décision. Les codes d’invitation sont transmis séparément du lien, saisis dans le formulaire et conservés sous forme d’empreinte. Les tarifs par public utilisent le barème approuvé du même moteur financier. Le statut retenu pour le tarif correspond à la situation vérifiée lors de l’acceptation du dossier.

Un responsable ouvre un formulaire d’adhésion en mode renouvellement. Le dossier se rattache à une personne ayant déjà été membre et la période à renouveler est figée à l’acceptation. À la confirmation, le moteur d’admission rejoue les vérifications et clôt la période encore en cours à la date d’effet du renouvellement. La nouvelle période commence au même instant. Une modification de l’adhésion entre acceptation et confirmation impose un réexamen. Le renouvellement n’invente ni période statutaire, ni cotisation, ni paiement.
