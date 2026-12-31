import { setTimeout } from 'node:timers/promises';
import { createStore, mockModel } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import type { Told } from '#test/host';
import { boot, halting } from '#test/app';
import { recorder } from '#test/log';
import { event, mention, slackmock } from '#test/slack/mock';
import { platformof, shows, wait } from '#test/slack/use';

const hi = { ts: '1700000000.000001', text: 'Hi' };
const fail =
  (error: string): (() => Told) =>
  () => ({ body: { ok: false, error } });

describe('when something goes wrong', () => {
  test('waits as long as the platform says', async () => {
    const mock = await slackmock();
    mock.next.push(() => ({
      status: 429,
      headers: { 'retry-after': '1' },
      body: { ok: false, error: 'ratelimited' },
    }));
    const { chat, work } = boot({ platform: platformof(mock), model: mockModel(['Hello']) });
    work();
    const from = Date.now();
    await chat.respond(event(hi));
    await shows(mock, ['Hello']);

    expect(Date.now() - from).toBeGreaterThanOrEqual(1000);
    expect(mock.calls.map(({ method }) => method)).toStrictEqual([
      'chat.postMessage',
      'chat.postMessage',
    ]);
  });

  test('tries again when the platform is down, and does not write twice', async () => {
    const mock = await slackmock();
    mock.next.push(() => ({ status: 503, body: 'down' }));
    const { chat, work } = boot({ platform: platformof(mock), model: mockModel(['Hello']) });
    work();
    await chat.respond(event(hi));
    await shows(mock, ['Hello']);

    // It asks first whether the message is there, because it may have been written, and
    // then makes sure of its text, because a platform can return an older one.
    await vi.waitFor(() => {
      expect(mock.calls.map(({ method }) => method)).toStrictEqual([
        'chat.postMessage',
        'conversations.history',
        'chat.postMessage',
        'chat.update',
      ]);
    }, wait);
  });

  test('gives up what the platform refuses, and goes on with the next message', async () => {
    const mock = await slackmock();
    mock.next.push(fail('is_archived'), fail('is_archived'));
    const { chat, work } = boot({ platform: platformof(mock), model: mockModel(['One', 'Two']) });
    work();
    await chat.respond(event(hi));
    await vi.waitFor(() => {
      expect(mock.next.length).toBeLessThan(2);
    }, wait);
    await setTimeout(300);
    mock.next.length = 0;
    await chat.respond(event({ ts: '1700000000.000002', text: 'More' }));
    await vi.waitFor(() => {
      expect(mock.texts()).toContain('Two');
    }, wait);
  });

  test('never logs a token or what people write', async () => {
    const mock = await slackmock();
    mock.next.push(fail('invalid_auth'));
    const { log, lines } = recorder();
    const { chat, work } = boot({ platform: platformof(mock), model: mockModel(['Answer!']), log });
    work();
    await chat.respond(event({ ...hi, text: 'Private words' }));
    await shows(mock, ['Answer!']);

    expect(lines.join('')).toContain('invalid_auth');
    expect(lines.join('')).not.toMatch(/xoxb|Private words|Answer!/u);
  });

  test('a message that comes while the agent works is read by it', async () => {
    const mock = await slackmock();
    const gate = Promise.withResolvers<boolean>();
    const inner = mockModel(['Working on it', 'Both done']);
    const model = halting(inner, gate.promise);
    const { chat, work } = boot({ platform: platformof(mock), model });
    work();
    await chat.respond(event(hi));
    await shows(mock, ['Working']);
    await chat.respond(event({ ts: '1700000000.000002', text: 'And this' }));
    await setTimeout(300);
    gate.resolve(true);
    await shows(mock, ['Working on it', 'Both done']);

    expect(inner.requests).toHaveLength(2);
  });

  test('stops at once, and leaves the rest to others', async () => {
    const mock = await slackmock();
    const store = createStore();
    const gate = Promise.withResolvers<boolean>();
    const model = halting(mockModel(['Slow answer']), gate.promise);
    const first = boot({ platform: platformof(mock), store, model });
    first.work();
    const worker = first.chat.work({ poll: 20 });
    await first.chat.respond(event(hi));
    await shows(mock, ['Slow']);
    await worker.stop();
    gate.resolve(true);
    await shows(mock, ['Slow answer']);

    expect(mock.shown).toHaveLength(1);
  });

  test('one conversation for a whole channel, if the user wants that', async () => {
    const mock = await slackmock();
    const model = mockModel(['One', 'Two']);
    const chat = { per: 'channel' } as const;
    const site = boot({ platform: platformof(mock), model, chat });
    site.work();
    await site.chat.respond(mention(hi));
    await shows(mock, ['One']);
    await site.chat.respond(mention({ ts: '1700000000.000002', text: 'More', user: 'U2' }));
    await shows(mock, ['One', 'Two']);

    expect(mock.shown.map(({ thread }) => thread)).toStrictEqual([undefined, undefined]);
    expect(model.requests[1]?.messages.length).toBeGreaterThan(2);
  });
});
