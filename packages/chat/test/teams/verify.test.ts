import { mockModel } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { teams } from '#src/index';
import { boot } from '#test/app';
import { forged, own, request, teamsmock } from '#test/teams/mock';
import type { Change } from '#test/teams/mock';

const old = Math.floor(Date.now() / 1000) - 4000;

const wrong: readonly (readonly [string, Change])[] = [
  ['for another bot', { claims: { aud: 'app-2' } }],
  ['of another issuer', { claims: { iss: 'https://sts.windows.net/x/' } }],
  ['that is over', { claims: { exp: old } }],
  ['that has no end', { claims: { exp: undefined } }],
  ['that is not valid yet', { claims: { nbf: old + 8000 } }],
  ['for another address', { claims: { serviceurl: 'https://evil.test' } }],
  ['without an address', { claims: { serviceurl: undefined } }],
  ['without a signature', { head: { alg: 'none' } }],
  ['signed with a shared secret', { head: { alg: 'HS256' } }],
  ['with a key that nobody knows', { head: { kid: 'K2' } }],
  ['of another channel', { data: { channelId: 'webchat' } }],
];

describe('requests of Teams', () => {
  test('are accepted if they are signed, and the keys are kept', async () => {
    const { platform, url, count } = await teamsmock();
    await platform.receive(await request(url));
    const { list } = await platform.receive(await request(url));

    expect(list).toHaveLength(1);
    expect(count(/^\/keys$/u)).toBe(1);
  });

  test.for(wrong)('are refused with a token %s', async ([, change]) => {
    const { platform, url } = await teamsmock();

    await expect(platform.receive(await request(url, change))).rejects.toMatchObject({
      status: 401,
    });
  });

  test('are refused if someone changed the token, or there is none', async () => {
    const { platform, url } = await teamsmock();
    const good = await request(url);
    const send = async (authorization: string): Promise<unknown> =>
      platform.receive(
        new Request(good.url, { method: 'POST', headers: { authorization }, body: '{}' }),
      );

    await expect(send(forged(good, { aud: 'app-1' }))).rejects.toMatchObject({ status: 401 });
    await expect(send('')).rejects.toMatchObject({ status: 401 });
    await expect(send('Bearer x')).rejects.toMatchObject({ status: 401 });
  });

  test('are refused if the key is not for Teams', async () => {
    const { platform, url, keys } = await teamsmock();
    keys.push({ ...keys.pop(), endorsements: ['webchat'] });

    await expect(platform.receive(await request(url))).rejects.toMatchObject({ status: 401 });
  });

  test('look for a new key, but not each time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { platform, url, keys, count } = await teamsmock();
    await platform.receive(await request(url));
    keys.push({ ...keys[0], kid: 'K2' });
    const fresh = async (): Promise<unknown> =>
      platform.receive(await request(url, { head: { kid: 'K2' } }));

    await expect(fresh()).rejects.toMatchObject({ status: 401 });
    expect(count(/^\/keys$/u)).toBe(1);

    vi.advanceTimersByTime(61_000);

    await expect(fresh()).resolves.toMatchObject({ list: [{ text: 'Hi' }] });

    vi.useRealTimers();
  });

  test('come again if the keys cannot be read', async () => {
    const { url } = await teamsmock();
    const platform = teams({ ...own, keys: 'http://127.0.0.1:1' });
    const { chat } = boot({ platform, model: mockModel([]) });
    const res = await chat.respond(await request(url));

    expect(res.status).toBe(500);
  });
});
