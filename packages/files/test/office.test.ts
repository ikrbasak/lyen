import { Buffer } from 'node:buffer';
import { describe, expect, test } from 'vitest';
import { docx, pptx, xlsx } from '#src/index';
import { book, deck, line, para, rels, row, shape, word, zip } from '#test/zips';

async function good(end?: number): Promise<Buffer> {
  const file = await word(para('a'));
  return file.subarray(0, end);
}
const old = Buffer.from('D0CF11E0A1B11AE1', 'hex');
const start = { '_rels/.rels': rels(['a', 'officeDocument', 'a.xml']) };
const body = `<w:document><w:body>${para('a')}</w:body></w:document>`;

describe('office files that cannot be read', () => {
  test.each([
    ['nothing', Buffer.alloc(0), 'damaged'],
    ['a text', Buffer.from('hello, this is not a file of Word'), 'damaged'],
    ['the start of a file', good(-40), 'damaged'],
    ['a zip file without a document', zip({ 'a.txt': 'a' }), 'damaged'],
    ['a document that is missing', zip(start), 'damaged'],
    ['a part with a wrong sum', zip({ ...start, 'a.xml': body }, { crc: 1 }), 'damaged'],
    ['another kind of office file', book([{ name: 'A', rows: row(1, 'a') }]), 'damaged'],
    ['a file from before 2007', Buffer.concat([old, Buffer.alloc(600)]), 'damaged'],
    [
      'a file with a password',
      Buffer.concat([old, Buffer.alloc(600), Buffer.from('EncryptedPackage', 'utf16le')]),
      'locked',
    ],
    ['a zip file with a password', zip({ ...start, 'a.xml': body }, { flags: 1 }), 'locked'],
    ['a file without text', word(''), 'empty'],
  ])('%s is a clear error', async (_name, file, reason) => {
    await expect(docx(await file)).rejects.toMatchObject({ name: 'FileError', reason });
  });

  test('each reader takes only its own kind', async () => {
    await expect(xlsx(await good())).rejects.toThrow(
      'The Excel file cannot be read: it is of another kind',
    );
    await expect(pptx(await good())).rejects.toThrow('The PowerPoint file cannot be read');
    await expect(docx(await deck([{ tree: shape('', line('a')) }]))).rejects.toMatchObject({
      reason: 'damaged',
    });
  });

  test('a file whose parts are not packed, or in another encoding, is read', async () => {
    const wide = Buffer.concat([Buffer.from([255, 254]), Buffer.from(body, 'utf16le')]);

    await expect(
      docx(await zip({ ...start, 'a.xml': body }, { plain: true })),
    ).resolves.toMatchObject({
      text: 'a',
    });
    await expect(docx(await zip({ ...start, 'a.xml': wide }))).resolves.toMatchObject({
      text: 'a',
    });
  });

  test('a small file cannot unpack to gigabytes', async () => {
    const bomb = await word(' '.repeat(300_000_000));

    expect(bomb.length).toBeLessThan(1_000_000);
    await expect(docx(bomb)).rejects.toMatchObject({
      reason: 'limit',
      message: 'The Word file unpacks to more than 200000000 bytes',
    });
  });

  test('a small file cannot show one large slide again and again', async () => {
    const file = await zip({
      '_rels/.rels': rels(['a', 'officeDocument', 'a.xml']),
      'a.xml': `<presentation>${'<sldId id="s"/>'.repeat(1000)}</presentation>`,
      '_rels/a.xml.rels': rels(['s', 'slide', 's.xml']),
      's.xml': `<sld><pad>${' '.repeat(1_000_000)}</pad></sld>`,
    });

    await expect(pptx(file)).rejects.toMatchObject({ reason: 'limit', message: /unpacks/u });
  });

  test('a long text that many cells share cannot take all the memory', async () => {
    const strings = `<si><t>${'long '.repeat(200_000)}</t></si>`;
    const rows = `<row>${'<c t="s"><v>0</v></c>'.repeat(1000)}</row>`;

    await expect(xlsx(await book([{ name: 'A', rows }], { strings }))).rejects.toMatchObject({
      reason: 'limit',
    });
  });

  test('things inside each other without end are refused at once', async () => {
    await expect(docx(await word('<w:sdt>'.repeat(200_000)))).rejects.toMatchObject({
      reason: 'limit',
      message: 'The Word file has more than 500 elements inside each other',
    });
  });

  test('an entity of a file is not followed', async () => {
    const evil = `<!DOCTYPE a [<!ENTITY b SYSTEM "file:///etc/passwd">]><w:document><w:body>${para('x&b;')}</w:body></w:document>`;

    await expect(docx(await zip({ ...start, 'a.xml': evil }))).resolves.toMatchObject({
      text: 'x&b;',
    });
  });

  test('stops when it is told to, or when it takes too long', async () => {
    const stop = AbortSignal.abort(new Error('enough'));

    await expect(docx(await good(), { signal: stop })).rejects.toThrow('enough');
    await expect(docx(await good(), { timeout: 1 })).rejects.toMatchObject({
      reason: 'limit',
      message: 'The Word file took more than 1 ms',
    });
  });
});
