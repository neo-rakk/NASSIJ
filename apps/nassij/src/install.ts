// node apps/nassij/src/install.js prepare <configuration file> <private folder> <https://domain> | check
// Recette only: prepare ... <licence public keys file> <https://licence server> | recette-profiles
// `check` and `recette-profiles` read the environment, or the file named by NASSIJ_ENV_FILE.
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { readMode } from '../../../packages/shared/src/runtime.ts';
import { associationDatabase } from './config.ts';
import { preflight, prepareInstallation } from './preflight.ts';
import { seedRecetteProfiles } from './recette-profiles.ts';

const appRoot = fileURLToPath(new URL('../../../', import.meta.url));
const labels = { ok: 'OK', warning: 'AVERTISSEMENT', failed: 'ÉCHEC' } as const;
try {
  const [command, envFile, storage, origin, keysFile, licenceServer] = process.argv.slice(2);
  if (command === 'prepare' && envFile && storage && origin && Boolean(keysFile) === Boolean(licenceServer)) {
    const recette = keysFile && licenceServer ? { keysFile, licenceServer } : undefined;
    await prepareInstallation({ envFile, storage, origin, appRoot, recette });
    console.info('Configuration préparée. Renseignez la base de données dans le fichier, puis lancez la migration.');
  } else if (command === 'check') {
    if (process.env.NASSIJ_ENV_FILE) process.loadEnvFile(process.env.NASSIJ_ENV_FILE);
    const findings = await preflight({ appRoot, migrations: new URL('../migrations/', import.meta.url) });
    for (const { check, status, code } of findings) console.info([labels[status], check, code].filter(Boolean).join('\t'));
    if (findings.some((finding) => finding.status === 'failed')) process.exitCode = 1;
  } else if (command === 'recette-profiles') {
    if (process.env.NASSIJ_ENV_FILE) process.loadEnvFile(process.env.NASSIJ_ENV_FILE);
    const mode = readMode(process.env.NASSIJ_MODE);
    // Refused before any connection: fictive profiles never reach a real installation.
    if (mode !== 'recette') throw new Error('RECETTE_REQUIRED');
    const pool = openDatabase(associationDatabase());
    try {
      await seedRecetteProfiles(pool, mode);
    } finally {
      await pool.end();
    }
    console.info('Profils fictifs de recette disponibles.');
  } else throw new Error('USAGE');
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_PATHS_AND_PERMISSIONS';
  console.error('Installation : ' + message);
  process.exitCode = 1;
}
