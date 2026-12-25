import { z } from 'zod';

export const featureClasses = {
  foundation: ['organisation-identity', 'security', 'technical-audit', 'integrity', 'history', 'access-control', 'archives', 'export', 'regulatory-controls'],
  regulatory: ['governance', 'mandates', 'registers', 'accounting', 'fiscal-periods', 'filings', 'financial-controls'],
  business: ['sections', 'disciplines', 'activities', 'groups', 'enrolment', 'seasons'],
  commercial: ['hosting', 'support', 'maintenance', 'monitoring', 'training'],
} as const;

export const commercialOption = z.enum(featureClasses.commercial);
export const profileFeature = z.enum([...featureClasses.regulatory, ...featureClasses.business]);
