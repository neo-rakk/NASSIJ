// node apps/licence-server/src/install.js prepare <configuration file> <private folder> <public address>
// Recette only: the production licence server stays closed. Every key is generated here, on the server that uses it.
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPublicUrl, verifyPrivateStorage } from '../../../packages/shared/src/runtime.ts';

const appRoot = fileURLToPath(new URL('../../../', import.meta.url));
const inside = (path: string) => (resolve(path) + sep).startsWith(resolve(appRoot) + sep);
const secret = () => randomBytes(32).toString('base64url');

async function prepare(envFile: string, privateFolder: string, address: string) {
  const { origin, basePath } = readPublicUrl(address, 'recette');
  if (inside(envFile) || inside(privateFolder)) throw new Error('MUST_BE_OUTSIDE_APP');
  const distributions = join(resolve(privateFolder), 'distributions');
  await mkdir(distributions, { recursive: true, mode: 0o700 });
  await verifyPrivateStorage(distributions, appRoot);
  await mkdir(dirname(resolve(envFile)), { recursive: true, mode: 0o700 });
  const keyId = 'recette-' + randomBytes(6).toString('hex');
  const pair = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const content = [
    '# RECETTE : serveur de licences d’essai. Clés de test, données fictives. Ne jamais mettre en production.',
    '# Ce fichier contient des secrets : à conserver hors du site web et à sauvegarder séparément de la base.',
    'LICENCE_MODE=recette',
    'LICENCE_ORIGIN=' + origin + basePath,
    'LICENCE_RECETTE_KEY_ID=' + keyId,
    'LICENCE_RECETTE_PRIVATE_KEY="' + pair.privateKey.trim() + '"',
    'LICENCE_RECETTE_ISSUE_SECRET=' + secret(),
    '# Protège les seconds facteurs des comptes : la perdre oblige à réinitialiser chaque compte.',
    'LICENCE_OPERATOR_KEY=' + secret(),
    'LICENCE_DISTRIBUTION_DIR=' + distributions,
    '',
    '# Base de données dédiée, à renseigner.',
    'LICENCE_DB_HOST=127.0.0.1',
    'LICENCE_DB_PORT=3306',
    'LICENCE_DB_NAME=',
    'LICENCE_DB_USER=',
    'LICENCE_DB_PASSWORD=',
    '',
    '# Port d’écoute local (ignoré sous Passenger, qui le fournit).',
    'LICENCE_PORT=3001',
    '# Derrière nginx sur le même serveur, après vérification :',
    '#LICENCE_TRUSTED_PROXY_IPS=127.0.0.1',
    '# Facultatif : sans elles, aucun courriel.',
    '#LICENCE_MAIL_COMMAND=/usr/sbin/sendmail',
    '#LICENCE_MAIL_FROM=',
    '',
  ].join('\n');
  // Exclusive creation: an existing file holds keys that may already have signed licences.
  await writeFile(envFile, content, { flag: 'wx', mode: 0o600 }).catch((error: NodeJS.ErrnoException) => {
    throw error.code === 'EEXIST' ? new Error('ALREADY_PREPARED') : error;
  });
  // The public half, to copy to each recette instance.
  const publicFile = join(dirname(resolve(envFile)), 'licence-recette-publique.json');
  await writeFile(publicFile, JSON.stringify({ [keyId]: pair.publicKey }) + '\n');
  return publicFile;
}

try {
  const [command, envFile, privateFolder, address] = process.argv.slice(2);
  if (command !== 'prepare' || !envFile || !privateFolder || !address) throw new Error('USAGE');
  const publicFile = await prepare(envFile, privateFolder, address);
  console.info('Configuration de recette préparée. Clé publique à donner aux instances : ' + publicFile);
  console.info('Renseignez la base de données dans le fichier, puis lancez la migration.');
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_PATHS_AND_PERMISSIONS';
  console.error('Installation licences : ' + message);
  process.exitCode = 1;
}
