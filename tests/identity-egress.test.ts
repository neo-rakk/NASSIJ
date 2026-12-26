// The editor's server can receive neither numbers, fingerprints nor keys: the instance opens no outbound connection, and
// the licence server knows nothing of them. A future activation call has to revisit the first assertion.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const sources = async (directory: string) => {
  const root = fileURLToPath(new URL('../' + directory, import.meta.url));
  const names = (await readdir(root, { recursive: true })).filter((name) => /\.(ts|js|sql)$/.test(name));
  assert.ok(names.length > 0, directory);
  return Promise.all(names.map(async (name) => ({ name, text: await readFile(join(root, name), 'utf8') })));
};

test('l’instance n’ouvre aucune connexion sortante', async () => {
  const client = /\bfetch\(|node:https?['"]|node:net['"]|node:tls['"]|node:dgram['"]|undici|XMLHttpRequest|WebSocket/;
  for (const file of [...await sources('apps/nassij/src/'), ...await sources('packages/shared/src/')]) {
    // Address parsing is the only use of the network modules.
    assert.doesNotMatch(file.text.replace("import { isIP } from 'node:net';", ''), client, file.name);
  }
});

test('le serveur de licences ignore les numéros, leurs empreintes et leurs clés', async () => {
  for (const file of [...await sources('apps/licence-server/src/'), ...await sources('apps/licence-server/migrations/'),
    ...await sources('packages/contracts/src/')]) {
    assert.doesNotMatch(file.text, /identity_nin|registration_identifier|NASSIJ_NIN|nin-vault|ninKeys|fingerprint\(/i, file.name);
  }
});
