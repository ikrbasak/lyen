import { createHmac } from 'node:crypto';
import { isdata, list, parse, part, text } from '#src/data';
import type { Data } from '#src/data';
import { PlatformError } from '#src/error';
import type { Reason } from '#src/error';
import {
  ask,
  download,
  given,
  on,
  pause,
  raw,
  recent,
  same,
  unreadable,
  unsigned,
} from '#src/http';
import type { Fetch } from '#src/http';
import type { Call, Place, Platform, Post, Received } from '#src/platform';
import { clicks, message } from '#src/slack/read';

const cfg = {
  url: 'https://slack.com/api',
  files: ['https://files.slack.com'],
  // For more, Slack may split a message by itself.
  limit: 4000,
  // `chat.update` may be called about 50 times a minute.
  pace: 1500,
  many: 429,
  // Clocks differ, so a message is looked for from a minute before it was sent.
  before: 60,
  second: 1000,
  look: 200,
  event: 'lyen_answer',
  names: 1000,
} as const;

/** How to reach Slack, and how to know that a request is from it. */
export type SlackOptions = {
  /** The token of the bot. It begins with `xoxb-`. */
  readonly token: string;
  /** The signing secret of the app, under "Basic Information". */
  readonly secret: string;
  /** The user id of the bot, such as `U0LAN0Z89`. `auth.test` returns it as `user_id`. */
  readonly bot: string;
  /** Where the Web API is. `https://slack.com/api` by default. */
  readonly url?: string;
  /** The origins that files may be downloaded from with the token. `https://files.slack.com` by default. */
  readonly files?: readonly string[];
  /** Milliseconds between two updates of an answer. 1500 by default. */
  readonly pace?: number;
  readonly fetch?: Fetch;
};

const reasons = new Map<string, Reason>([
  ...['ratelimited', 'rate_limited'].map((code) => [code, 'limited'] as const),
  ...[
    'internal_error',
    'fatal_error',
    'service_unavailable',
    'request_timeout',
    'team_added_to_org',
  ].map((code) => [code, 'offline'] as const),
  ...['invalid_auth', 'not_authed', 'token_revoked', 'token_expired', 'account_inactive'].map(
    (code) => [code, 'unauthorized'] as const,
  ),
  ...['message_not_found', 'channel_not_found', 'thread_not_found', 'is_archived'].map(
    (code) => [code, 'gone'] as const,
  ),
]);

type Web = (method: string, body: Data, signal: AbortSignal) => Promise<unknown>;

// Calls a method of the Web API, which says in the body whether it worked.
// https://docs.slack.dev/apis/web-api#responses
function web({ token, url = cfg.url, fetch = globalThis.fetch }: SlackOptions): Web {
  return async (method, body, signal) => {
    // Methods that only read take no JSON.
    const form = method.endsWith('.info') || method.startsWith('conversations.');
    const type = form ? 'application/x-www-form-urlencoded' : 'application/json; charset=utf-8';
    const pairs = Object.entries(body).map(([key, value]) => [key, String(value)]);
    const init = {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': type },
      body: form ? new URLSearchParams(pairs).toString() : JSON.stringify(body),
    };
    const { status, headers, data } = await ask({ fetch, url: `${url}/${method}`, init, signal });
    if (isdata(data) && data.ok === true) {
      return data;
    }
    const code = status === cfg.many ? 'ratelimited' : text(data, 'error') || `status ${status}`;
    const reason = reasons.get(code) ?? 'refused';
    throw new PlatformError(reason, code, {
      ...(reason === 'limited' && { after: pause(headers.get('retry-after')) }),
    });
  };
}

// Text that Slack does not read as a call to everyone in a channel. People can still be named.
// https://docs.slack.dev/messaging/formatting-message-text#special-mentions
function calm(source: string): string {
  return source.replaceAll(/<!(?=(?:channel|here|everyone|group|subteam)\b)/gu, '<\u200B!');
}

function escaped(source: string): string {
  return source.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// https://docs.slack.dev/reference/block-kit/blocks/markdown-block
function bodyof({ text: source, buttons = [] }: Post): Data {
  const elements = buttons.map(({ label, value, style }, at) => ({
    type: 'button',
    action_id: `answer-${at}`,
    text: { type: 'plain_text', text: label },
    value,
    ...(style && { style: style === 'good' ? 'primary' : 'danger' }),
  }));
  return {
    // For notifications and screen readers.
    text: escaped(source),
    blocks: [
      { type: 'markdown', text: calm(source) },
      ...(elements.length > 0 ? [{ type: 'actions', elements }] : []),
    ],
    // Slack would open the links, and so tell the servers behind them what a model wrote into them.
    unfurl_links: false,
    unfurl_media: false,
  };
}

function spot({ channel, thread }: Place): Data {
  return { channel, ...(thread !== undefined && { thread_ts: thread }) };
}

function read(source: string, bot: string): Received {
  const form = source.startsWith('payload=');
  const data = parse(form ? (new URLSearchParams(source).get('payload') ?? '') : source);
  if (!isdata(data)) {
    throw unreadable();
  }
  if (form) {
    return { list: clicks(data) };
  }
  if (data.type === 'url_verification') {
    return { list: [], reply: { challenge: text(data, 'challenge') } };
  }
  const found = data.type === 'event_callback' ? message(part(data, 'event'), bot) : undefined;
  return { list: found ? [found] : [] };
}

/**
 * Connects to Slack, over the Events API and the Web API. Point both the "Request URL" of the
 * events and the one of "Interactivity" to where you call `chat.respond`.
 *
 * @param opts - The token, the signing secret and the user id of the bot.
 * @returns The platform for `createChat`.
 *
 * @example
 * ```ts
 * const platform = slack({ token: env.token, secret: env.secret, bot: 'U0LAN0Z89' });
 * ```
 */
export function slack(opts: SlackOptions): Platform {
  const { token, secret, bot, files = cfg.files, fetch = globalThis.fetch } = opts;
  given('Slack', { token, secret, bot });
  const call = web(opts);
  const names = new Map<string, string>();
  const res: Platform = {
    limit: cfg.limit,
    pace: opts.pace ?? cfg.pace,
    // https://docs.slack.dev/authentication/verifying-requests-from-slack
    receive: async (request) => {
      const source = await raw(request);
      const time = request.headers.get('x-slack-request-timestamp') ?? '';
      const own = createHmac('sha256', secret).update(`v0:${time}:${source}`).digest('hex');
      const signed = same(`v0=${own}`, request.headers.get('x-slack-signature') ?? '');
      if (!signed || !recent(time)) {
        throw unsigned();
      }
      return read(source, bot);
    },
    send: async (place, post, { key, signal }) => {
      const metadata = { event_type: cfg.event, event_payload: { key } };
      const data = await call(
        'chat.postMessage',
        { ...spot(place), ...bodyof(post), metadata },
        signal,
      );
      return text(data, 'ts');
    },
    edit: async ({ channel }, ts, post, { signal }) => {
      await call('chat.update', { channel, ts, ...bodyof(post) }, signal);
    },
    remove: async ({ channel }, ts, { signal }) => {
      await call('chat.delete', { channel, ts }, signal);
    },
    find: async (place, { key, since }, { signal }: Call) => {
      const { channel, thread } = place;
      const method = thread === undefined ? 'conversations.history' : 'conversations.replies';
      const oldest = Math.floor(since / cfg.second) - cfg.before;
      const which = { channel, ...(thread !== undefined && { ts: thread }) };
      const more = { oldest, limit: cfg.look, include_all_metadata: true };
      const data = await call(method, { ...which, ...more }, signal);
      const mine = list(data, 'messages').find(
        (item) => text(part(part(item, 'metadata'), 'event_payload'), 'key') === key,
      );
      return mine && text(mine, 'ts');
    },
    load: async ({ url }, { max, signal }) => {
      if (url === undefined || !on(url, files)) {
        throw new PlatformError('refused', 'not a file of Slack');
      }
      const init = { headers: { authorization: `Bearer ${token}` } };
      return download({ fetch, url, init, signal }, max);
    },
    // https://docs.slack.dev/reference/methods/users.info
    name: async (id, { signal }) => {
      const known = names.get(id);
      if (known !== undefined) {
        return known;
      }
      const user = part(await call('users.info', { user: id }, signal), 'user');
      const shown = text(part(user, 'profile'), 'display_name');
      const name = shown === '' ? text(user, 'real_name') || text(user, 'name') : shown;
      if (names.size >= cfg.names) {
        names.clear();
      }
      names.set(id, name);
      return name;
    },
  };
  return res;
}
