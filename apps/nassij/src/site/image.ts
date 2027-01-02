// Photographs carry the place, time and device of the shot. None of that is published: only the pixels and,
// for JPEG, the orientation the browser needs to show them upright.
import { RequestError } from '../../../../packages/shared/src/runtime.ts';

export const maxImageBytes = 2 * 1024 * 1024;
const jpegStart = Buffer.from([0xff, 0xd8, 0xff]);
const pngStart = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const refused = () => new RequestError(422, 'DOCUMENT_TYPE_REFUSED');

function orientation(exif: Buffer) {
  if (exif.subarray(0, 6).toString('latin1') !== 'Exif\0\0') return undefined;
  const tiff = exif.subarray(6);
  const little = tiff.subarray(0, 2).toString('latin1') === 'II';
  const short = (at: number) => at + 2 > tiff.length ? 0 : little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at);
  const long = (at: number) => at + 4 > tiff.length ? 0 : little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at);
  const directory = long(4);
  for (let entry = 0; entry < short(directory); entry++) {
    const at = directory + 2 + entry * 12;
    if (short(at) === 0x0112) return short(at + 8);
  }
  return undefined;
}

function orientationSegment(value: number) {
  const segment = Buffer.from('ffe100224578696600004d4d002a0000000800010112000300000001000000000000' + '0000', 'hex');
  segment.writeUInt16BE(value, 28);
  return segment;
}

function cleanJpeg(data: Buffer) {
  const kept: Buffer[] = [data.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= data.length && data[at] === 0xff) {
    const marker = data[at + 1]!;
    if (marker === 0xda) {
      // Compressed data escapes 0xFF, so the first end marker closes the picture; anything appended is dropped.
      const end = data.indexOf(Buffer.from([0xff, 0xd9]), at);
      if (end < 0) throw refused();
      kept.push(data.subarray(at, end + 2));
      return Buffer.concat(kept);
    }
    const length = data.readUInt16BE(at + 2);
    if (length < 2 || at + 2 + length > data.length) throw refused();
    const segment = data.subarray(at, at + 2 + length);
    if (marker === 0xe1) {
      const turn = orientation(segment.subarray(4));
      if (turn && turn > 1 && turn <= 8) kept.push(orientationSegment(turn));
      // APP0, colour profile (APP2 ICC) and Adobe colour transform (APP14) change the picture; other APPn and
      // comments are only information about it.
    } else if (marker === 0xe0 || marker === 0xee ||
      marker === 0xe2 && segment.subarray(4, 15).toString('latin1') === 'ICC_PROFILE' ||
      !(marker >= 0xe0 && marker <= 0xef) && marker !== 0xfe) kept.push(segment);
    at += 2 + length;
  }
  throw refused();
}

const pngChunks = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'pHYs', 'bKGD']);
function cleanPng(data: Buffer) {
  const kept: Buffer[] = [data.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= data.length) {
    const end = at + 12 + data.readUInt32BE(at);
    const kind = data.subarray(at + 4, at + 8).toString('latin1');
    if (end > data.length) throw refused();
    if (pngChunks.has(kind)) kept.push(data.subarray(at, end));
    if (kind === 'IEND') return Buffer.concat(kept);
    at = end;
  }
  throw refused();
}

// Lighter copies for the web. A host without the image library, or a picture it cannot read, keeps the
// cleaned original: publication never depends on an optional component.
export async function webImage(image: ReturnType<typeof cleanImage>) {
  const original = { ...image, thumbnail: null as Buffer | null };
  try {
    const sharp = (await import('sharp')).default;
    const resized = (side: number) => sharp(image.content, { limitInputPixels: 24_000_000, pages: 1 }).autoOrient()
      .resize(side, side, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    return { mime: 'image/webp', content: await resized(1600), thumbnail: await resized(480) };
  } catch {
    return original;
  }
}

export function cleanImage(data: Buffer) {
  if (data.length > maxImageBytes) throw new RequestError(413, 'DOCUMENT_TOO_LARGE');
  if (data.subarray(0, 3).equals(jpegStart)) return { mime: 'image/jpeg', content: cleanJpeg(data) };
  if (data.subarray(0, 8).equals(pngStart)) return { mime: 'image/png', content: cleanPng(data) };
  throw refused();
}
