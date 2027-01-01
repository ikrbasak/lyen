import { setTimeout as sleep } from 'node:timers/promises';
import { createStore, mockModel } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { PlatformError, whatsapp } from '#src/index';
import type { Asked as Asking, Platform, Post } from '#src/index';
import { boot } from '#test/app';
import { hook, note, own, pressable, signed, whatsappmock } from '#test/whatsapp/mock';

const wait = { timeout: 15_000 };
const signal = AbortSignal.timeout(60_000);

function allow({ author }: Asking): boolean {
  return author.id === 'DE.1';
}

async function read(platform: Platform, data: unknown): Promise<unknown> {
  const { list } = await platform.receive(signed(data));
  return list;
}

async function send(platform: Platform, post: Post, channel = 'DE.1'): Promise<string> {
  return platform.send({ channel }, post, { key: 'k', signal });
}

function choices(count: number, label = 'Size'): Post {
  const buttons = Array.from({ length: count }, (_item, at) => ({
    label: `${label} ${at}`,
    value: `v:${at}`,
  }));
  return { text: 'Which?', buttons };
}

describe('the WhatsApp platform', () => {
  test('answers a message, and a click on an approval', async () => {
    const mock = await whatsappmock();
    const { platform, shown, signs } = mock;
    const model = mockModel([[{ name: 'refund', input: { amount: 1 } }], 'Paid']);
    const { chat, work } = boot({ platform, model, chat: { allow } });
    work();
    await chat.respond(signed(hook([note()])));
    const [id] = await vi.waitFor(() => {
      const values = pressable(mock);

      expect(values).toHaveLength(2);

      return values;
    }, wait);
    // The question is looked at again after five seconds, but the agent does not work.
    await sleep(6000);

    expect(signs).toStrictEqual(['wamid.1']);

    const reply = { type: 'button_reply', button_reply: { id, title: 'Yes' } };
    const click = note({ id: 'wamid.2', type: 'interactive', interactive: reply });
    const res = await chat.respond(signed(hook([click])));

    expect(res.status).toBe(200);

    await vi.waitFor(() => {
      expect(shown.at(-1)?.text?.body).toBe('Paid');
    }, wait);

    expect(shown[0]).toMatchObject({ recipient: 'DE.1' });
    expect(signs).toStrictEqual(['wamid.1', 'wamid.1']);
  });

  test('answers a message once that comes twice', async () => {
    const { platform, shown } = await whatsappmock();
    const model = mockModel(['One', 'Two']);
    const { chat, work } = boot({ platform, model });
    work();
    await chat.respond(signed(hook([note()])));
    await vi.waitFor(() => {
      expect(shown).toHaveLength(1);
    }, wait);
    await chat.respond(signed(hook([note()])));
    await chat.respond(signed(hook([note({ id: 'wamid.0', timestamp: '1700000001' })])));
    await vi.waitFor(() => {
      expect(shown.map(({ text }) => text?.body)).toStrictEqual(['One', 'Two']);
    }, wait);
  });

  test('keeps the order of messages, though the ids have none', async () => {
    const { platform } = await whatsappmock();
    const store = createStore();
    const { chat } = boot({ platform, model: mockModel([]), store });
    const late = note({ id: 'wamid.a', timestamp: '1700000002', text: { body: 'late' } });
    const early = note({ id: 'wamid.z', timestamp: '1700000001', text: { body: 'early' } });
    await chat.respond(signed(hook([late, early])));
    const entries = await store.list('');
    const saved = entries.map(({ value }) => value);

    expect(saved).toMatchObject([{ arrival: { text: 'early' } }, { arrival: { text: 'late' } }]);
  });

  test('answers the question whose address it is', async () => {
    const { platform } = await whatsappmock();
    const { chat } = boot({ platform, model: mockModel([]) });
    const ask = async (token: string): Promise<Response> => {
      const query = new URLSearchParams({
        'hub.mode': 'subscribe',
        'hub.verify_token': token,
        'hub.challenge': '<b>42',
      });
      return chat.respond(new Request(`https://app.test/whatsapp?${query.toString()}`));
    };
    const good = await ask(own.verify);

    expect(good.headers.get('content-type')).toBe('text/plain');
    await expect(good.text()).resolves.toBe('<b>42');

    const bad = await ask('other');

    expect(bad.status).toBe(403);
    await expect(bad.text()).resolves.toBe('');
  });

  test('accepts only signed requests', async () => {
    const { platform } = await whatsappmock();
    const bare = new Request('https://app.test', { method: 'POST', body: '{}' });

    await expect(platform.receive(signed({}, 'other'))).rejects.toMatchObject({ status: 401 });
    await expect(platform.receive(bare)).rejects.toMatchObject({ status: 401 });
    await expect(platform.receive(signed([]))).rejects.toMatchObject({ status: 400 });
    expect(() => whatsapp({ ...own, secret: '' })).toThrow('WhatsApp needs a secret');
  });

  test('reads who wrote, also without an id for the business', async () => {
    const { platform } = await whatsappmock();
    const author = { id: 'DE.1', name: 'Ada', phone: '4917' };

    await expect(read(platform, hook([note()]))).resolves.toMatchObject([
      { author, direct: true, time: '1700000000', place: { channel: 'DE.1' } },
    ]);
    await expect(read(platform, hook([note({ from_user_id: undefined })]))).resolves.toMatchObject([
      { author: { ...author, id: '4917' } },
    ]);
  });

  test('leaves out groups, other numbers and what is no message', async () => {
    const { platform } = await whatsappmock();
    const reaction = note({ type: 'reaction', reaction: { emoji: 'x' } });

    await expect(read(platform, hook([note({ group_id: 'G1' })]))).resolves.toStrictEqual([]);
    await expect(read(platform, hook([note()], '107'))).resolves.toStrictEqual([]);
    await expect(read(platform, hook([reaction]))).resolves.toStrictEqual([]);
    await expect(read(platform, { entry: 1 })).resolves.toStrictEqual([]);
  });

  test('offers a few answers as buttons, and more or longer ones as a list', async () => {
    const { platform, shown } = await whatsappmock();
    await send(platform, choices(3));
    await send(platform, choices(4));
    await send(platform, choices(2, 'A label that has more letters'));
    await send(platform, { ...choices(1), text: 'x'.repeat(1025) });

    expect(shown.map(({ interactive }) => interactive?.type)).toStrictEqual([
      'button',
      'list',
      'list',
      'list',
    ]);
    expect(shown[2]?.interactive?.action).toMatchObject({
      button: 'Choose',
      sections: [
        {
          rows: [
            { title: 'A label that has more le', description: 'A label that has more letters 0' },
            { description: 'A label that has more letters 1' },
          ],
        },
      ],
    });
    await expect(send(platform, choices(11))).rejects.toMatchObject({ reason: 'refused' });
  });

  test('writes to a number, if that is all it knows', async () => {
    const { platform, shown } = await whatsappmock();

    await expect(send(platform, { text: 'Hi' }, '4917')).resolves.toBe('wamid.out1');
    expect(shown).toMatchObject([{ to: '4917', text: { body: 'Hi' } }]);
  });

  test.for([
    [400, 131_056, 'limited'],
    [400, 131_047, 'refused'],
    [400, 131_000, 'offline'],
    [400, 190, 'unauthorized'],
    [429, undefined, 'limited'],
    [503, undefined, 'offline'],
  ] as const)('says why something did not work: %s %s', async ([status, code, reason]) => {
    const { platform, next } = await whatsappmock();
    next.push({ status, body: { error: { code, message: 'x' } } });

    await expect(send(platform, { text: 'Hi' })).rejects.toMatchObject({ reason });
  });

  test('loads a file only from the hosts of the platform', async () => {
    const mock = await whatsappmock();
    const other = await whatsappmock();
    mock.files.set('M1', `${mock.url}/file`).set('M2', `${other.url}/file`);
    const image = { id: 'M1', mime_type: 'image/jpeg', caption: 'Look' };
    const file = { id: 'M1', name: 'image', media: 'image/jpeg', size: 0 };

    await expect(
      read(mock.platform, hook([note({ type: 'image', image })])),
    ).resolves.toMatchObject([{ text: 'Look', files: [file] }]);
    await expect(mock.platform.load?.(file, { max: 9, signal })).resolves.toStrictEqual(
      Buffer.from('data'),
    );
    await expect(
      mock.platform.load?.({ ...file, id: 'M2' }, { max: 9, signal }),
    ).rejects.toStrictEqual(new PlatformError('refused', 'not a file of WhatsApp'));
    expect(other.asked).toStrictEqual([]);
  });
});
