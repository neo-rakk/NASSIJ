import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const project = new URL('../', import.meta.url);
const output = new URL('dist/', project);
for (const directory of ['apps/', 'packages/', 'releases/']) {
  await rm(new URL(directory, output), { recursive: true, force: true });
}
const compile = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.build.json'], {
  cwd: project, stdio: 'inherit',
});
if (compile.error) throw compile.error;
if (compile.status !== 0) process.exit(compile.status ?? 1);

await cp(new URL('packages/ui/assets/', project), new URL('packages/ui/assets/', output), { recursive: true });
const manifest = JSON.parse(await readFile(new URL('package.json', project), 'utf8'));
delete manifest.scripts;
delete manifest.devDependencies;
await writeFile(new URL('package.json', output), JSON.stringify({ type: manifest.type, version: manifest.version }) + '\n');
const compiledFiles = { recursive: true, filter: (source) => !source.endsWith('.js.map') };
for (const name of ['nassij', 'licence-server']) {
  const source = new URL('apps/' + name + '/', project);
  const compiled = new URL('apps/' + name + '/', output);
  const release = new URL('releases/' + name + '/', output);
  await cp(new URL('migrations/', source), new URL('migrations/', compiled), { recursive: true });
  await mkdir(new URL('apps/', release), { recursive: true });
  await cp(compiled, new URL('apps/' + name + '/', release), compiledFiles);
  await cp(new URL('packages/', output), new URL('packages/', release), compiledFiles);
  await cp(new URL('package-lock.json', project), new URL('package-lock.json', release));
  await writeFile(new URL('package.json', release), JSON.stringify(manifest, null, 2) + '\n');
  // Entry file of Passenger hosts (cPanel), and the service templates of this application.
  await cp(new URL('app.cjs', source), new URL('app.cjs', release));
  await cp(new URL('deploy/' + name + '/', project), new URL('deploy/', release), { recursive: true });
}
