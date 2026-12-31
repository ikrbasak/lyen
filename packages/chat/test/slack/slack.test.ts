import { mockModel } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { slack } from '#src/index';
import { boot } from '#test/app';
import { click, event, signed, slackmock, team } from '#test/slack/mock';
import { platformof } from '#test/slack/use';

const minute = 60_000;
const signal = AbortSignal.timeout(minute);
const place = { channel: 'C1', thread: '1700000000.000001' };

async function status(request: Request): Promise<number> {
  const { chat } = boot({ platform: slack(team), model: mockModel([]) });
  const res = await chat.respond(request);

  await expect(res.text()).resolves.toBe('');

  return res.status;
}

function changed(request: Request, headers: Readonly<Record<string, string>>): Request {
  return new Request(request, { headers: { ...Object.fromEntries(request.headers), ...headers } });
}

describe('the Slack platform', () => {
  test('answers the check of the address', async () => {
    const { chat } = boot({ platform: slack(team), model: mockModel([]) });
    const body = JSON.stringify({ type: 'url_verification', challenge: 'abc', token: 'old' });
    const res = await chat.respond(signed(body));

    await expect(res.json()).resolves.toStrictEqual({ challenge: 'abc' });
  });

  test('accepts only what Slack signed not long ago', async () => {
    const now = Date.now();
    const old = signed('{}', { time: now - 6 * minute });

    await expect(status(signed('{}'))).resolves.toBe(200);
    await expect(status(old)).resolves.toBe(401);
    await expect(status(signed('{}', { time: now + 6 * minute }))).resolves.toBe(401);
    await expect(status(signed('{}', { secret: 'other' }))).resolves.toBe(401);

    const fresh = { 'x-slack-request-timestamp': String(Math.floor(now / 1000)) };

    await expect(status(changed(signed('{}', { time: now - 6 * minute }), fresh))).resolves.toBe(
      401,
    );
    await expect(status(changed(signed('{}'), { 'x-slack-signature': '' }))).resolves.toBe(401);
  });

  test('refuses what it cannot read, what is too long and what is no POST', async () => {
    await expect(status(signed('not json'))).resolves.toBe(400);
    await expect(status(signed('x'.repeat(1_000_001)))).resolves.toBe(413);
    await expect(status(new Request('https://app.test/slack'))).resolves.toBe(405);
  });

  test('reads names, links and signs as plain text', async () => {
    const text =
      '<@U0BOT> ask <@U7|bo> in <#C2|all> about <https://a.test/x|this> &lt;b&gt; <!here>';
    const { list } = await slack(team).receive(event({ ts: '1700000000.000001', text }));

    expect(list).toMatchObject([
      { mentioned: true, text: 'ask @bo in #all about this (https://a.test/x) <b> @here' },
    ]);
  });

  test('leaves out changes, and what it does not know', async () => {
    const all = [
      { subtype: 'message_changed', ts: '1.1' },
      { type: 'reaction_added', ts: '1.1' },
      { ts: '1.1', user: undefined },
      { text: 'x' },
    ];
    for (const data of all) {
      await expect(slack(team).receive(event(data))).resolves.toStrictEqual({ list: [] });
    }

    await expect(slack(team).receive(click(undefined, ''))).resolves.toStrictEqual({ list: [] });
  });

  test('writes so that nobody else is called and no link is opened', async () => {
    const mock = await slackmock();
    const text = 'Hey <!channel> & <!subteam^S1>';
    await platformof(mock).send(place, { text }, { key: 'k', signal });
    const body: unknown = JSON.parse(String(mock.calls[0]?.asked.body));

    expect(body).toStrictEqual({
      channel: 'C1',
      thread_ts: '1700000000.000001',
      text: 'Hey &lt;!channel&gt; &amp; &lt;!subteam^S1&gt;',
      blocks: [{ type: 'markdown', text: 'Hey <\u200B!channel> & <\u200B!subteam^S1>' }],
      unfurl_links: false,
      unfurl_media: false,
      metadata: { event_type: 'lyen_answer', event_payload: { key: 'k' } },
    });
  });

  test('finds, changes and removes what it wrote', async () => {
    const mock = await slackmock();
    const platform = platformof(mock);
    const id = await platform.send(place, { text: 'One' }, { key: 'k', signal });
    const since = Date.now();

    await expect(platform.find?.(place, { key: 'k', since }, { signal })).resolves.toBe(id);
    await expect(platform.find?.(place, { key: 'z', since }, { signal })).resolves.toBeUndefined();

    await platform.edit?.(place, id, { text: 'Two' }, { signal });

    expect(mock.texts()).toStrictEqual(['Two']);

    await platform.remove?.(place, id, { signal });

    expect(mock.texts()).toStrictEqual([]);
    await expect(platform.edit?.(place, id, { text: 'x' }, { signal })).rejects.toMatchObject({
      name: 'PlatformError',
      reason: 'gone',
      code: 'message_not_found',
    });
  });

  test('asks for a name once', async () => {
    const mock = await slackmock();
    const platform = platformof(mock);

    await expect(platform.name?.('U1', { signal })).resolves.toBe('Name of U1');
    await expect(platform.name?.('U1', { signal })).resolves.toBe('Name of U1');
    expect(mock.calls).toHaveLength(1);
  });

  test('needs its secret, or anyone could sign', () => {
    expect(() => slack({ ...team, secret: '' })).toThrow('Slack needs a secret');
  });
});
