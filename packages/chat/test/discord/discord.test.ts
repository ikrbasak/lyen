import { mockModel } from '@lyen/core';
import type { Turn } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { discord } from '#src/index';
import type { DiscordOptions, Platform } from '#src/index';
import { boot } from '#test/app';
import type { Site } from '#test/app';
import { bot, discordmock, key, named, pressed, said, signed } from '#test/discord/mock';
import type { DiscordMock } from '#test/discord/mock';

const wait = { timeout: 15_000 };
const signal = AbortSignal.timeout(60_000);

function platformof({ url }: DiscordMock, more: Partial<DiscordOptions> = {}): Platform {
  return discord({ ...bot, url, files: [url], pace: 50, ...more });
}

// An app that is connected.
async function begin(
  turns: readonly Turn[],
  more: Partial<DiscordOptions> = {},
): Promise<Site & { readonly mock: DiscordMock }> {
  const mock = await discordmock();
  const site = boot({ platform: platformof(mock, more), model: mockModel(turns) });
  site.work();
  await vi.waitFor(() => {
    expect(mock.lines.size).toBe(1);
  }, wait);
  return { ...site, mock };
}

async function shows({ texts }: DiscordMock, expected: readonly string[]): Promise<void> {
  await vi.waitFor(() => {
    expect(texts()).toStrictEqual(expected);
  }, wait);
}

describe('the Discord platform', () => {
  test('answers a direct message that comes over the connection', async () => {
    const { mock } = await begin(['Hello']);
    mock.tell('MESSAGE_CREATE', said({}));
    await shows(mock, ['Hello']);

    expect(mock.shown).toMatchObject([{ channel: '100' }]);

    expect(mock.frames[0]).toMatchObject({ op: 2, data: { token: 'dc-test', intents: 4608 } });
  });

  test('opens a thread for a message in a channel, and goes on in it', async () => {
    const { mock } = await begin(['One', 'Two']);
    mock.tell('MESSAGE_CREATE', named({ content: '<@900> hi' }));
    await shows(mock, ['One']);
    mock.tell('MESSAGE_CREATE', named({ id: '1002', channel_id: '1001', channel_type: 11 }));
    await shows(mock, ['One', 'Two']);

    expect(mock.shown.map(({ channel }) => channel)).toStrictEqual(['1001', '1001']);
    expect(mock.calls.filter(({ name }) => name.endsWith('/threads'))).toHaveLength(1);
  });

  test('ignores itself, bots, webhooks and messages for others', async () => {
    const { mock } = await begin(['Only this']);
    mock.tell('MESSAGE_CREATE', said({ id: '1', author: { id: '900', bot: true } }));
    mock.tell('MESSAGE_CREATE', said({ id: '2', author: { id: '7', bot: true } }));
    mock.tell('MESSAGE_CREATE', said({ id: '3', webhook_id: '5' }));
    mock.tell('MESSAGE_CREATE', named({ id: '4', mentions: [] }));
    mock.tell('MESSAGE_CREATE', said({ id: '5', type: 7 }));
    mock.tell('MESSAGE_CREATE', said({ id: '6' }));
    await shows(mock, ['Only this']);

    expect(mock.shown).toHaveLength(1);
  });

  test('takes clicks over the connection and over the endpoint', async () => {
    const pay = [{ name: 'refund', input: { amount: 1 } }];
    const { mock, chat } = await begin([pay, pay, 'Paid'], { key });
    mock.tell('MESSAGE_CREATE', said({}));
    const yes = async (at: number): Promise<string> =>
      vi.waitFor(() => {
        const value = mock.shown[at]?.buttons[0];

        expect(value).toMatch(/:0$/u);

        return String(value);
      }, wait);
    mock.tell('INTERACTION_CREATE', pressed(await yes(0)));
    const res = await chat.respond(signed(pressed(await yes(1), 'U1', '7002')));

    await expect(res.json()).resolves.toStrictEqual({ type: 6 });

    await vi.waitFor(() => {
      expect(mock.texts().at(-1)).toBe('Paid');
    }, wait);
    const names = mock.calls.map(({ name }) => name);

    expect(names).toContain('POST /interactions/7001/tok/callback');
  });

  test('accepts only what Discord signed not long ago', async () => {
    const platform = discord({ ...bot, key });
    const ping = { type: 1 };

    await expect(platform.receive(signed(ping))).resolves.toStrictEqual({
      list: [],
      reply: { type: 1 },
    });

    const old = signed(ping, Date.now() - 360_000);

    await expect(platform.receive(old)).rejects.toMatchObject({ status: 401 });

    const headers = Object.fromEntries(signed(ping).headers);
    const init = { method: 'POST', headers, body: '{"type":3}' };
    const other = new Request('https://app.test', init);

    await expect(platform.receive(other)).rejects.toMatchObject({ status: 401 });
    await expect(discord(bot).receive(signed(ping))).rejects.toMatchObject({ status: 401 });
  });

  test('a message that is sent again with its key is there once', async () => {
    const mock = await discordmock();
    const platform = platformof(mock);
    const place = { channel: '100' };
    const first = await platform.send(place, { text: 'Hi' }, { key: 'k', signal });

    await expect(platform.send(place, { text: 'Hi' }, { key: 'k', signal })).resolves.toBe(first);

    await platform.edit?.(place, first, { text: 'Ho' }, { signal });

    expect(mock.texts()).toStrictEqual(['Ho']);

    await platform.remove?.(place, first, { signal });

    expect(mock.texts()).toStrictEqual([]);
  });

  test('says why something did not work', async () => {
    const mock = await discordmock();
    const platform = platformof(mock);
    const send = async (channel = '100'): Promise<string> =>
      platform.send({ channel }, { text: 'Hi' }, { key: 'k', signal });
    mock.next.push(() => ({ status: 429, body: { retry_after: 0.5, global: false } }));

    await expect(send()).rejects.toMatchObject({ reason: 'limited', after: 500 });

    mock.next.push(() => ({ status: 502, body: 'bad' }));

    await expect(send()).rejects.toMatchObject({ reason: 'offline' });

    mock.next.push(() => ({ status: 403, body: { code: 50_013 } }));

    await expect(send()).rejects.toMatchObject({ reason: 'refused', code: '50013' });
    await expect(send('404')).rejects.toMatchObject({ reason: 'gone' });

    const wrong = platformof(mock, { token: 'x' }).send(
      { channel: '100' },
      { text: '' },
      { key: 'k', signal },
    );

    await expect(wrong).rejects.toMatchObject({ reason: 'unauthorized' });
  });

  test('loads files from its own hosts only, and sends them no token', async () => {
    const mock = await discordmock();
    const file = { id: '1', name: 'a', media: 'image/png', size: 4 };
    const load = platformof(mock).load?.(
      { ...file, url: `${mock.url}/files/1` },
      { max: 9, signal },
    );

    await expect(load).resolves.toStrictEqual(Buffer.from('data'));
    expect(mock.calls[0]?.asked.headers.authorization).toBeUndefined();

    const other = { ...file, url: `${mock.url}/files/1` };
    const real = discord(bot).load?.(other, { max: 9, signal });

    await expect(real).rejects.toMatchObject({ reason: 'refused' });
  });
});
