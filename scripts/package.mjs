// Archives what `npm run build` produced, identical for identical sources: node scripts/package.mjs [output folder]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(process.argv[2] ?? join(project, 'dist/packages'));
const run = (command, args) => {
  const done = spawnSync(command, args, { cwd: project, stdio: ['ignore', 'ignore', 'inherit'] });
  if (done.error) throw done.error;
  if (done.status !== 0) process.exit(done.status ?? 1);
};

const { version } = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
await mkdir(output, { recursive: true });
for (const [name, label] of [['nassij', 'nassij'], ['licence-server', 'nassij-licences']]) {
  const archive = join(output, label + '-' + version + '.tar.gz');
  // Fixed order, dates, owners and modes; dependencies are installed on the server from the lock file.
  run('tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner', '--mode=u=rwX,go=rX',
    '--exclude=./node_modules', '--use-compress-program=gzip -n', '-cf', archive,
    '-C', join(project, 'dist/releases', name), '.']);
  console.info(createHash('sha256').update(await readFile(archive)).digest('hex') + '  ' + archive);
}
