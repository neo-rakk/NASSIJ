import assert from 'node:assert/strict';
import test from 'node:test';
import { contrastWithWhite, siteCommands } from '../apps/nassij/src/site/content.ts';
import { cleanImage } from '../apps/nassij/src/site/image.ts';
import { richText } from '../apps/nassij/src/site/text.ts';

const segment = (marker: number, body: Buffer) => {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
};
// A structurally valid JPEG: EXIF with an orientation and a hidden text, a comment, pixels, then appended bytes.
const exifJpeg = () => {
  const tiff = Buffer.from('4d4d002a00000008000101120003000000010006000000000000', 'hex');
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), segment(0xe0, Buffer.from('JFIF\0')),
    segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff, Buffer.from('POSITION-SECRETE')])),
    segment(0xfe, Buffer.from('APPAREIL-SECRET')), segment(0xdb, Buffer.alloc(65)),
    segment(0xda, Buffer.alloc(10)), Buffer.from([0x12, 0x34, 0xff, 0x00, 0xff, 0xd9]), Buffer.from('APRES-LA-FIN'),
  ]);
};

test('une image publiée ne garde que ses pixels et son orientation', () => {
  const { mime, content } = cleanImage(exifJpeg());
  assert.equal(mime, 'image/jpeg');
  assert.doesNotMatch(content.toString('latin1'), /SECRET|APRES-LA-FIN/);
  assert.equal(content.subarray(content.indexOf('Exif') + 24, content.indexOf('Exif') + 26).readUInt16BE(0), 6);
  assert.deepEqual([...content.subarray(-2)], [0xff, 0xd9]);

  const chunk = (kind: string, data: string) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    return Buffer.concat([size, Buffer.from(kind), Buffer.from(data), Buffer.alloc(4)]);
  };
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', '0000000000000'),
    chunk('tEXt', 'AUTEUR-SECRET'), chunk('eXIf', 'LIEU-SECRET'), chunk('IDAT', 'x'), chunk('IEND', ''), Buffer.from('SUITE')]);
  assert.doesNotMatch(cleanImage(png).content.toString('latin1'), /SECRET|SUITE/);
  assert.throws(() => cleanImage(Buffer.from('%PDF-1.4')), /DOCUMENT_TYPE_REFUSED/);
  assert.throws(() => cleanImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x40, 0])), /DOCUMENT_TYPE_REFUSED/);
  assert.throws(() => cleanImage(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2 * 1024 * 1024)])),
    /DOCUMENT_TOO_LARGE/);
});

test('le texte des rédacteurs ne devient jamais du code', () => {
  const html = richText('## Titre <b>\n\n- <script>alert(1)</script>\n- https://example.invalid/a?b=1&c=2.\n\njavascript:alert(1) "x"');
  assert.doesNotMatch(html, /<script|<b>|href="javascript/);
  assert.match(html, /<h2>Titre &lt;b&gt;<\/h2><ul><li>&lt;script&gt;/);
  assert.match(html, /<a href="https:\/\/example\.invalid\/a\?b=1&amp;c=2" rel="noopener noreferrer">/);
});

test('liens et couleur de charte contrôlés', () => {
  for (const facebook of ['javascript:alert(1)', 'http://example.invalid']) {
    assert.equal(siteCommands.safeParse({ action: 'settings.save', facebook }).success, false);
  }
  assert.ok(contrastWithWhite('#14645c') >= 4.5);
  assert.ok(contrastWithWhite('#ffdd00') < 4.5);
});

test('site : deux colonnes', () => {
  assert.equal(richText('|| un | <b>\n|| trois | quatre'),
    '<div class="columns"><p>un</p><p>&lt;b&gt;</p><p>trois</p><p>quatre</p></div>');
});

test('site : blocs sûrs, sans balisage ni adresse non https', () => {
  const html = richText('### Sous-titre\n\n1. un\n2. deux\n\n> cité\n\n! attention\n\n---\n\n=> Lire | https://example.invalid/x\n\n=> Piège | javascript:alert(1)\n\n> <img src=x onerror=1>');
  for (const expected of ['<h3>Sous-titre</h3>', '<ol><li>un</li><li>deux</li></ol>', '<blockquote><p>cité</p></blockquote>',
    '<div class="callout"><p>attention</p></div>', '<hr>', '<a class="cta" href="https://example.invalid/x" rel="noopener noreferrer">Lire</a>']) {
    assert.ok(html.includes(expected), expected + ' absent de ' + html);
  }
  assert.ok(!html.includes('<img') && !html.includes('href="javascript'), html);
});
