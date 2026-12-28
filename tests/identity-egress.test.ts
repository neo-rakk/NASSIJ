// The editor's server can receive neither numbers, fingerprints nor keys. The only outbound calls of the instance are
// activation, lease renewal and release, in one module that reads no record; the licence server knows nothing of them.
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

test('l’instance n’ouvre de connexion sortante que pour l’activation', async () => {
  const client = /\bfetch\(|node:https?['"]|node:net['"]|node:tls['"]|node:dgram['"]|undici|XMLHttpRequest|WebSocket/;
  for (const file of [...await sources('apps/nassij/src/'), ...await sources('packages/shared/src/')]) {
    if (file.name === 'activate.ts') continue;
    // Address parsing is the only use of the network modules.
    assert.doesNotMatch(file.text.replace("import { isIP } from 'node:net';", ''), client, file.name);
  }
});

test('le module d’activation n’accède à aucune donnée de personne', async () => {
  const activation = (await sources('apps/nassij/src/')).find((file) => file.name === 'activate.ts');
  assert.ok(activation);
  assert.equal(activation.text.match(/\bfetch\(/g)?.length, 1);
  assert.doesNotMatch(activation.text, /from '\.\/(identity|activities|finance|governance|configuration)\//);
  assert.doesNotMatch(activation.text, /identity_|registration_|person|family|finance_|ninKeys|NASSIJ_NIN/i);
});

test('le serveur de licences ignore les numéros, leurs empreintes et leurs clés', async () => {
  for (const file of [...await sources('apps/licence-server/src/'), ...await sources('apps/licence-server/migrations/'),
    ...await sources('packages/contracts/src/')]) {
    assert.doesNotMatch(file.text, /identity_nin|registration_identifier|NASSIJ_NIN|nin-vault|ninKeys|fingerprint\(/i, file.name);
  }
});

// The browser-only desk can submit only to the same instance's scan routes; the server prohibition above is unchanged.
test('le bureau de scan navigateur ne transmet que vers son instance', async () => {
  const ui = (await sources('packages/ui/src/')).find((file) => file.name === 'scan-desk.ts');
  assert.ok(ui);
  assert.equal(ui.text.match(/\bfetch\(/g)?.length, 1);
  assert.ok(ui.text.includes("destination.origin !== location.origin"));
  assert.ok(ui.text.includes("scan|scan\\/advanced"));
  assert.ok(ui.text.includes("fetch(destination, { method:'POST', body:payload, mode:'same-origin', credentials:'same-origin', redirect:'error', cache:'no-store' }"));
  assert.doesNotMatch(ui.text, /XMLHttpRequest|WebSocket|sendBeacon|https?:\/\//);
});
