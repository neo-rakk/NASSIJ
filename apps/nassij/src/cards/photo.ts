import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';

export const photoBytes = 4 * 1024 * 1024;

export function enablePhotos(config: AssociationConfig) {
  if (config.mode === 'production' && !config.cardPhotoPolicy) {
    throw new RequestError(409, 'CARD_PHOTO_POLICY_REQUIRED');
  }
}

export async function normalisePhoto(input: Buffer, x = 50, y = 50) {
  if (!input.length || input.length > photoBytes) throw new RequestError(413, 'DOCUMENT_TOO_LARGE');
  const jpeg = input[0] === 255 && input[1] === 216 && input[2] === 255;
  const png = input.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const webp = input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WEBP';
  if (!jpeg && !png && !webp) throw new RequestError(422, 'DOCUMENT_TYPE_REFUSED');
  const sharp = await import('sharp').then((module) => module.default, () => {
    throw new RequestError(503, 'CARD_PHOTO_UNAVAILABLE');
  });
  try {
    const image = sharp(input, { limitInputPixels: 12_000_000, failOn: 'warning', pages: 1 });
    const meta = await image.metadata();
    if (!meta.width || !meta.height || (meta.pages ?? 1) !== 1) throw new Error('Unsupported image dimensions');
    const rotated = (meta.orientation ?? 1) >= 5;
    const width = rotated ? meta.height : meta.width;
    const height = rotated ? meta.width : meta.height;
    const size = Math.min(width, height);
    const left = Math.round((width - size) * x / 100);
    const top = Math.round((height - size) * y / 100);
    return await image.autoOrient().extract({ left, top, width: size, height: size })
      .resize(320, 320, { withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  } catch {
    throw new RequestError(422, 'DOCUMENT_TYPE_REFUSED');
  }
}
