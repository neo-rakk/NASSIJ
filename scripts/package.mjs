// Archives what `npm run build` produced, identical for identical sources: node scripts/package.mjs [output folder]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(process.argv[2] ?? join(project, 'dist/packages'));
const run = (command, args, options = {}) => {
  const done = spawnSync(command, args, { cwd: project, stdio: ['pipe', 'ignore', 'inherit'], ...options });
  if (done.error) throw done.error;
  if (done.status !== 0) process.exit(done.status ?? 1);
};

const { version } = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
const recipeTag = process.env.NASSIJ_RECIPE_TAG;
if (recipeTag && !/^v[0-9]+\.[0-9]+\.[0-9]+(?:-rc\.[1-9][0-9]*)?$/.test(recipeTag)) {
  throw new Error('INVALID_RECIPE_TAG');
}
await mkdir(output, { recursive: true });
const digest = async (file) => createHash('sha256').update(await readFile(file)).digest('hex');
// Fixed order, dates, owners and modes; dependencies are installed on the server from the lock file.
const tarball = (archive, folder) => run('tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner',
  '--mode=u=rwX,go=rX', '--exclude=./node_modules', '--use-compress-program=gzip -n', '-cf', archive, '-C', folder, '.']);
for (const [name, label] of [['nassij', 'nassij'], ['licence-server', 'nassij-licences']]) {
  const archive = join(output, label + '-' + version + '.tar.gz');
  tarball(archive, join(project, 'dist/releases', name));
  console.info(await digest(archive) + '  ' + archive);
}

// The three recette distributions: the same releases, with the French notice and the commit they were built from.
const git = (...args) => spawnSync('git', args, { cwd: project, encoding: 'utf8' });
const head = git('rev-parse', 'HEAD');
const commit = head.status === 0 ? head.stdout.trim() + (git('status', '--porcelain').stdout.trim() ? ' (modifié)' : '') : 'inconnu';

// Zip has no option for fixed dates and modes, so they are set on a private copy first.
async function zip(archive, folder) {
  const names = (await readdir(folder, { recursive: true, withFileTypes: true }))
    .map((entry) => ({ file: entry.isFile(), path: join(entry.parentPath, entry.name).slice(folder.length + 1) }))
    .sort((a, b) => a.path < b.path ? -1 : 1);
  const date = new Date('1980-01-02T00:00:00Z');
  for (const { file, path } of names) {
    await chmod(join(folder, path), file ? 0o644 : 0o755);
    await utimes(join(folder, path), date, date);
  }
  await rm(archive, { force: true });
  run('zip', ['-X', '-q', '-D', archive, '-@'], { cwd: folder, env: { ...process.env, TZ: 'UTC' },
    input: names.filter((entry) => entry.file).map((entry) => entry.path).join('\n') });
}

const distributions = join(output, 'distributions');
await mkdir(distributions, { recursive: true });
const sums = [];
for (const [file, name] of [['NASSIJ-License-Server.zip', 'licence-server'], ['NASSIJ-VPS.tar.gz', 'nassij'],
  ['NASSIJ-cPanel.zip', 'nassij']]) {
  const staging = await mkdtemp(join(tmpdir(), 'nassij-package-'));
  try {
    await cp(join(project, 'dist/releases', name), staging,
      { recursive: true, filter: (source) => basename(source) !== 'node_modules' });
    await cp(join(project, 'docs/architecture/recette-distributions.md'), join(staging, 'NOTICE-RECETTE.md'));
    if (name === 'licence-server') {
      await cp(join(project, 'docs/architecture/DEPLOIEMENT-AGT.md'), join(staging, 'DEPLOIEMENT-AGT.md'));
    }
    if (file === 'NASSIJ-VPS.tar.gz') {
      await cp(join(project, 'deploy/nassij-vps/install-vps.sh'), join(staging, 'install-vps.sh'));
    }
    const origin = ['NASSIJ ' + version + ' — recette', 'Commit : ' + commit];
    if (recipeTag) origin.push('Tag de recette : ' + recipeTag);
    await writeFile(join(staging, 'VERSION.txt'), origin.join('\n') + '\n');
    const archive = join(distributions, file);
    if (file.endsWith('.zip')) await zip(archive, staging);
    else tarball(archive, staging);
    sums.push(await digest(archive) + '  ' + file);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
await writeFile(join(distributions, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
console.info(sums.join('\n'));
