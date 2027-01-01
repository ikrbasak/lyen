import { mockModel } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { PlatformError, teams } from '#src/index';
import type { Place, Platform } from '#src/index';
import { boot } from '#test/app';
import { own, pressable, request, rowsof, teamsmock } from '#test/teams/mock';
import type { Fields, Mock } from '#test/teams/mock';

const wait = { timeout: 15_000 };
const signal = AbortSignal.timeout(60_000);
const call = { key: 'k', signal };
const channel = '19:abc@thread.tacv2';

async function send({ platform, url }: Mock): Promise<string> {
  return platform.send({ channel, url }, { text: 'Hi' }, call);
}

async function read({ platform, url }: Mock, data: Fields): Promise<unknown> {
  const { list } = await platform.receive(await request(url, { data }));
  return list;
}

function inside(root: string): Fields {
  const conversation = { id: `${channel};messageid=${root}`, conversationType: 'channel' };
  const text = '<at>Helper</at>&nbsp;ask <at id="1">Bob</at>';
  const entities = [
    { type: 'mention', mentioned: { id: '28:app-1' }, text: '<at>Helper</at>' },
    { type: 'mention', mentioned: { id: '29:bob' }, text: '<at id="1">Bob</at>' },
  ];
  return { conversation, text, entities };
}

describe('the Teams platform', () => {
  test('answers a message, and a click on an approval', async () => {
    const mock = await teamsmock();
    const { platform, url, shown } = mock;
    const model = mockModel([[{ name: 'refund', input: { amount: 1, note: '[x](y)' } }], 'Paid']);
    const { chat, work } = boot({ platform, model });
    work();
    await chat.respond(await request(url));
    const [value] = await vi.waitFor(() => {
      const values = pressable(mock);

      expect(values).toHaveLength(2);

      return values;
    }, wait);
    const block = rowsof(mock).find(({ type }) => type === 'RichTextBlock');

    // What a tool gets is no Markdown, so it cannot look like something else.
    expect(block?.inlines?.[0]?.text).toContain('"note": "[x](y)"');

    const action = { type: 'Action.Execute', verb: 'answer', data: { value } };
    const data = { type: 'invoke', name: 'adaptiveCard/action', id: 'f:1', value: { action } };
    const res = await chat.respond(await request(url, { data }));

    await expect(res.json()).resolves.toMatchObject({ statusCode: 200 });

    await vi.waitFor(() => {
      expect([...shown.values()].at(-1)?.text).toBe('Paid');
    }, wait);

    // The buttons are gone.
    expect([...shown.values()].filter(({ attachments }) => attachments)).toStrictEqual([]);
  });

  test('answers in the thread of a channel', async () => {
    const { platform, url, shown } = await teamsmock();
    const { chat, work } = boot({ platform, model: mockModel(['Done']) });
    work();
    await chat.respond(await request(url, { data: inside('1700000000001') }));
    await vi.waitFor(() => {
      expect(shown.get('m1')).toMatchObject({
        text: 'Done',
        spot: `${channel};messageid=1700000000001`,
      });
    }, wait);
  });

  test('knows where a message is, and whether the bot is named', async () => {
    const mock = await teamsmock();
    const place = { channel, url: mock.url };
    const text = 'ask @Bob';

    await expect(read(mock, {})).resolves.toMatchObject([
      { direct: true, mentioned: false, author: { id: 'U1', name: 'Ada' } },
    ]);
    await expect(read(mock, inside('1700000000001'))).resolves.toMatchObject([
      { direct: false, mentioned: true, text, root: '1700000000001', place },
    ]);
    await expect(read(mock, inside('16'))).resolves.toMatchObject([
      { mentioned: true, place: { ...place, thread: '16' } },
    ]);
    await expect(
      read(mock, { conversation: { id: '19:x', conversationType: 'groupChat' } }),
    ).resolves.toMatchObject([{ direct: false, mentioned: false, place: { channel: '19:x' } }]);
  });

  test('leaves out itself, other tenants and what is no message', async () => {
    const mock = await teamsmock();

    await expect(read(mock, { from: { id: '28:app-1' } })).resolves.toStrictEqual([]);
    await expect(
      read(mock, { channelData: { tenant: { id: 'tenant-2' } } }),
    ).resolves.toStrictEqual([]);
    await expect(read(mock, { channelData: {} })).resolves.toStrictEqual([]);
    await expect(read(mock, { type: 'conversationUpdate' })).resolves.toStrictEqual([]);
    await expect(read(mock, { text: '' })).resolves.toStrictEqual([]);
    await expect(read(mock, { from: { id: '28:other' } })).resolves.toMatchObject([
      { author: { bot: true } },
    ]);
  });

  test('writes, changes and removes, with one token', async () => {
    const { platform, url, shown, count } = await teamsmock();
    const place: Place = { channel, thread: '16', url: `${url}/` };
    const id = await platform.send(place, { text: '![x](https://a.test) <img src="y">' }, call);

    expect(shown.get(id)).toMatchObject({
      text: '!\u200B[x](https://a.test) <\u200Bimg src="y">',
      spot: `${channel};messageid=16`,
    });

    await platform.edit?.(place, id, { text: 'Two' }, { signal });

    expect(shown.get(id)?.text).toBe('Two');

    await platform.remove?.(place, id, { signal });

    expect(shown.size).toBe(0);
    expect(count(/token$/u)).toBe(1);
  });

  test('has at most six buttons in a row', async () => {
    const mock = await teamsmock();
    const buttons = Array.from({ length: 8 }, (_item, at) => ({ label: `${at}`, value: `v${at}` }));
    await mock.platform.send({ channel, url: mock.url }, { text: 'Which?', buttons }, call);

    expect(rowsof(mock).map(({ actions }) => actions?.length)).toStrictEqual([undefined, 6, 2]);
  });

  test('gets a new token when the old one is over or refused', async () => {
    const short = await teamsmock(300);
    await send(short);
    await send(short);

    expect(short.count(/token$/u)).toBe(2);

    const mock = await teamsmock();
    mock.next.push({ status: 401 });

    await expect(send(mock)).rejects.toMatchObject({ reason: 'unauthorized' });

    await send(mock);

    expect(mock.count(/token$/u)).toBe(2);
  });

  test.for([
    [403, 'refused'],
    [404, 'gone'],
    [412, 'limited'],
    [429, 'limited'],
    [502, 'offline'],
  ] as const)('says why something did not work: %s', async ([status, reason]) => {
    const { platform, url, next } = await teamsmock();
    const headers = { 'retry-after': '3' };
    next.push({ status, headers, body: { error: { code: 'Some', message: 'x' } } });

    await expect(platform.send({ channel, url }, { text: 'Hi' }, call)).rejects.toMatchObject({
      reason,
    });
  });

  test('never says the secret', async () => {
    const lost: Platform = teams({ ...own, login: 'http://127.0.0.1:1' });
    const sent = lost.send({ channel }, { text: 'Hi' }, call);

    await expect(sent).rejects.toStrictEqual(new PlatformError('offline', 'unreachable'));
    expect(() => teams({ ...own, secret: '' })).toThrow('Teams needs a secret');
  });

  test('takes only the id of a tenant, however it is written', async () => {
    const mock = await teamsmock();
    const channelData = { tenant: { id: own.tenant.toUpperCase() } };

    await expect(read(mock, { channelData })).resolves.toHaveLength(1);
    expect(() => teams({ ...own, tenant: 'example.com' })).toThrow('the id of the tenant');
    expect(() => teams({ ...own, tenant: 'botframework.com' })).not.toThrow();
  });

  test('loads a picture only from its hosts, and tells of a document', async () => {
    const mock = await teamsmock();
    const document = 'application/vnd.microsoft.teams.file.download.info';
    const attachments = [
      { contentType: 'image/*', contentUrl: `${mock.url}/picture` },
      { contentType: document, name: 'a.pdf', content: { uniqueId: 'D1' } },
      { contentType: 'text/html', content: '<p>Hi</p>' },
    ];
    const image = { id: 'x', name: 'image', media: 'image/*', size: 0 };

    await expect(read(mock, { attachments })).resolves.toMatchObject([
      {
        files: [
          { name: 'image', media: 'image/*' },
          { name: 'a.pdf', media: document },
        ],
      },
    ]);

    const load = async (url: string): Promise<Uint8Array | undefined> =>
      mock.platform.load?.({ ...image, url }, { max: 9, signal });

    await expect(load(`${mock.url}/picture`)).resolves.toStrictEqual(Buffer.from('data'));
    await expect(load('https://evil.test/picture')).rejects.toMatchObject({ reason: 'refused' });
  });
});
