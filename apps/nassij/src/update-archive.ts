import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { finished, pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { extract } from 'tar-stream';
import { openPromise } from 'yauzl';
import { z } from 'zod';

const maxEntries = 20_000;
const maxBytes = 512 * 1024 * 1024;
const rootFiles = new Set(['app.cjs', 'package.json', 'package-lock.json', 'NOTICE-RECETTE.md', 'VERSION.txt', 'install-vps.sh']);
const roots = new Set(['apps/nassij', 'packages', 'deploy']);

function extractionPath(name: string, directory: boolean) {
  const path = name.replace(/^\.\//, '').replace(/\/$/, '');
  if (directory && (!path || path === '.')) return '';
  const parts = path.split('/');
  if (path.length > 1024 || parts.some((part) => !part || part.startsWith('.') || /[\\:\p{Cc}]|[. ]$/u.test(part)
    || part.toLowerCase() === 'node_modules' || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
    throw new Error('UPDATE_ARCHIVE_PATH_DENIED');
  }
  if ((!directory && /\.(?:ts|js\.map|pem|key|sqlite(?:3)?|db)$/i.test(path)) ||
    !(rootFiles.has(path) || [...roots].some((root) => path === root || path.startsWith(root + '/') ||
      (directory && root.startsWith(path + '/'))))) throw new Error('UPDATE_ARCHIVE_PATH_DENIED');
  return path;
}

export async function extractUpdateArchive(file: string, platform: 'cpanel' | 'vps', directory: string, version: string) {
  const files = new Set<string>();
  let entries = 0;
  let bytes = 0;
  async function copy(name: string, size: number, directoryEntry: boolean, content?: Readable) {
    if (++entries > maxEntries || !Number.isSafeInteger(size) || size < 0 || (bytes += size) > maxBytes) {
      throw new Error('UPDATE_ARCHIVE_TOO_LARGE');
    }
    const path = extractionPath(name, directoryEntry);
    const destination = join(directory, path);
    if (directoryEntry) {
      await mkdir(destination, { mode: 0o700, recursive: true });
      if (content) { content.resume(); await finished(content); }
      return;
    }
    if (!content || files.has(path)) throw new Error('UPDATE_ARCHIVE_PATH_DENIED');
    await mkdir(dirname(destination), { mode: 0o700, recursive: true });
    await pipeline(content, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
    files.add(path);
  }

  if (platform === 'cpanel') {
    const zip = await openPromise(file, { strictFileNames: true, validateEntrySizes: true, autoClose: false });
    try {
      for await (const item of zip.eachEntry()) {
        const directoryEntry = item.fileName.endsWith('/');
        const unix = item.versionMadeBy >>> 8 === 3;
        const kind = unix ? (item.externalFileAttributes >>> 16) & 0o170000 : 0;
        if ((kind && kind !== (directoryEntry ? 0o040000 : 0o100000)) ||
          (directoryEntry && item.uncompressedSize !== 0)) throw new Error('UPDATE_ARCHIVE_TYPE_DENIED');
        const content = directoryEntry ? undefined : await zip.openReadStreamPromise(item);
        try {
          await copy(item.fileName, item.uncompressedSize, directoryEntry, content);
        } finally {
          content?.destroy();
        }
      }
    } finally {
      zip.close();
    }
  } else {
    const tar = extract();
    const transfer = pipeline(createReadStream(file), createGunzip(), tar);
    transfer.catch(() => undefined);
    try {
      for await (const entry of tar) {
        const { header } = entry;
        const directoryEntry = header.type === 'directory';
        if ((!directoryEntry && header.type !== 'file') || (directoryEntry && header.size)) {
          throw new Error('UPDATE_ARCHIVE_TYPE_DENIED');
        }
        await copy(header.name, header.size, directoryEntry, Readable.from(entry, { objectMode: false }));
      }
      await transfer;
    } finally {
      tar.destroy();
      await transfer.catch(() => undefined);
    }
  }
  for (const required of ['app.cjs', 'package.json', 'package-lock.json', 'apps/nassij/src/main.js']) {
    if (!files.has(required)) throw new Error('UPDATE_ARCHIVE_INCOMPLETE');
  }
  const runtime = z.object({ version: z.string(), devDependencies: z.never().optional() })
    .parse(JSON.parse(await readFile(join(directory, 'package.json'), 'utf8')));
  if (runtime.version !== version) throw new Error('UPDATE_ARCHIVE_VERSION_MISMATCH');
}
