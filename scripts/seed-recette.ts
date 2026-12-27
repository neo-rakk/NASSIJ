import { associationDatabase } from '../apps/nassij/src/config.ts';
import { openDatabase } from '../packages/shared/src/database.ts';
import { readMode } from '../packages/shared/src/runtime.ts';
import { seedRecetteProfiles } from '../apps/nassij/src/recette-profiles.ts';

const pool = openDatabase(associationDatabase());
try {
  await seedRecetteProfiles(pool, readMode(process.env.NASSIJ_MODE));
  console.info('Profils fictifs disponibles en mode recette.');
} finally {
  await pool.end();
}
