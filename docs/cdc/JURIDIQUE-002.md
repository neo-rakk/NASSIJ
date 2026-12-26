# JURIDIQUE-002 — Qualification réglementaire et plan de recette

Date de revue documentaire : 26 décembre 2026. Mandat du porteur : consolider la réglementation indépendamment du développement, loi puis standard métier, configuration locale lorsque licite. Périmètre : associations algériennes et CSA, une entité juridique par installation. Ce document complète [JURIDIQUE-001](JURIDIQUE-001.md) et [REGLES-001](REGLES-001.md), ne remplace pas le droit en vigueur ni une validation professionnelle. Pas de publication signée, d'attestation de conformité ou de modification de code par ce mandat.

## Méthode et classement

- L : exigence légale/réglementaire impérative ; non modifiable localement.
- E : paramètre encadré, avec bornes et conditions issues du référentiel signé.
- S : disposition laissée aux statuts/règlement intérieur ; valeur locale avec preuve de décision compétente.
- M : standard métier proposé par défaut, modifiable sans violer L/E/S.
- C : configuration libre dans le périmètre licite.
- I : incertitude (texte, applicabilité, date d'effet, interprétation, preuve) à résoudre ; jamais assimilable à C. Le contrôle concerné reste non qualifié.
- V : passage identifié dans source officielle et lu lors de cette revue ; ne signifie pas texte consolidé exhaustivement ni publication qualifiée.
- R : référence identifiée mais revue détaillée ou consolidation restant à établir. Les normes métier relèvent de la conception (D), pas du droit.
- Une même exigence peut combiner L et S ou E : séparer le contrôle légal de la valeur locale. La preuve de recette n'est pas la preuve d'une obligation réelle accomplie.

Le document [CONFIG-REGLES-001](CONFIG-REGLES-001.md) spécifie les droits et le cycle de vie. Chaque ID ci-dessous doit être rattaché aux tests de sa réalisation ; les tests indiqués sont à écrire ou à rapprocher des tests existants, pas des résultats exécutés. Les passages officiels sont reformulés, pas reproduits ; pour éviter les erreurs de colonnes, consulter l'image originale et l'édition arabe en cas de doute.

## Sources et état

| Code | Référence officielle | Revue / consolidation |
| --- | --- | --- |
| A | [Loi 12-06, JO 02/2012, p.28–35](https://www.joradp.dz/FTP/JO-FRANCAIS/2012/F2012002.pdf) ; [procédure ministère Intérieur](https://interieur.gov.dz/2023/12/12/procedure-de-creation-dassociation/) | Articles ciblés lus ; rechercher textes postérieurs, régimes spécifiques et instructions à date d'activation. |
| B | [Loi 13-05, JO 39/2013](https://www.joradp.dz/FTP/jo-francais/2013/F2013039.pdf) ; [ordonnance 23-01, JO 52/2023](https://www.joradp.dz/FTP/JO-FRANCAIS/2023/F2023052.pdf), [approbation loi 23-16, JO 70/2023](https://www.joradp.dz/FTP/jo-francais/2023/F2023070.pdf) | Art.75–77 identifiés ; modificatif 2023 ne liste pas ces articles ; autres dispositions sportives à consolider. |
| C | [Décret 15-74, JO 11/2015, p.21–29](https://www.joradp.dz/FTP/jo-francais/2015/F2015011.pdf) ; [décret 16-241, JO 55/2016, p.4–5](https://www.joradp.dz/FTP/jo-francais/2016/F2016055.pdf) | Statut-type et articles ciblés lus ; 16-241 modifie notamment la restriction des subventions. Vérifier éventuels autres modificatifs. |
| D | [Loi 23-01, JO 08/2023](https://www.joradp.dz/FTP/JO-FRANCAIS/2023/F2023008.pdf) ; [loi 25-10, JO 48/2025, p.4–13](https://www.joradp.dz/FTP/JO-FRANCAIS/2025/F2025048.pdf), modifiant 05-01 | Art.5 bis 4/5 et 8 bis identifiés ; vérifier actes d'application et régime spécifique des fonds. |
| E | [Décret 26-163 du 20/04/2026, JO 32/2026, p.4–16](https://www.joradp.dz/FTP/JO-FRANCAIS/2026/F2026032.pdf) | Art.2, 7, 8, 12, 13, 26, 29 et formulaire associations identifiés. Remplace 23-429. Revue détaillée des autres articles et modalités CNRC requise. |
| F | [Loi 18-07, JO 34/2018](https://www.joradp.dz/FTP/JO-FRANCAIS/2018/F2018034.pdf) ; [loi 25-11, JO 48/2025, p.14–18](https://www.joradp.dz/FTP/JO-FRANCAIS/2025/F2025048.pdf) | Art.8–9, 41 bis, 41 bis 2 et 45 bis 8–9 lus ; autres dispositions et démarches ANPDP à consolider. |
| G | [Loi 26-02, JO 14/2026](https://www.joradp.dz/FTP/JO-FRANCAIS/2026/F2026014.pdf) | Art.7 identifié ; dispositions transitoires et prestataires qualifiés à vérifier. |
| H | [Loi 18-05, JO 28/2018](https://www.joradp.dz/FTP/JO-FRANCAIS/2018/F2018028.pdf) | Art.6–8 lus ; revue complète contrats, statut vendeur, formalités et moyens de paiement requise. |
| I | [Loi 07-11, JO 74/2007](https://www.joradp.dz/FTP/jo-francais/2007/F2007074.pdf) ; [DGI, codes fiscaux](https://www.mfdgi.gov.dz/fr/a-propos/actu-fr/codes-fiscaux-fr) | Références reprises de JURIDIQUE-001 ; plan détaillé et fiscalité à qualifier sur texte consolidé avec comptable. |
| J | [Ordonnance 03-05, WIPO Lex](https://www.wipo.int/wipolex/fr/legislation/details/1194) | Référence reprise ; durée de droit d'usage et régime contractuel/commercial à examiner, pas de plafond déduit de la durée de protection. |
| K | [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) ; [WCAG 2.2](https://www.w3.org/TR/WCAG22/) | Standards volontaires choisis par le projet, pas des obligations générales algériennes présumées. |

## JUR-01 — Profils de droit commun (lot 0)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q01-01 | A art.2,6–8 ; V | L/E | Distinguer nature juridique, portée territoriale et objets autorisés. Reprendre la matrice des 4 portées de JURIDIQUE-001 (10/15/21/25 fondateurs ; couverture 2 communes, 3 wilayas, 12 wilayas selon cas), uniquement constitution. | Dossier constitutif ; ne pas bloquer un membre existant car un fondateur est parti. |
| Q01-02 | A art.7–12 ; V/R | L | Associer récépissé, siège, statuts, représentants et autorité de dépôt ; conserver dates et pièces. Ne pas faire passer un délai de l'administration pour une obligation de l'association. | Installation sur dossier réel ; examen des cas sans récépissé et régimes particuliers. |
| Q01-03 | A art.27–28,48 ; V/R | L/S/I | Objet/statuts déterminent activités ; régimes spéciaux à qualifier séparément ; aucune catégorie culturelle ou caritative ne devient automatiquement une nouvelle forme juridique. | Test associations de deux objets, refus activité incompatible ; régime spécial indisponible sans qualification. |

## JUR-02 — CSA et sections (lots 0,2,3)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q02-01 | B 75–76, C décret 2–4 ; V | L | CSA non lucratif, avis sports préalable à agrément. Unisport : une discipline ; omnisports : au moins deux sections sportives. Art.77 B et catégories jeunes à articuler sans confondre discipline, section statutaire, groupe opérationnel. | Avis/agrément ; test création/suppression section et transition de profil, sans suppression d'historique. |
| Q02-02 | C annexe 4,6,16 ; V | L/E | Affiliation, discipline et territoire ; section statutaire créée/supprimée via organe compétent, pas un simple réglage de groupe. | Références licences/affiliations et décision ; interdiction de gestion interne ligue/fédération. |

## JUR-03 — Gouvernance (lots 1,2)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q03-01 | A 25–28 ; V | L/S | AG et exécutif, droits de vote, modalités, mandats, majorités et quorum définis par statuts licites. | Deux statuts différents ; changement versionné et refus de contradiction. |
| Q03-02 | A 18 ; V | L | Déclaration à autorité compétente des modifications statutaires et changements exécutifs, au plus tard 30 jours après décision. Opposabilité aux tiers à distinguer de l'effet interne : publication dans quotidien national selon le texte. | Deux preuves séparées (notification, publication), horodatage ; aucun email ou clic interne ne présume publication. |
| Q03-03 | A 19 ; V | L | PV de chaque AG et rapports annuels concernés à transmettre à l'autorité compétente dans les 30 jours de leur adoption. | Tâches distinctes, déclencheur adoption ; preuve de dépôt par document. |
| Q03-04 | C annexe 4, p.23–24 ; V visuel | L | Déclarer changements d'administration, organes, statuts et siège aux ligues/fédérations d'affiliation, services de wilaya/commune compétents et administration locale des sports dans les 15 jours suivant le changement. Ne remplace pas Q03-02/03. | Une échéance par destinataire et événement ; vérifier article 4 et non 13. |
| Q03-05 | C annexe 13–15 ; V | L/E | Organes du CSA, catégories statutaires AG, validation de la liste par administration locale sports ; maximum 10 membres d'honneur délibérants/électeurs ; directeur technique et médecin consultatifs ; particularités sections omnisports. | Liste validée et instantané ; test 11 honoraires votants et vote consultatif refusés. |
| Q03-06 | C annexe 16 ; V | L/S | Compétences de l'AG : budget/comptes, élections, cotisations, patrimoine, dons/legs, sections, commissions et CAC, statuts/RI. | Décision compétente exigée ; aucun administrateur technique ne peut la remplacer. |
| Q03-07 | C annexe 17–18 ; V/I | L/E | AG ordinaire au moins annuelle ; extraordinaire à initiative du président ou demande de 2/3 des membres statutaires. Procédure conflit interne et convocation art.18 à préciser sur édition arabe. | Fréquence et demande/décision ; pas de règle de convocation litigieuse inventée. |
| Q03-08 | C annexe 19 ; V/I | L/I | Valeurs mentionnées 15 jours AG ordinaire et 8 extraordinaire ; le texte français emploie un délai maximal. Vérifier sens exact, point de départ, mode et calcul calendaire avec édition arabe et revue compétente avant contrainte. | Ne pas coder arbitrairement délai minimal/24h ; preuves convocation et réception séparées. |
| Q03-09 | C annexe 20 ; V | L | Première AG : présence de 2/3 des membres statutaires ; si échec, seconde convocation adressée au plus tard dans les 8 jours, délibération selon membres statutaires présents. | Test arrondi du quorum, absence non représentable par hypothèse, seconde convocation non confondue avec tenue. |
| Q03-10 | C annexe 21 ; V/I | L | Majorité simple exprimée, prépondérance président en cas d'égalité, scrutin secret pour bilans moral/financier. Articulation scrutin secret/égalité à qualifier, jamais de dé-anonymisation. | Décompte et voix sans liaison personne/bulletin ; refuser mode ouvert pour bilans. |
| Q03-11 | C annexe 22,24,28,46 ; V | L | Président et bureau élus séparément pour 4 ans renouvelables ; scrutin secret pour membres bureau ; vacance président constatée et intérim premier vice-président maximum 45 jours, AG extraordinaire pour durée restante. | Élection vs répartition fonctions, date vacance, mandat successeur borné ; aucune limite de renouvellement inventée. |
| Q03-12 | C annexe 26 ; V/I | L/E | Bureau : outre président et responsables élus des sections concernés, 5–7 membres élus au sein de l'AG ; répartition des fonctions par président. Plafond VP formulé 2 à 3, interprétation unisport/omnisports à vérifier. | Compter les catégories distinctes, ne pas imposer un total unique ; SG/trésorier non assimilés à élection directe. |
| Q03-13 | C annexe 27,29–32 ; V | L/S | Bureau au moins deux séances ordinaires/mois ; extraordinaire président ou majorité absolue ; décisions majorité des membres, prépondérance président à égalité. Rejet des bilans : vote distinct selon art.31, pas révocation automatique ; RI précise modalités. | Échéances périodiques, décision vote distinct, gestion continuité. |
| Q03-14 | C annexe 23,33–36 ; V | L/S | Président, SG, trésorier, commissions : fiches mission et calendrier ; distinguer fonction, habilitation et délégation. | Dashboard par mandat, tâches courrier/inventaire/archives/adhérents/PV, contrôle des fonds et cosignature, preuve ; délégation ne change pas compétence légale. |
| Q03-15 | C annexe 39–48 ; R/V partiel | L/S/I | Section et conditions d'élections à détailler ; art.47 cotisation à jour pour électorat/éligibilité, sans assimilation paiement à droit de vote automatique. | Liste électorale à date, personne pratiquante non votante, non-paiement individuel, preuve du statut ; procurations à qualifier. |

## JUR-04 — Adhésions et discipline (lots 1,3,4)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q04-01 | A 27–28 ; V | S/L | Conditions d'entrée, retrait, radiation et exclusion par statuts non discriminatoires ; identité ≠ adhésion ≠ activité ≠ compte. | Demande, preuve d'instruction/décision, recours selon règles, aucune suppression de dossier. |
| Q04-02 | C annexe 9–12 ; V | L/S | CSA : demande écrite signée, acceptation bureau, paiement cotisation annuelle selon décision AG et délais RI. Distinction inscription sportive et qualité de membre statutaire. | Dossier signé ou preuve valable externe ; enregistrer paiement et approbation séparément ; une activation de compte ne crée pas membre. |
| Q04-03 | C annexe 11–12,49–52 ; V/R | L/S | Démission écrite acceptée bureau, absence/non-paiement selon RI, exclusion AG sur proposition bureau ; suspension temporaire distincte de sanction définitive. Règlement disciplinaire-type à rechercher. | Procédure contradictoire paramétrée, décision compétente, preuve, aucun effet automatique sur autres membres famille. |

## JUR-05 — Familles et mineurs (lots 1,3)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q05-01 | F 8–9 ; V | L | Traitement des données d'enfant avec consentement représentant légal ou autorisation juge selon texte ; révocation, encadrement du périmètre, minimisation. | Représentation prouvée, historique, contestation, accès refusé à payeur sans représentation. |
| Q05-02 | Code civil / Code famille ; R | I/S | Majorité civile, tutelle, divorce, garde, représentation et décisions judiciaires à qualifier ; ne pas extrapoler une limite d'âge d'une discipline sportive. | Dossier humain par situation, aucune autorisation automatique liée au lien de parenté. |
| Q05-03 | D-017/018 ; D | M/C | Compte famille, payeur, bénéficiaire, représentant séparés ; transfert validé par responsable compétent, dette et droits isolés. | N1 tests transfert, réexamen, dette d'un enfant n'affecte pas les autres. |

## JUR-06 — Comptabilité (lot 4)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q06-01 | A 38 ; V | L | Partie double, certification CAC, compte bancaire/financier unique selon texte. Section = budget analytique, pas entité autonome. | Écriture équilibrée, clôture/contrepassation, rapprochement ; mandat CAC et rapport. |
| Q06-02 | C annexe 34,53,55–57 ; V | L/E | Budget CSA consolidé approuvé AG, fonds compte unique, cosignature documents comptables/financiers président et trésorier, justificatifs contrôle. | Séparation préparation, ordonnancement, cosignature, exécution ; modèles et pièces ; pas de signature qualifiée simulée. |
| Q06-03 | I, FINANCE-001 ; R/D | I/M | SCF et plan détaillé à valider selon champ ; exercice statutaire et fiscal, journaux, inventaire, immobilisations et clôture. | Validation comptable/CAC, jeu d'écritures par nature, états et conservation. Pas de régime simplifié substitutif. |

## JUR-07 — Paiements, fiscalité, recouvrement (lot 4)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q07-01 | D 5 bis 5 ; V/R | L/I | Réception espèces soumise à preuve d'autorisation préalable visée dans texte 2023, reste maintenu par modificatif 2025 ; procédure, champ et exceptions à confirmer. | Mode espèces bloqué par défaut pour collecte réelle jusqu'à qualification de l'autorisation ; journaliser incident/report externe sans le masquer. |
| Q07-02 | I / codes fiscaux ; R | I/E | Qualifier CGI, TVA, timbre, exonération, obligation déclarative par nature, période, statut et contrepartie ; aucune taxation/exonération générale inventée. | Profil fiscal daté et avis compétent ; tests limites, arrondis, changement date, facture et avoir. |
| Q07-03 | FINANCE-001 ; D | M/C | Débiteur/bénéficiaire/payeur distincts, paiements partiels/groupés, affectations explicites, anti-doublon, rapprochement ; rappel configurable, pénalité seulement si fondement applicable. | Idempotence, accès individuel, refus paiement fictif, restitution et historique. |

## JUR-08 — Ressources, fonds et bénéficiaires effectifs (lots 2,4)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q08-01 | A 29–37 ; V/R | L/E | Ressources par nature, affectation à objet statutaire, autorisations des financements étrangers/collectes selon cas, restrictions subventions, origine et destination ; préciser régime par opération. | Preuve accord, comptabilité fléchée et rapprochement, rejet transfert prohibé. |
| Q08-02 | C décret art.6–8 modifié 16-241 ; V | L/E | Ne pas appliquer l'ancienne interdiction indistinctement : exception primes/indemnités au deuxième alinéa art.6 ; changement destination soumis à accord, transfert subvention vers professionnel interdit. | Distinguer rémunération/prime/indemnité et source ; vérifier conditions d'éligibilité spécifiques, pas d'autorisation générale. |
| Q08-03 | D 5 bis 4/5 ; V | L | Origines inconnues/illicites des dons et subventions à refuser ; provenance et contrôle documentaire. | Aucun don anonyme accepté comme licite par défaut ; ne pas imposer une qualification d'établissement financier au logiciel. |
| Q08-04 | D 8 bis, E art.2,7–8,12–13,26,29 ; V | L/E | Registre spécial bénéficiaires effectifs, déclaration CNRC sous 30 jours de constitution/enregistrement/agrément ou modification pertinente, confirmation chaque année avant 31 décembre. Registre conservé au moins 5 ans après dissolution (D 8 bis). Informations de base OBNL auprès ministère Intérieur, pas même démarche que CNRC. | Dossier restreint, registre et formulaire E p.15–16, preuve dépôt/confirmation, échéances cumulables avec Q03-02/04. Ne pas déduire bénéficiaire du titre de président ; critères E à examiner ; rectification sur demande, délai art.13 à appliquer après qualification. |
| Q08-05 | E art.13,26 ; V | L | Journaliser accès/consultations et limiter l'usage des informations concernées à la finalité légale. Nom « registre public » ne crée pas accès public aux dossiers personnels. | Accès restreint, traces minimisées, export habilité et non public, conservation dédiée. |

## JUR-09 — Données personnelles (lots 0–7)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q09-01 | F 8–9 ; V | L/E | Finalités, nécessité, droits, conservation proportionnée ; données santé/mineurs restreintes, pas de NIN/selfie automatique. | Registre par traitement, accès, rectification, suppression/archivage selon obligations. |
| Q09-02 | F mod. 25-11, 41 bis/41 bis 1 ; V | L | Désigner délégué à protection des données compétent, coordonnées à communiquer autorité nationale ; gestion de sa mission et formation. Possibilité de mutualiser selon texte. | Désignation et contact, tableau de missions, preuve communication ; ne pas confondre DPO avec admin. |
| Q09-03 | F mod. 25-11, 41 bis 2, 45 bis 6 et suivants ; V/R | L/E | Registre traitement (finalités, bases, catégories, destinataires, sécurité, durées) et registre sous-traitant ; analyse d'impact et carnet opérations selon champ précis à qualifier. | Export autorisé pour ANPDP, traces lecture/consultation/modification adaptées, analyse risque, preuve mesures. |
| Q09-04 | F mod. 25-11, 45 bis 8–9 ; V | L | Incident données : notification autorité au plus tard 5 jours après connaissance, motif retard, suivi et documentation ; sous-traitant informe responsable dès connaissance. Autres notifications à qualifier. | Registre incidents, échéance liée à connaissance et non date supposée de violation, preuve transmission. |
| Q09-05 | F et textes ANPDP ; R | I/E | Formalités préalables, sous-traitants, hébergement/transferts transfrontaliers, santé et autres données sensibles, droits et conditions d'exercice à préciser par traitement. | Aucun envoi Cloud de pièces ou export support sans fondement, preuve et qualification ; test télémétrie et sauvegardes. |
| Q09-06 | K et SECURITE-001 ; D | M | MFA, moindre privilège, sécurité niveau ASVS 2 cible, WCAG AA, supervision et sauvegarde/restauration. | ASVS/WCAG complets, restauration DB + fichiers privés et essai cPanel/VPS avant production. |

## JUR-10 — Documents et signatures (lots 2,5,6)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q10-01 | G art.7 ; V/R | L | Signature électronique qualifiée assimilée à manuscrite ; approbation applicative, empreinte et clé licence ne suffisent pas. | Pièce signée externe vérifiable, cachet/horodatage selon qualification, aucune affirmation abusive. |
| Q10-02 | A 18–19, C annexe 33, E, F ; V/R | L/E | Archives, PV, registres, pièces privées et versions ; conservation par classe (durée spécifique obligatoire si avérée), opposabilité/communication distinctes. | Exports contrôlés, preuves de transmission, suppression sélective sans rupture historique, gel juridique. |
| Q10-03 | WORKFLOW-001 ; D | M/C | Modèles FR/AR configurables, champs et preuves typés ; document officiel et brouillon distincts, numérotation et historique. | Génération sur contexte à date, aucune réécriture PV approuvé. |

## JUR-11 — Activités (lot 3 prioritaire)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q11-01 | A 27, B 77, C annexe 4,6,16 ; V/R | L/E | Catalogue selon objet, affiliation, compétences et décisions ; section statutaire distincte de groupe et discipline ; centre de formation soumis aux conditions applicables. | Association culturelle vs CSA football vs CSA judo ; aucune obligation d'une discipline appliquée à l'autre. |
| Q11-02 | C décret 5, annexe 4 ; V | L | Compétition/manifestation à l'étranger CSA : accord préalable ministre sports et fédération nationale concernée ; assurance et suivi médico-sportif selon règles. | Pièce par obligation et échéance; suivi de validité assurance, pas d'activation de départ sans accord. |
| Q11-03 | B, ordonnance 23-01, règles de ligue/fédération ; R | I/E | Licences sportives, catégories, grades, certificats, sécurité, qualifications encadrement, examens/compétitions et activités réglementées par discipline à qualifier. | Installer un catalogue seulement avec règles applicables prouvées ; modèles de groupes locaux librement ajustables dans bornes. |
| Q11-04 | D-014/015 ; D | C/M | Stages, formations, groupes, capacité, liste d'attente, horaires, lieux, tarifs, inscriptions et parcours, selon compatibilité. | Inscription publique, statut dossier et paiement séparés, ajout/retrait groupe historisé, refus règle obligatoire contournée. |

## JUR-12 — Commercialisation (lot 6)

| ID | Source / état | Classe | Contrôle et paramètre | Preuve / recette à relier |
| --- | --- | --- | --- | --- |
| Q12-01 | H 6–8 ; V/R | L/I | Si activité soumise à loi 18-05, qualification e-fournisseur, immatriculation applicable, site transactionnel .com.dz hébergé en Algérie. nassij.com peut rester vitrine selon qualification D-023. | Vérifier statut réel vendeur, domaine, hébergeur, formalités et contrat avant ouverture ventes. |
| Q12-02 | H 10 et suivants ; R | L/E | Informations offre, commande, preuve consentement/confirmation, paiement autorisé, facture, garanties et conditions. | Contrats et parcours relus, webhook et rapprochement idempotents, pas de numéro de carte stocké. |
| Q12-03 | J, COMMERCIAL-002 ; R/D | E/I/C | Offres 1/5 ans renouvelables, 45 ans envisagés non activables avant qualification ; distinguer droit d'usage, hébergement, MAJ et assistance, export après expiration ; tarifs commerciaux configurables. | Visa contractuel et fiscal, preuve commande, droits locaux non pris en otage. Aucune déduction automatique d'une durée maximale légale. |

## JUR-13 et JUR-14 — Configuration et veille

Voir [CONFIG-REGLES-001](CONFIG-REGLES-001.md) : matrice des droits, versionnement, circuit statutaire, absence de règle vs incertitude, publication signée et mécanisme de veille. Ce document est le complément du CDC, pas un nouveau moteur à dupliquer.

## Portes restant à franchir

- Avant lot 3 : valider la matrice activités/inscriptions et la preuve d'adhésion CSA ; identifier textes d'application sport/discipline ; décider de la tranche de configuration administrative réutilisant le moteur existant. Le lot peut développer les fonctions génériques sous profils de recette isolés, pas activer les opérations juridiquement non qualifiées.
- Avant lot 4 : qualifier SCF, taxes, règlement espèces, financement, signatures comptables et dossiers bénéficiaires effectifs.
- Avant lot 5 : protection données et modèles de preuve/document ; exigences spécifiques aux publications publiques et médias.
- Avant lot 6 : statut et fiscalité du vendeur, e-commerce, durée longue, conditions et preuves de règlement.
- Avant usage réel : vérifier exhaustivement les modifications à la date de publication, version arabe en cas d'ambiguïté, textes d'application, statuts locaux et qualification compétente ; produire les publications éditeur signées après lien contrôles/tests, sans clés réelles au dépôt. Distinguer le visa juridique, la conformité d'une installation et la recette technique. Pas de garantie de conformité absolue.
