// EDITIONS-001 — the only place that says which edition opens which function. A legal profile never opens Pro.
export type Edition = 'essentiel' | 'pro';
export type Nature = 'association' | 'csa-unisport' | 'csa-omnisports';
// C: both editions. P: Pro only. S: sport specialisation, Pro and CSA only. H: outside this product.
type Availability = 'C' | 'P' | 'S' | 'H';

const catalogue = {
  C: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 20, 21, 22, 23, 24, 32, 33, 34, 35, 36, 40, 43, 44, 47, 49],
  P: [12, 18, 25, 26, 27, 37, 38, 39, 41, 45, 46, 48, 50, 53, 54],
  S: [19, 28, 29, 30, 31, 42],
  H: [51, 52],
} as const;

export type FeatureId = `ED-0${string}`;

const availability = new Map<string, Availability>(Object.entries(catalogue).flatMap(([kind, numbers]) =>
  numbers.map((item) => ['ED-' + String(item).padStart(3, '0'), kind as Availability])));

const sportNature = (nature: Nature) => nature.startsWith('csa-');

// Clubs are served by Pro only (D-OFFRE-001).
export const editionServes = (edition: Edition, nature: Nature) => edition === 'pro' || !sportNature(nature);

export function featureAvailable(feature: FeatureId, edition: Edition, nature: Nature) {
  const kind = availability.get(feature);
  if (!kind || kind === 'H' || !editionServes(edition, nature)) return false;
  return kind === 'C' || edition === 'pro' && (kind === 'P' || sportNature(nature));
}
