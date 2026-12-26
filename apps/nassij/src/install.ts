// node apps/nassij/src/install.js prepare <configuration file> <private folder> <https://domain> | check
// `check` reads the environment, or the file named by NASSIJ_ENV_FILE.
import { fileURLToPath } from 'node:url';
import { preflight, prepareInstallation } from './preflight.ts';

const appRoot = fileURLToPath(new URL('../../../', import.meta.url));
const labels = { ok: 'OK', warning: 'AVERTISSEMENT', failed: 'ÉCHEC' } as const;
try {
  const [command, envFile, storage, origin] = process.argv.slice(2);
  if (command === 'prepare' && envFile && storage && origin) {
    await prepareInstallation({ envFile, storage, origin, appRoot });
    console.info('Configuration préparée. Renseignez la base de données dans le fichier, puis lancez la migration.');
  } else if (command === 'check') {
    if (process.env.NASSIJ_ENV_FILE) process.loadEnvFile(process.env.NASSIJ_ENV_FILE);
    const findings = await preflight({ appRoot, migrations: new URL('../migrations/', import.meta.url) });
    for (const { check, status, code } of findings) console.info([labels[status], check, code].filter(Boolean).join('\t'));
    if (findings.some((finding) => finding.status === 'failed')) process.exitCode = 1;
  } else throw new Error('USAGE');
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_PATHS_AND_PERMISSIONS';
  console.error('Installation : ' + message);
  process.exitCode = 1;
}
