import { mockModel } from '@lyen/core';
import type { MockModel } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import type { Told } from '#test/host';
import { boot } from '#test/app';
import { event, slackmock } from '#test/slack/mock';
import type { SlackMock } from '#test/slack/mock';
import { platformof, shows } from '#test/slack/use';

type Sent = {
  readonly name?: string;
  readonly mimetype?: string;
  readonly size?: number;
  readonly url?: (mock: SlackMock) => string;
};

const png = Buffer.from('89504e470d0a1a0a', 'hex');

// Sends a message with files, and returns what the model got.
async function sent(
  files: readonly Sent[],
  told: Told,
): Promise<{ mock: SlackMock; got: unknown }> {
  const mock = await slackmock();
  mock.files.set('/files/1', told);
  const model: MockModel = mockModel(['Seen']);
  const platform = platformof(mock);
  const { chat, work } = boot({ platform, model, chat: { files: { max: 1000, count: 2 } } });
  work();
  const list = files.map(({ url, ...file }, at) => ({
    id: `F${at}`,
    name: 'cat.png',
    mimetype: 'image/png',
    size: png.byteLength,
    url_private: url?.(mock) ?? `${mock.url}/files/1`,
    ...file,
  }));
  await chat.respond(
    event({ ts: '1700000000.000001', text: 'Look', subtype: 'file_share', files: list }),
  );
  await shows(mock, ['Seen']);
  const user = model.requests[0]?.messages.find(({ role }) => role === 'user');
  return { mock, got: user?.content };
}

function without(why: string, name = 'cat.png', media = 'image/png'): unknown {
  return { type: 'text', text: JSON.stringify({ 'file left out': { name, media, why } }) };
}

const look = { type: 'text', text: 'Look' };

describe('files that people send', () => {
  test('a picture reaches the model', async () => {
    const { mock, got } = await sent([{}], { body: png });
    const file = {
      type: 'file',
      data: png.toString('base64'),
      media: 'image/png',
      name: 'cat.png',
    };

    expect(got).toStrictEqual([look, file]);

    const asked = mock.calls.find(({ method }) => method === 'files/1');

    expect(asked?.asked.headers.authorization).toBe('Bearer xoxb-test');
  });

  test('an address on another host is never asked, and gets no token', async () => {
    const other = await slackmock();
    const { got } = await sent([{ url: (): string => `${other.url}/files/1` }], { body: png });

    expect(got).toStrictEqual([look, without('could not be loaded')]);
    expect(other.calls).toStrictEqual([]);
  });

  test('a redirect to another host is not followed', async () => {
    const other = await slackmock();
    const { got } = await sent([{}], { status: 302, headers: { location: other.url }, body: '' });

    expect(got).toStrictEqual([look, without('could not be loaded')]);
    expect(other.calls).toStrictEqual([]);
  });

  test('what is too large, too many or of another kind is left out, and the model knows', async () => {
    const zip = { mimetype: 'application/zip', name: 'a\n"b.zip' };
    const large = await sent([{ size: 1001 }, zip, {}], { body: png });

    expect(large.got).toStrictEqual([
      look,
      without('too large'),
      without('a type that cannot be read', 'a "b.zip', 'application/zip'),
      without('too many files'),
    ]);
  });

  test('a file that is larger than it says is not read to its end', async () => {
    const { got } = await sent([{}], { body: Buffer.alloc(1_000_000) });

    expect(got).toStrictEqual([look, without('could not be loaded')]);
  });

  test('a page to log in is not a picture', async () => {
    const page = { headers: { 'content-type': 'text/html; charset=utf-8' }, body: '<html>' };
    const { got } = await sent([{}], page);

    expect(got).toStrictEqual([look, without('could not be loaded')]);
  });
});
