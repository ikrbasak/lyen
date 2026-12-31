import { isdata, parse, part, text } from '#src/data';
import type { Data } from '#src/data';
import { PlatformError } from '#src/error';
import type { Reason } from '#src/error';
import { ask, download, given, pause, raw, same, unreadable, unsigned } from '#src/http';
import type { Fetch } from '#src/http';
import type { Place, Platform, Post, Received } from '#src/platform';
import { clicks, message } from '#src/telegram/read';
import type { Bot } from '#src/telegram/read';

const cfg = {
  url: 'https://api.telegram.org',
  // Rich messages may have 32,768, but nobody reads one of that size.
  limit: 8000,
  // About 20 messages a minute are allowed in a group.
  pace: 3000,
  row: 3,
  status: { many: 429, token: 401, wrong: 404 },
} as const;

/** How to reach Telegram, and how to know that a request is from it. */
export type TelegramOptions = {
  /** The token of the bot, from `@BotFather`. */
  readonly token: string;
  /** The `secret_token` that you gave to `setWebhook`. */
  readonly secret: string;
  /** The username of the bot, such as `my_bot`. */
  readonly bot: string;
  /** Where the Bot API is. `https://api.telegram.org` by default. Files are only loaded from there. */
  readonly url?: string;
  /** Milliseconds between two updates of an answer. 3000 by default. */
  readonly pace?: number;
  readonly fetch?: Fetch;
};

type Method = (name: string, body: Data, signal: AbortSignal) => Promise<Data>;

function reasonof(code: number, about: string): Reason {
  const { many, token, wrong } = cfg.status;
  if (code === many) {
    return 'limited';
  }
  if (code === token || code === wrong) {
    return 'unauthorized';
  }
  return /not found|can't be edited/iu.test(about) ? 'gone' : 'refused';
}

// https://core.telegram.org/bots/api#making-requests
function method({ token, url = cfg.url, fetch = globalThis.fetch }: TelegramOptions): Method {
  return async (name, body, signal) => {
    const headers = { 'content-type': 'application/json' };
    const init = { method: 'POST', headers, body: JSON.stringify(body) };
    const { status, data } = await ask({ fetch, url: `${url}/bot${token}/${name}`, init, signal });
    const about = text(data, 'description');
    if (isdata(data) && data.ok === true) {
      return part(data, 'result');
    }
    if (about.includes('message is not modified')) {
      return part(data, 'result');
    }
    const after = text(part(data, 'parameters'), 'retry_after');
    const reason = reasonof(status, about);
    throw new PlatformError(reason, about === '' ? `status ${status}` : about, {
      ...(reason === 'limited' && { after: pause(after) }),
    });
  };
}

// Markdown without what would load an address or make a button, because a model wrote it.
// https://core.telegram.org/bots/api#rich-message-formatting-options
function calm(source: string): string {
  return source
    .replaceAll('![', '!\u200B[')
    .replaceAll(/<(?=(?:tg-|img|video|audio))/giu, '<\u200B');
}

function bodyof({ text: source, buttons = [] }: Post): Data {
  const all = buttons.map(({ label, value }) => ({ text: label, callback_data: value }));
  const rows = Array.from({ length: Math.ceil(all.length / cfg.row) }, (_row, at) =>
    all.slice(at * cfg.row, (at + 1) * cfg.row),
  );
  return {
    rich_message: { markdown: calm(source) },
    reply_markup: { inline_keyboard: rows },
  };
}

function spot({ channel, thread }: Place): Data {
  return { chat_id: channel, ...(thread !== undefined && { message_thread_id: Number(thread) }) };
}

function read(source: string, bot: Bot): Received {
  const data = parse(source);
  if (!isdata(data)) {
    throw unreadable();
  }
  const query = part(data, 'callback_query');
  if (text(query, 'id') !== '') {
    // Ends the waiting sign on the button.
    const reply = { method: 'answerCallbackQuery', callback_query_id: text(query, 'id') };
    return { list: clicks(query), reply };
  }
  const found = message(part(data, 'message'), bot);
  return { list: found ? [found] : [] };
}

/**
 * Connects to Telegram, over a webhook. Call `setWebhook` once, with the address where you call
 * `chat.respond`, your `secret_token`, and `message` and `callback_query` as `allowed_updates`.
 *
 * @param opts - The token, the secret of the webhook and the username of the bot.
 * @returns The platform for `createChat`.
 *
 * @example
 * ```ts
 * const platform = telegram({ token: env.token, secret: env.secret, bot: 'my_bot' });
 * ```
 */
export function telegram(opts: TelegramOptions): Platform {
  const { token, secret, url = cfg.url, fetch = globalThis.fetch } = opts;
  given('Telegram', { token, secret, bot: opts.bot });
  const call = method(opts);
  // A token is the id of the bot, a colon and a secret.
  const bot = { id: token.split(':')[0] ?? '', name: opts.bot.replace(/^@/u, '').toLowerCase() };
  const res: Platform = {
    limit: cfg.limit,
    pace: opts.pace ?? cfg.pace,
    // https://core.telegram.org/bots/api#setwebhook
    receive: async (request) => {
      const source = await raw(request);
      if (!same(secret, request.headers.get('x-telegram-bot-api-secret-token') ?? '')) {
        throw unsigned();
      }
      return read(source, bot);
    },
    send: async (place, post, { signal }) =>
      text(
        await call('sendRichMessage', { ...spot(place), ...bodyof(post) }, signal),
        'message_id',
      ),
    edit: async ({ channel }, id, post, { signal }) => {
      const which = { chat_id: channel, message_id: Number(id) };
      await call('editMessageText', { ...which, ...bodyof(post) }, signal);
    },
    remove: async ({ channel }, id, { signal }) => {
      await call('deleteMessage', { chat_id: channel, message_id: Number(id) }, signal);
    },
    // https://core.telegram.org/bots/api#getfile
    load: async ({ id }, { max, signal }) => {
      const path = text(await call('getFile', { file_id: id }, signal), 'file_path');
      const names = path.split('/').map((name) => encodeURIComponent(name));
      const file = `${url}/file/bot${token}/${names.join('/')}`;
      return download({ fetch, url: file, init: {}, signal }, max);
    },
  };
  return res;
}
