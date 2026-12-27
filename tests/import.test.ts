import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { readAmount, readDate, readRows } from '../apps/nassij/src/takeover/import-check.ts';
import { domains } from '../apps/nassij/src/takeover/import-domains.ts';
import { readSheet } from '../apps/nassij/src/takeover/import-sheet.ts';

const members = domains.find((domain) => domain.code === 'memberships')!;
const balances = domains.find((domain) => domain.code === 'opening-balances')!;
const texts = (data: Buffer) => readSheet(data).map((row) => row.map((cell) => cell.text));

function zip(files: Record<string, string>) {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const packed = deflateRawSync(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt16LE(Buffer.byteLength(name), 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt16LE(Buffer.byteLength(name), 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, Buffer.from(name), packed);
    central.push(entry, Buffer.from(name));
    offset += 30 + Buffer.byteLength(name) + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...central, end]);
}
const workbook = (sheet: string, shared = '') => zip({
  'xl/workbook.xml': '<workbook><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/sharedStrings.xml': `<sst>${shared}</sst>`,
  'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
});

test('CSV: separator, quotes and the encodings spreadsheets write', () => {
  assert.deepEqual(texts(Buffer.from('\uFEFFa;b\r\n"x;y";"dit ""oui"""\n')), [['a', 'b'], ['x;y', 'dit "oui"']]);
  assert.deepEqual(texts(Buffer.from('a,b\n1,2')), [['a', 'b'], ['1', '2']]);
  // "Née;الاسم" as Windows saves it: latin then Arabic.
  assert.deepEqual(texts(Buffer.from([0x4e, 0xe9, 0x65])), [['Née']]);
  assert.deepEqual(texts(Buffer.from([0xc7, 0xe1, 0xc7, 0xd3, 0xe3])), [['الاسم']]);
  assert.throws(() => readSheet(Buffer.from('a;"b')), /IMPORT_FILE_REFUSED/);
  assert.throws(() => readSheet(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0])), /IMPORT_FILE_REFUSED/);
  assert.throws(() => readSheet(Buffer.from('a\n'.repeat(6000))), /IMPORT_TOO_LARGE/);
});

test('XLSX: shared and inline texts, gaps, empty rows and bounded content', () => {
  const sheet = '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>C &amp; D</t></is></c></row>' +
    '<row r="3"><c r="A3" t="n"><v>45000</v></c><c r="B3" s="1"/><c r="C3" t="str"><f>A1</f><v>calculé</v></c></row>';
  const rows = readSheet(workbook(sheet, '<si><r><t>No</t></r><r><t>m</t></r></si>'));
  assert.deepEqual(rows.map((row) => row.map((cell) => cell.text)), [['Nom', '', 'C & D'], [], ['45000', '', 'calculé']]);
  assert.equal(rows[2]![0]!.numeric, true);
  assert.throws(() => readSheet(workbook('<!DOCTYPE x [<!ENTITY a "b">]>')), /IMPORT_FILE_REFUSED/);
  assert.throws(() => readSheet(workbook(' '.repeat(25 * 1024 * 1024))), /IMPORT_TOO_LARGE/);
  assert.throws(() => readSheet(workbook('<row r="999999"><c r="A999999"><v>1</v></c></row>')), /IMPORT_TOO_LARGE/);
  assert.throws(() => readSheet(zip({ 'a.txt': 'x' })), /IMPORT_FILE_REFUSED/);
  // Tags left open are refused at once, however many follow.
  const started = Date.now();
  for (const broken of ['<row>', '<row ', '<row r="1"><c><v>']) {
    assert.throws(() => readSheet(workbook(broken.repeat(200_000))), /IMPORT_(FILE_REFUSED|TOO_LARGE)/);
  }
  assert.ok(Date.now() - started < 5000);
});

test('dates and amounts are read, never guessed', () => {
  const written = (text: string, numeric = false) => ({ text, numeric });
  assert.equal(readDate(written('14/03/2012')), '2012-03-14');
  assert.equal(readDate(written('2012-03-14')), '2012-03-14');
  assert.equal(readDate(written('45000', true)), '2023-03-15');
  assert.equal(readDate(written('45000')), undefined);
  assert.equal(readDate(written('31/02/2012')), undefined);
  assert.equal(readDate(written('03/14/2012')), undefined);
  assert.equal(readDate(written('14/03/12')), undefined);
  assert.equal(readAmount(written('1 500,5 DZD')), '1500.50');
  assert.equal(readAmount(written('1234.5', true)), '1234.50');
  assert.equal(readAmount(written('1.500,00')), undefined);
  assert.equal(readAmount(written('1,500')), undefined);
  assert.equal(readAmount(written('0')), undefined);
  assert.equal(readAmount(written('-5')), undefined);
});

test('rows: French or Arabic headers, errors by line and duplicates inside the file', () => {
  const cells = readSheet(Buffer.from('الاسم واللقب;تاريخ الميلاد;مرجع الإثبات;Couleur\n' +
    'Amine Exemple;14/03/2012;Registre;bleu\nEXEMPLE Amine;14/03/2012;Registre;\nSara Exemple;14/03/2040;;\n'));
  const parsed = readRows(members, cells, '2026-12-27');
  assert.deepEqual(parsed.ignored, ['Couleur']);
  assert.deepEqual(parsed.rows.map((row) => row.line), [2, 3, 4]);
  assert.deepEqual(parsed.issues.map((issue) => [issue.line, issue.code]),
    [[3, 'DUPLICATE_IN_FILE'], [4, 'FUTURE_DATE'], [4, 'MISSING']]);
  assert.deepEqual(readRows(balances, readSheet(Buffer.from('Débit (DZD)\n10')), '2026-12-27').missing.map((column) => column.key),
    ['account', 'reference']);
});
