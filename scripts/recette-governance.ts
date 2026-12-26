// Fictive statutes for tests and recette. Every reference stays unqualified until a legal review.
import type { FrameworkRules } from '../apps/nassij/src/governance/framework.ts';

export function recetteFramework(nature: FrameworkRules['natures'][number]): FrameworkRules {
  const sport = nature !== 'association';
  const both = (fr: string, ar: string) => ({ fr, ar });
  const statute = sport ? 'statut-type-csa' : 'statuts-recette';
  const source = (article: string, code = statute) => ({ code, article });
  const office = (code: string, label: { fr: string; ar: string }, mission: { fr: string; ar: string },
    permissions: ('governance.read' | 'governance.manage' | 'meeting.manage' | 'meeting.certify')[]) => ({
    code, label, mission, seats: 1, electedBy: 'ag', termMonths: 48, interimMaxDays: 45,
    permissions: permissions.map((permission) => ({ permission, scope: 'organisation' as const })),
    source: source(sport ? 'art. 22, 26' : 'art. 10 (fictif)'),
  });
  const chair = { organ: 'bureau', function: 'president' };
  const rules = (majority: 'votes-cast' | 'members-present', secretKinds: ('accounts' | 'election')[], article: string) => ({
    ordinaryNoticeDays: 15, extraordinaryNoticeDays: 8,
    quorum: sport ? { num: 2, den: 3 } : { num: 1, den: 2 },
    secondCall: { maxDays: sport ? 8 : 15, quorumWaived: true },
    majority, chair, castingVote: true, secretKinds, maxProxiesPerHolder: 1, source: source(article),
  });
  const declaration = sport
    ? { delayDays: 15, source: source('art. 13', 'decret-15-74'), title: both(
      'Déclarer le changement aux fédérations, ligues et services locaux', 'التصريح بالتغيير لدى الاتحاديات والرابطات والمصالح المحلية') }
    : { delayDays: 30, source: source('art. 18', 'loi-12-06'), title: both(
      'Notifier le changement de l’organe exécutif à l’autorité', 'تبليغ السلطة بتغيير الجهاز التنفيذي') };
  return {
    natures: sport ? ['csa-unisport', 'csa-omnisports'] : ['association'],
    sources: sport
      ? [{ code: statute, citation: 'Décret exécutif 15-74, statut-type du CSA (lecture à qualifier)', kind: 'statute', verification: 'unqualified' },
        { code: 'decret-15-74', citation: 'Décret exécutif 15-74', kind: 'law', verification: 'unqualified' }]
      : [{ code: statute, citation: 'Statuts fictifs de recette', kind: 'statute', verification: 'unqualified' },
        { code: 'loi-12-06', citation: 'Loi 12-06 relative aux associations', kind: 'law', verification: 'unqualified' }],
    organs: [{
      code: 'ag', kind: 'assembly', label: both('Assemblée générale', 'الجمعية العامة'),
      mission: both('Organe délibérant de l’organisation.', 'الهيئة التداولية للتنظيم.'),
      categories: [{ code: 'adherent', label: both('Membre votant', 'عضو مصوت'), voting: true },
        { code: 'honoraire', label: both('Membre d’honneur délibérant', 'عضو شرفي مداول'), voting: true, maxVoting: 10 },
        { code: 'consultatif', label: both('Membre consultatif', 'عضو استشاري'), voting: false }],
      functions: [], meetings: { ...rules('votes-cast', ['accounts', 'election'], sport ? 'art. 17–21' : 'art. 14 (fictif)'),
        cadence: { count: 1, months: 12 } },
      source: source(sport ? 'art. 14–15' : 'art. 9 (fictif)'),
    }, {
      code: 'bureau', kind: 'executive', label: both('Bureau exécutif', 'المكتب التنفيذي'),
      mission: both('Organe exécutif de l’organisation.', 'الهيئة التنفيذية للتنظيم.'),
      categories: [{ code: 'elu', label: both('Membre élu', 'عضو منتخب'), voting: true },
        { code: 'consultatif', label: both('Membre consultatif', 'عضو استشاري'), voting: false }],
      functions: [
        office('president', both('Président', 'الرئيس'), both('Représente l’organisation, convoque et préside les réunions.',
          'يمثل التنظيم ويستدعي الاجتماعات ويترأسها.'), ['governance.read', 'governance.manage', 'meeting.manage', 'meeting.certify']),
        office('vice-president', both('Vice-président', 'نائب الرئيس'), both('Seconde et supplée le président.',
          'يساعد الرئيس وينوب عنه.'), ['governance.read', 'meeting.certify']),
        office('secretaire', both('Secrétaire général', 'الكاتب العام'), both('Tient les convocations, procès-verbaux et archives.',
          'يتولى الاستدعاءات والمحاضر والأرشيف.'), ['governance.read', 'meeting.manage']),
        office('tresorier', both('Trésorier', 'أمين المال'), both('Prépare les comptes soumis à l’assemblée.',
          'يحضر الحسابات المعروضة على الجمعية العامة.'), ['governance.read']),
      ],
      meetings: { ...rules('members-present', [], sport ? 'art. 29–30' : 'art. 16 (fictif)'), ordinaryNoticeDays: 0,
        extraordinaryNoticeDays: 0, quorum: { num: 1, den: 2 }, ...(sport ? { cadence: { count: 2, months: 1 } } : {}) },
      source: source(sport ? 'art. 26' : 'art. 10 (fictif)'),
    }],
    obligations: [
      { code: 'declaration-changement', trigger: 'office.changed', organ: 'bureau', responsible: { organ: 'bureau', function: 'secretaire' },
        evidence: 'Accusé de réception de la déclaration', ...declaration },
      sport
        ? { code: 'pv-diffusion', trigger: 'minutes.approved', organ: 'ag', delayDays: 30,
          responsible: { organ: 'bureau', function: 'secretaire' }, title: both('Classer et diffuser le procès-verbal', 'حفظ المحضر وتبليغه'),
          evidence: 'Référence de diffusion', source: source('art. 45 (fictif)') }
        : { code: 'pv-rapports', trigger: 'meeting.closed', organ: 'ag', delayDays: 30,
          responsible: { organ: 'bureau', function: 'secretaire' },
          title: both('Transmettre le procès-verbal et les rapports moral et financier', 'إرسال المحضر والتقريرين الأدبي والمالي'),
          evidence: 'Accusé de réception de la transmission', source: source('art. 19', 'loi-12-06') },
    ],
  };
}
