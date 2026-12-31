import { mockModel } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { PlatformError, telegram } from '#src/index';
import type { Asked as Asking, Platform } from '#src/index';
import { boot } from '#test/app';
import { host } from '#test/host';
import type { Asked, Told } from '#test/host';

// Speaks the parts of the Bot API that the adapter uses, as the official page describes them:
// https://core.telegram.org/bots/api#making-requests
// https://core.telegram.org/bots/api#sendrichmessage
// https://core.telegram.org/bots/api#editmessagetext

const wait = { timeout: 15_000 };
const own = { token: '900:test', secret: 'shhh', bot: 'Helper_Bot' } as const;
const signal = AbortSignal.timeout(60_000);

const body = z.object({
  chat_id: z.string().optional(),
  message_id: z.number().optional(),
  message_thread_id: z.number().optional(),
  rich_message: z.object({ markdown: z.string() }).optional(),
  reply_markup: z
    .object({ inline_keyboard: z.array(z.array(z.object({ callback_data: z.string().max(64) }))) })
    .optional(),
});

type Shown = {
  readonly text: string;
  readonly thread: number | undefined;
  readonly values: string[];
};
type Mock = {
  readonly platform: Platform;
  readonly shown: Map<number, Shown>;
  readonly asked: Asked[];
  readonly next: Told[];
};

function act(shown: Mock['shown'], name: string, data: z.infer<typeof body>): Told {
  const { message_id: old = shown.size + 1, rich_message: rich, reply_markup: markup } = data;
  const next = {
    text: rich?.markdown ?? '',
    thread: data.message_thread_id,
    values: (markup?.inline_keyboard ?? []).flat().map((button) => button.callback_data),
  };
  if (name === 'deleteMessage') {
    shown.delete(old);
    return { body: { ok: true, result: true } };
  }
  if (JSON.stringify(shown.get(old)) === JSON.stringify(next)) {
    const description = 'Bad Request: message is not modified';
    return { status: 400, body: { ok: false, error_code: 400, description } };
  }
  shown.set(old, next);
  return { body: { ok: true, result: { message_id: old } } };
}

async function mocked(): Promise<Mock> {
  const shown: Mock['shown'] = new Map();
  const asked: Asked[] = [];
  const next: Told[] = [];
  const { url } = await host(async (call) => {
    asked.push(call);
    const told = next.shift();
    if (told) {
      return told;
    }
    if (call.path === '/file/bot900:test/photos/a%20b.jpg') {
      return { body: 'data' };
    }
    const name = /^\/bot900:test\/(?<name>\w+)$/u.exec(call.path)?.groups?.name;
    if (name === undefined) {
      return { status: 401, body: { ok: false, error_code: 401, description: 'Unauthorized' } };
    }
    return name === 'getFile'
      ? { body: { ok: true, result: { file_path: 'photos/a b.jpg' } } }
      : act(shown, name, body.parse(JSON.parse(call.body)));
  });
  return { shown, asked, next, platform: telegram({ ...own, url, pace: 50 }) };
}

function update(data: unknown, secret: string = own.secret): Request {
  const headers = { 'x-telegram-bot-api-secret-token': secret };
  const init = { method: 'POST', headers, body: JSON.stringify(data) };
  return new Request('https://app.test/telegram', init);
}

function said(data: Readonly<Record<string, unknown>>): Request {
  const from = { id: 1, first_name: 'Ada', is_bot: false };
  const message = { message_id: 11, from, chat: { id: 1, type: 'private' }, text: 'Hi', ...data };
  return update({ update_id: 1, message });
}

function allow({ author }: Asking): boolean {
  return author.id === '1';
}

const group = { chat: { id: -100, type: 'supergroup' } };

describe('the Telegram platform', () => {
  test('answers a message, and a click on a question', async () => {
    const { platform, shown } = await mocked();
    const model = mockModel([[{ name: 'refund', input: { amount: 1 } }], 'Paid']);
    const { chat, work } = boot({ platform, model, chat: { allow } });
    work();
    await chat.respond(said({}));
    const data = await vi.waitFor(() => {
      const value = shown.get(1)?.values[0];

      expect(value).toMatch(/:0$/u);

      return value;
    }, wait);
    const query = { id: '77', from: { id: 1, first_name: 'Ada' }, data };
    const res = await chat.respond(update({ update_id: 2, callback_query: query }));

    await expect(res.json()).resolves.toStrictEqual({
      method: 'answerCallbackQuery',
      callback_query_id: '77',
    });

    await vi.waitFor(() => {
      expect(shown.get(2)?.text).toBe('Paid');
    }, wait);
  });

  test('accepts only requests with the secret', async () => {
    const { platform } = await mocked();

    await expect(platform.receive(update({}, 'other'))).rejects.toMatchObject({ status: 401 });
    await expect(platform.receive(update({}, ''))).rejects.toMatchObject({ status: 401 });
    expect(() => telegram({ ...own, secret: '' })).toThrow('Telegram needs a secret');
  });

  test('knows whether it is named', async () => {
    const { platform } = await mocked();
    const receive = async (data: Readonly<Record<string, unknown>>): Promise<unknown> => {
      const { list } = await platform.receive(said({ ...group, ...data }));
      return list;
    };
    const text = 'Hey @helper_bot';
    const entities = [{ type: 'mention', offset: 4, length: 11 }];

    await expect(receive({})).resolves.toMatchObject([{ mentioned: false, direct: false }]);
    await expect(receive({ text, entities })).resolves.toMatchObject([{ mentioned: true }]);
    await expect(receive({ text })).resolves.toMatchObject([{ mentioned: false }]);

    const replied = { reply_to_message: { from: { id: 900 } } };

    await expect(receive(replied)).resolves.toMatchObject([{ mentioned: true }]);
    await expect(receive({ from: { id: 900 } })).resolves.toStrictEqual([]);
    await expect(receive({ text: undefined })).resolves.toStrictEqual([]);
  });

  test('writes into a topic, changes and removes', async () => {
    const { platform, shown } = await mocked();
    const place = { channel: '-100', thread: '5' };
    const id = await platform.send(place, { text: '![x](https://a.test)' }, { key: 'k', signal });

    expect(shown.get(1)).toMatchObject({ text: '!\u200B[x](https://a.test)', thread: 5 });

    await platform.edit?.({ channel: '-100' }, id, { text: 'Two' }, { signal });
    // It says so if nothing is new, which is fine.
    await platform.edit?.({ channel: '-100' }, id, { text: 'Two' }, { signal });

    expect(shown.get(1)?.text).toBe('Two');

    await platform.remove?.(place, id, { signal });

    expect(shown.size).toBe(0);
  });

  test('says why something did not work, without the token', async () => {
    const { platform, next } = await mocked();
    const send = async (): Promise<string> =>
      platform.send({ channel: '1' }, { text: 'Hi' }, { key: 'k', signal });
    const parameters = { retry_after: 3 };
    next.push({ status: 429, body: { ok: false, description: 'Too Many Requests', parameters } });

    await expect(send()).rejects.toMatchObject({ reason: 'limited', after: 3000 });

    next.push({ status: 403, body: { ok: false, description: 'Forbidden: bot was blocked' } });

    await expect(send()).rejects.toMatchObject({ reason: 'refused' });

    // The address has the token, so the error must not have the address.
    const lost = telegram({ ...own, url: 'http://127.0.0.1:1' });
    const sent = lost.send({ channel: '1' }, { text: 'Hi' }, { key: 'k', signal });

    await expect(sent).rejects.toStrictEqual(new PlatformError('offline', 'unreachable'));
  });

  test('loads a picture', async () => {
    const { platform } = await mocked();
    const photo = [
      { file_id: 'small', file_size: 1 },
      { file_id: 'large', file_size: 4 },
    ];
    const { list } = await platform.receive(said({ text: undefined, caption: 'Look', photo }));
    const file = { id: 'large', name: 'photo.jpg', media: 'image/jpeg', size: 4 };

    expect(list).toMatchObject([{ text: 'Look', files: [file] }]);
    await expect(platform.load?.(file, { max: 9, signal })).resolves.toStrictEqual(
      Buffer.from('data'),
    );
  });
});
