import type { Pool } from 'mysql2/promise';
import { requireRealm, transaction } from '../packages/shared/src/database.ts';
import { bindInstallationMode } from '../apps/nassij/src/setup.ts';
import { capabilitySchema } from '../packages/contracts/src/licence-v1.ts';

export async function seedRecetteProfiles(pool: Pool, mode: string) {
  if (mode !== 'recette' || process.env.NODE_ENV === 'production') throw new Error('RECETTE_REQUIRED');
  await requireRealm(pool, 'nassij');
  await transaction(pool, async (db) => {
    await bindInstallationMode(db, 'recette');
    for (const [code, sports, min, max] of [
      ['association-commune', false, 0, 30],
      ['association-wilaya', false, 0, 30],
      ['association-inter-wilayas', false, 0, 30],
      ['association-nationale', false, 0, 30],
      ['csa-unisport', true, 1, 1],
      ['csa-omnisports', true, 2, 30],
    ] as const) {
      const policy = {
        capabilities: capabilitySchema.options,
        documents: sports ? ['registration', 'statutes', 'approval'] : ['registration', 'statutes'],
        purposes: sports ? ['sport'] : ['culture', 'social', 'sport', 'other'],
        minDisciplines: min,
        maxDisciplines: max,
      };
      await db.execute(
        `INSERT IGNORE INTO profile_version VALUES
          (?, 2, '2000-01-01', NULL, 'fixture', 'RECETTE — données fictives', ?)`, [code, JSON.stringify(policy)],
      );
      await db.execute(
        `INSERT IGNORE INTO profile_rule VALUES (?, 2, 'installation-qualification', ?, ?, 'fixture')`,
        [code, sports ? 'decret-15-74' : 'loi-12-06', 'Hypothèse de recette'],
      );
    }
  });
}
