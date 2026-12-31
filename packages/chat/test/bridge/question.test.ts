import { setTimeout } from 'node:timers/promises';
import { mockModel } from '@lyen/core';
import type { Turn } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { boot } from '#test/app';
import type { Setup, Site } from '#test/app';
import { click, event, mention, slackmock } from '#test/slack/mock';
import type { SlackMock } from '#test/slack/mock';
import { platformof, shows, wait } from '#test/slack/use';

const refund = [{ name: 'refund', input: { amount: 20 } }];
const calm = 400;

type Case = Site & { readonly mock: SlackMock; readonly done: string[] };

async function begin(turns: readonly Turn[], more: Partial<Setup> = {}): Promise<Case> {
  const mock = await slackmock();
  const done: string[] = [];
  const hook = async (input: string): Promise<string> => {
    done.push(input);
    return input;
  };
  const site = boot({ platform: platformof(mock), model: mockModel(turns), hook, ...more });
  site.work();
  return { ...site, mock, done };
}

// Waits for a question with buttons, and returns their values.
async function buttons(mock: SlackMock, at = 0): Promise<readonly string[]> {
  return vi.waitFor(() => {
    const all = mock.shown[at]?.buttons.map(({ value }) => value) ?? [];

    expect(all).not.toHaveLength(0);

    return all;
  }, wait);
}

describe('questions of an agent', () => {
  test('an approval shows what will be done, and a click of someone allowed does it', async () => {
    const { chat, mock, done } = await begin([refund, 'Paid.']);
    await chat.respond(event({ ts: '1700000000.000001', text: 'Refund me' }));
    const [yes] = await buttons(mock);

    expect(mock.shown[0]).toMatchObject({
      text: '**Refund** needs your approval\nPays money back\n\n```json\n{\n  "amount": 20\n}\n```',
      buttons: [{ label: 'Approve' }, { label: 'Decline' }],
    });

    await chat.respond(click(yes));
    await vi.waitFor(() => {
      expect(mock.texts().at(-1)).toBe('Paid.');
    }, wait);

    expect(done).toStrictEqual(['refund 20']);
    expect(mock.shown[0]).toMatchObject({ buttons: [] });
    expect(mock.texts()[0]).toMatch(/_Approve · ada \(U1\)_$/u);
  });

  test('a click of someone else, and a message, approve nothing', async () => {
    const { chat, mock, done } = await begin([refund, 'Paid.']);
    await chat.respond(mention({ ts: '1700000000.000001', text: 'Refund me' }));
    const [yes, no] = await buttons(mock);
    await chat.respond(click(yes, 'U2'));
    const thread = { thread_ts: '1700000000.000001' };
    await chat.respond(mention({ ...thread, ts: '1700000000.000003', text: 'Approve' }));
    await setTimeout(calm);

    expect({ done, count: mock.shown.length }).toStrictEqual({ done: [], count: 1 });

    await chat.respond(click(no, 'U1', '1700000200.000002'));
    await vi.waitFor(() => {
      expect(mock.texts()).toHaveLength(2);
    }, wait);

    expect(done).toStrictEqual([]);
  });

  test('a repeated or old click does nothing to the next question', async () => {
    const { chat, mock, done } = await begin([refund, refund, 'Paid twice.']);
    await chat.respond(event({ ts: '1700000000.000001', text: 'Refund me' }));
    const [first] = await buttons(mock);
    await chat.respond(click(first));
    const [second] = await buttons(mock, 1);
    await chat.respond(click(first));
    await chat.respond(click(first, 'U1', '1700000200.000009'));
    await setTimeout(calm);

    expect(done).toStrictEqual(['refund 20']);

    await chat.respond(click(second, 'U1', '1700000200.000010'));
    await vi.waitFor(() => {
      expect(mock.texts().at(-1)).toBe('Paid twice.');
    }, wait);

    expect(done).toHaveLength(2);
  });

  test('the next message answers a question without buttons, in a group without a name', async () => {
    const { chat, mock, done } = await begin([[{ name: 'ask', input: 'Which city?' }], 'Good.']);
    await chat.respond(mention({ ts: '1700000000.000001', text: 'Weather' }));
    await shows(mock, ['Which city?\n\n_Reply to answer._']);
    const reply = { channel: 'C1', channel_type: 'channel', thread_ts: '1700000000.000001' };
    await chat.respond(event({ ...reply, ts: '1700000000.000002', text: 'Rome', user: 'U2' }));
    await setTimeout(calm);

    expect(done).toStrictEqual([]);

    await chat.respond(event({ ...reply, ts: '1700000000.000003', text: 'Paris' }));
    await shows(mock, ['Which city?\n\n_U1_', 'Good.']);

    expect(done).toStrictEqual(['Paris']);
  });

  test('a question can offer answers of its own', async () => {
    const question = { text: 'Size?', choices: ['S', 'M'] };
    const { chat, mock, done } = await begin([[{ name: 'ask', input: question }], 'Ordered.']);
    await chat.respond(event({ ts: '1700000000.000001', text: 'A shirt' }));
    const [, medium] = await buttons(mock);
    await chat.respond(click(medium));
    await shows(mock, ['Size?\n\n_M · ada (U1)_', 'Ordered.']);

    expect(done).toStrictEqual(['M']);
  });

  test('nothing hidden in the input is hidden from who approves', async () => {
    const hidden = 'a\u202Eb```\u200B';
    const { chat, mock } = await begin([
      [{ name: 'refund', input: { amount: 1, note: hidden } }],
      'x',
    ]);
    await chat.respond(event({ ts: '1700000000.000001', text: 'Go' }));
    await buttons(mock);

    expect(mock.texts()[0]).toContain(String.raw`"a\u202eb\u0060\u0060\u0060\u200b"`);
  });
});
