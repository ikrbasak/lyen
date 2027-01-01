import { createPublicKey, verify } from 'node:crypto';
import { isdata, parse, size, text } from '#src/data';
import type { Data } from '#src/data';
import { clicks, isthread, message } from '#src/discord/read';
import { checked, connectall } from '#src/discord/shards';
import type { Shards } from '#src/discord/shards';
import { PlatformError } from '#src/error';
import type { Reason } from '#src/error';
import { ask, download, given, on, pause, raw, recent, unreadable, unsigned } from '#src/http';
import type { Fetch } from '#src/http';
import type { Place, Platform, Post, Received } from '#src/platform';

const cfg = {
  url: 'https://discord.com/api/v10',
  files: ['https://cdn.discordapp.com', 'https://media.discordapp.net'],
  agent: 'DiscordBot (https://www.npmjs.com/package/@lyen/chat, 0)',
  // https://docs.discord.com/developers/resources/message#create-message
  limit: 2000,
  pace: 1500,
  title: 'Conversation',
  // The bytes before a raw Ed25519 key, so that Node can read it.
  key: '302a300506032b6570032100',
  many: 429,
  denied: 401,
  // `SUPPRESS_EMBEDS`: no preview of a link that a model wrote.
  flags: 4,
  row: { type: 1, most: 5 },
  button: { type: 2, plain: 2, good: 3, bad: 4 },
  ping: 1,
  reply: { pong: 1, message: 4, later: 6, hidden: 64 },
  // https://docs.discord.com/developers/topics/opcodes-and-status-codes#json
  codes: { channel: 10_003, message: 10_008, thread: 160_004 },
  // https://docs.discord.com/developers/events/gateway#list-of-intents
  intents: { servers: 512, direct: 4096, content: 32_768 },
} as const;

/** How to reach Discord, and how to know that a request is from it. */
export type DiscordOptions = {
  /** The token of the bot, without `Bot `. */
  readonly token: string;
  /** The application id, which is also the user id of the bot. */
  readonly bot: string;
  /**
   * The public key of the application. Needed only if you set an "Interactions Endpoint URL", which
   * points to where you call `chat.respond`. Without one, clicks come over the connection.
   */
  readonly key?: string;
  /**
   * Whether to get the text of all messages, not only of direct ones and those that name the bot.
   * Turn on the "Message Content Intent" of the application first, or Discord refuses to connect.
   */
  readonly all?: boolean;
  /**
   * Spreads the servers of a large bot over connections, and the connections over processes. By
   * default Discord says how many there must be, and each process with `chat.work` holds them all.
   */
  readonly shards?: Shards;
  /** The name of a thread that an answer opens. "Conversation" by default. */
  readonly title?: string;
  /** Where the API is. `https://discord.com/api/v10` by default. */
  readonly url?: string;
  /** The origins that files may be downloaded from. Those of Discord by default. */
  readonly files?: readonly string[];
  /** Milliseconds between two updates of an answer. 1500 by default. */
  readonly pace?: number;
  readonly fetch?: Fetch;
};

type Rest = (method: string, path: string, body: unknown, signal: AbortSignal) => Promise<unknown>;

function reasonof(status: number, code: string): Reason {
  if (status === cfg.many) {
    return 'limited';
  }
  if (status === cfg.denied) {
    return 'unauthorized';
  }
  const lost: readonly string[] = [String(cfg.codes.channel), String(cfg.codes.message)];
  return lost.includes(code) ? 'gone' : 'refused';
}

function rest({ token, url = cfg.url, fetch = globalThis.fetch }: DiscordOptions): Rest {
  return async (method, path, body, signal) => {
    const headers = {
      authorization: `Bot ${token}`,
      'user-agent': cfg.agent,
      'content-type': 'application/json',
    };
    const init = { method, headers, ...(body !== undefined && { body: JSON.stringify(body) }) };
    const res = await ask({ fetch, url: url + path, init, signal });
    const { status, data } = res;
    const bad = 300;
    if (status < bad) {
      return data;
    }
    const code = text(data, 'code') || `status ${status}`;
    // https://docs.discord.com/developers/topics/rate-limits#exceeding-a-rate-limit
    const after = text(data, 'retry_after') || res.headers.get('retry-after');
    const reason = reasonof(status, code);
    throw new PlatformError(reason, code, { ...(reason === 'limited' && { after: pause(after) }) });
  };
}

// https://docs.discord.com/developers/components/reference#button
function bodyof({ text: content, buttons = [] }: Post): Data {
  const { type, plain, good, bad } = cfg.button;
  const all = buttons.map(({ label, value, style }) => {
    const color = style === 'good' ? good : bad;
    return { type, label, custom_id: value, style: style ? color : plain };
  });
  const rows = Array.from({ length: Math.ceil(all.length / cfg.row.most) }, (_row, row) => ({
    type: cfg.row.type,
    components: all.slice(row * cfg.row.most, (row + 1) * cfg.row.most),
  }));
  return {
    content,
    components: rows,
    flags: cfg.flags,
    // Nobody can make the bot call everyone or a role. People can be named.
    allowed_mentions: { parse: ['users'] },
  };
}

function read(source: string): Received {
  const data = parse(source);
  if (!isdata(data)) {
    throw unreadable();
  }
  const { pong, later, message: say, hidden } = cfg.reply;
  if (data.type === cfg.ping) {
    return { list: [], reply: { type: pong } };
  }
  const list = clicks(data);
  const none = { type: say, data: { content: 'This does nothing here.', flags: hidden } };
  return { list, reply: list.length > 0 ? { type: later } : none };
}

function at({ channel, thread }: Place): string {
  return `/channels/${encodeURIComponent(thread ?? channel)}/messages`;
}

function iscode(error: unknown, code: number): boolean {
  return error instanceof PlatformError && error.code === String(code);
}

type Wire = Parameters<NonNullable<Platform['connect']>>[0];

async function connect(
  opts: DiscordOptions,
  call: Rest,
  { push, signal, log }: Wire,
): Promise<void> {
  const { servers, direct, content } = cfg.intents;
  await connectall({
    token: opts.token,
    intents: servers + direct + (opts.all === true ? content : 0),
    signal,
    log,
    shards: opts.shards,
    ask: async () => call('GET', '/gateway/bot', undefined, signal),
    hear: async (name, data) => {
      if (name === 'MESSAGE_CREATE') {
        const found = message(data, opts.bot, isthread(size(data, 'channel_type')));
        await push(found ? [found] : []);
      }
      if (name === 'INTERACTION_CREATE') {
        await push(clicks(data));
        const path = `/interactions/${text(data, 'id')}/${text(data, 'token')}/callback`;
        // Another process may have answered, and a late answer only shows an error to the person.
        await Promise.allSettled([call('POST', path, { type: cfg.reply.later }, signal)]);
      }
    },
  });
}

/**
 * Connects to Discord. Messages come only over a connection that `chat.work` holds open, and clicks
 * on it too, or to `chat.respond` if the application has an "Interactions Endpoint URL".
 *
 * @param opts - The token and the application id.
 * @returns The platform for `createChat`.
 *
 * @example
 * ```ts
 * const platform = discord({ token: env.token, bot: '1187654321098765432' });
 * ```
 */
export function discord(opts: DiscordOptions): Platform {
  const { token, bot, key, files = cfg.files, fetch = globalThis.fetch } = opts;
  given('Discord', { token, bot, ...(key !== undefined && { key }) });
  if (opts.shards) {
    checked(opts.shards);
  }
  const call = rest(opts);
  const secret =
    key === undefined
      ? undefined
      : createPublicKey({ key: Buffer.from(cfg.key + key, 'hex'), format: 'der', type: 'spki' });

  // Starts the thread that an answer goes to. It gets the id of the message.
  async function open({ channel, thread = '' }: Place, signal: AbortSignal): Promise<void> {
    const path = `${at({ channel })}/${encodeURIComponent(thread)}/threads`;
    try {
      await call('POST', path, { name: opts.title ?? cfg.title }, signal);
    } catch (error) {
      if (!iscode(error, cfg.codes.thread)) {
        throw error;
      }
    }
  }
  const res: Platform = {
    limit: cfg.limit,
    pace: opts.pace ?? cfg.pace,
    // https://docs.discord.com/developers/interactions/overview#setting-up-an-endpoint
    receive: async (request) => {
      const source = await raw(request);
      const time = request.headers.get('x-signature-timestamp') ?? '';
      const sign = Buffer.from(request.headers.get('x-signature-ed25519') ?? '', 'hex');
      if (
        !secret ||
        !verify(undefined, Buffer.from(time + source), secret, sign) ||
        !recent(time)
      ) {
        throw unsigned();
      }
      return read(source);
    },
    connect: async (line) => connect(opts, call, line),
    send: async (place, post, { key: nonce, signal }) => {
      // Within a few minutes, Discord returns the first message instead of writing a second one.
      const data = { ...bodyof(post), nonce, enforce_nonce: true };
      try {
        return text(await call('POST', at(place), data, signal), 'id');
      } catch (error) {
        if (place.thread === undefined || !iscode(error, cfg.codes.channel)) {
          throw error;
        }
        await open(place, signal);
        return text(await call('POST', at(place), data, signal), 'id');
      }
    },
    edit: async (place, id, post, { signal }) => {
      await call('PATCH', `${at(place)}/${id}`, bodyof(post), signal);
    },
    remove: async (place, id, { signal }) => {
      await call('DELETE', `${at(place)}/${id}`, undefined, signal);
    },
    load: async ({ url }, { max, signal }) => {
      if (url === undefined || !on(url, files)) {
        throw new PlatformError('refused', 'not a file of Discord');
      }
      return download({ fetch, url, init: {}, signal }, max);
    },
  };
  return res;
}
