export const baseInstallation = {
  profile: 'association-commune',
  territory: 'commune',
  purpose: 'culture',
  statutoryObject: 'Ateliers fictifs pour la recette',
  legalName: 'Association fictive Rivage de Papier',
  seat: 'Rue fictive pour la recette',
  registration: 'RECETTE-ENREG',
  statutes: 'RECETTE-STATUTS',
  statutesDate: '2026-01-01',
  disciplines: [],
  season: { start: '2026-09-01', end: '2027-08-31' },
  fiscalYear: { start: '2026-01-01', end: '2026-12-31' },
  accent: '#14645c',
  capabilities: ['technical-audit', 'periods'],
  administrator: 'Responsable fictif',
  email: 'recette@example.invalid',
  password: 'mot de passe de recette uniquement',
  licence: 'jeton-remplacé-en-recette',
};

export const scenarios = [
  { legalName: 'Association fictive Rivage de Papier' },
  { legalName: 'Association fictive Passerelle Imaginaire', profile: 'association-wilaya', purpose: 'social', territory: 'wilaya' },
  { legalName: 'CSA fictif Terrain de Papier', profile: 'csa-unisport', purpose: 'sport', disciplines: ['Football'], approval: 'RECETTE-AGR' },
  { legalName: 'CSA fictif Tatami de Papier', profile: 'csa-unisport', purpose: 'sport', disciplines: ['Judo'], approval: 'RECETTE-AGR' },
  { legalName: 'CSA fictif Constellation', profile: 'csa-omnisports', purpose: 'sport', disciplines: ['Football', 'Judo'], approval: 'RECETTE-AGR' },
];
