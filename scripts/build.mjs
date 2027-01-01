import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';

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
const protection = { target: 'node22.24', minify: true, keepNames: true, charset: 'utf8', legalComments: 'inline' };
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
  const bootstrap = await readFile(new URL('app.cjs', source), 'utf8');
  const entry = await transform(bootstrap, { ...protection, format: 'cjs', sourcefile: 'app.cjs' });
  await writeFile(new URL('app.cjs', release), entry.code);
  await cp(new URL('deploy/' + name + '/', project), new URL('deploy/', release), { recursive: true });

  // Keep the module layout used by migrations, private tools and the Passenger entry point.
  const directory = fileURLToPath(release);
  await build({ ...protection, absWorkingDir: directory, entryPoints: ['apps/**/*.js', 'packages/*/src/**/*.js'],
    outbase: directory, outdir: directory, allowOverwrite: true, platform: 'node', format: 'esm', bundle: false });
}
