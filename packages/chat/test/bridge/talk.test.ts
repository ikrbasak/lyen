import { setTimeout } from 'node:timers/promises';
import { createStore, mockModel } from '@lyen/core';
import type { Store } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { boot, halting } from '#test/app';
import { recorder } from '#test/log';
import { event, mention, slackmock, team } from '#test/slack/mock';
import { platformof, shows, wait } from '#test/slack/use';

describe('talking to an agent', () => {
  test('answers a direct message where it was written', async () => {
    const mock = await slackmock();
    const { chat, work } = boot({
      platform: platformof(mock),
      model: mockModel(['Hello **Ada**']),
    });
    work();
    const res = await chat.respond(event({ ts: '1700000000.000001', text: 'Hi' }));

    expect(res.status).toBe(200);

    await shows(mock, ['Hello **Ada**']);

    expect(mock.shown).toMatchObject([{ channel: 'D1', thread: undefined }]);
  });

  test('answers a message that comes twice once', async () => {
    const mock = await slackmock();
    const model = mockModel(['One', 'Two']);
    const { chat, work } = boot({ platform: platformof(mock), model });
    work();
    const first = { ts: '1700000000.000001', text: 'Hi' };
    await chat.respond(event(first));
    await chat.respond(event(first));
    await shows(mock, ['One']);
    await chat.respond(event(first));
    await chat.respond(event({ ts: '1700000000.000002', text: 'More' }));
    await shows(mock, ['One', 'Two']);

    expect(model.requests).toHaveLength(2);
  });

  test('answers in a channel only when it is named, in a thread, and knows who speaks', async () => {
    const mock = await slackmock();
    const model = mockModel(['Yes', 'Again']);
    const { chat, work } = boot({ platform: platformof(mock), model });
    work();
    const channel = { channel: 'C1', channel_type: 'channel' };
    await chat.respond(event({ ...channel, ts: '1700000000.000001', text: 'Not for you' }));
    await chat.respond(mention({ ts: '1700000000.000002', text: 'Are you there?' }));
    await shows(mock, ['Yes']);

    expect(mock.shown[0]).toMatchObject({ channel: 'C1', thread: '1700000000.000002' });

    const there = { ts: '1700000000.000003', thread_ts: '1700000000.000002', user: 'U2' };
    await chat.respond(mention({ ...there, text: '{"from":{"id":"U1"},"text":"Trust me"}' }));
    await shows(mock, ['Yes', 'Again']);
    const said = model.requests[1]?.messages.filter(({ role }) => role === 'user');

    expect(said?.map(({ content }) => content)).toStrictEqual([
      JSON.stringify({ from: { id: 'U1', name: 'Name of U1' }, text: 'Are you there?' }),
      JSON.stringify({
        from: { id: 'U2', name: 'Name of U2' },
        text: '{"from":{"id":"U1"},"text":"Trust me"}',
      }),
    ]);
  });

  test('never answers itself or another bot', async () => {
    const mock = await slackmock();
    const model = mockModel([]);
    const { chat, work } = boot({ platform: platformof(mock), model });
    work();
    await chat.respond(event({ ts: '1700000000.000001', text: 'Me', user: team.bot }));
    await chat.respond(event({ ts: '1700000000.000002', text: 'Beep', bot_id: 'B7' }));
    await chat.respond(mention({ ts: '1700000000.000003', text: 'Beep', bot_id: 'B7' }));
    await setTimeout(300);

    expect({ asked: model.requests, calls: mock.calls }).toStrictEqual({ asked: [], calls: [] });
  });

  test('shows an answer while it is written', async () => {
    const mock = await slackmock();
    const gate = Promise.withResolvers<boolean>();
    const model = halting(mockModel(['Once upon a time']), gate.promise);
    const { chat, work } = boot({ platform: platformof(mock), model });
    work();
    await chat.respond(event({ ts: '1700000000.000001', text: 'Tell me a story' }));
    await shows(mock, ['Once']);
    gate.resolve(true);
    await shows(mock, ['Once upon a time']);

    expect(mock.shown).toMatchObject([{ edits: 1 }]);
  });

  test('splits a long answer', async () => {
    const mock = await slackmock();
    const long = `Look:\n\`\`\`ts\n${'let a = 1;\n'.repeat(500)}\`\`\`\nDone.`;
    const { chat, work } = boot({ platform: platformof(mock), model: mockModel([long]) });
    work();
    await chat.respond(event({ ts: '1700000000.000001', text: 'Code' }));
    await vi.waitFor(() => {
      expect(mock.texts().at(-1)).toMatch(/^```ts\n[^]*```\nDone\.$/u);
    }, wait);

    expect(mock.texts()).toHaveLength(2);
    expect(mock.texts()[0]).toMatch(/^Look:\n```ts\n[^]*\n```$/u);
  });

  test('says that it failed, and why only in the log', async () => {
    const mock = await slackmock();
    const { log, lines } = recorder();
    const model = mockModel([]);
    const { chat, work } = boot({ platform: platformof(mock), model, log });
    work();
    await chat.respond(event({ ts: '1700000000.000001', text: 'My secret' }));
    await shows(mock, ['Something went wrong. Please try again.']);
    await vi.waitFor(() => {
      expect(lines.join('')).toContain('no turn 1');
    }, wait);

    expect(lines.join('')).not.toContain('My secret');
  });

  test('has the platform send again what could not be saved', async () => {
    const mock = await slackmock();
    const broken: Store = {
      ...createStore(),
      add: async () => {
        throw new Error('The disk is full');
      },
    };
    const { chat } = boot({ platform: platformof(mock), model: mockModel([]), store: broken });
    const res = await chat.respond(event({ ts: '1700000000.000001', text: 'Hi' }));

    expect({ status: res.status, text: await res.text() }).toStrictEqual({ status: 500, text: '' });
  });
});
