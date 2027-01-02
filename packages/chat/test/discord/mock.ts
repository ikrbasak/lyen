import { createPrivateKey, sign } from 'node:crypto';
import { onTestFinished } from 'vitest';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { z } from 'zod';
import { host } from '#test/host';
import type { Asked, Told } from '#test/host';

// Speaks the parts of the API and of the Gateway that the adapter uses, as the official pages
// describe them:
// https://docs.discord.com/developers/resources/message#create-message
// https://docs.discord.com/developers/resources/channel#start-thread-from-message
// https://docs.discord.com/developers/topics/rate-limits
// https://docs.discord.com/developers/events/gateway

export const bot = { token: 'dc-test', bot: '900' } as const;

// The first test key of https://www.rfc-editor.org/rfc/rfc8032#section-7.1
export const key = 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
const seed = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
const privateKey = createPrivateKey({
  key: Buffer.from(`302e020100300506032b657004220420${seed}`, 'hex'),
  format: 'der',
  type: 'pkcs8',
});

const row = z.object({
  type: z.literal(1),
  components: z.array(z.object({ label: z.string(), custom_id: z.string().max(100) })).max(5),
});
const post = z.object({
  content: z.string().max(2000),
  nonce: z.string().max(25).optional(),
  enforce_nonce: z.boolean().optional(),
  components: z.array(row),
});

type Frame = { readonly op: number; readonly data: unknown };

// A frame has names of one letter.
function parsed(raw: string): Frame {
  const all = z.record(z.string(), z.unknown()).parse(JSON.parse(raw));
  return { op: Number(all.op), data: all.d };
}

function framed(op: number, data: unknown, event?: { name: string; seq: number }): string {
  const more: [string, unknown][] = event
    ? [
        ['t', event.name],
        ['s', event.seq],
      ]
    : [];
  return JSON.stringify(Object.fromEntries([['op', op], ['d', data], ...more]));
}

export type Shown = {
  readonly id: string;
  readonly channel: string;
  text: string;
  buttons: readonly string[];
  readonly nonce: string | undefined;
};

export type DiscordMock = {
  readonly url: string;
  readonly shown: Shown[];
  readonly calls: { readonly name: string; readonly asked: Asked }[];
  readonly next: (() => Told)[];
  /** The channels and threads that are there. */
  readonly channels: Set<string>;
  /** What clients sent over the Gateway. */
  readonly frames: Frame[];
  readonly lines: Set<WebSocket>;
  readonly texts: () => readonly string[];
  /** Sends an event to all that are connected, and keeps it for those that come back. */
  readonly tell: (name: string, data: unknown) => void;
  /** How many milliseconds between heartbeats, and whether to answer them. */
  readonly pulse: { every: number; answers: boolean };
  /** What Discord says about connections, and how many the bot needs at least. */
  readonly size: {
    shards: number;
    least: number;
    width: number;
    remaining: number;
    reset: number;
    /** What it says after it refused a connection. */
    grown: number;
  };
};

const route = /^\/channels\/(?<channel>\d+)\/messages(?:\/(?<id>\d+))?(?:\/(?<more>\w+))?$/u;

type State = Omit<DiscordMock, 'url' | 'tell'> & { readonly sent: string[] };

function look(body: string): Pick<Shown, 'text' | 'buttons' | 'nonce'> {
  const { content, components, nonce } = post.parse(JSON.parse(body));
  const buttons = components.flatMap((line) => line.components.map((item) => item.custom_id));
  return { text: content, buttons, nonce };
}

function message({ shown, channels }: State, { method, body, path }: Asked): Told {
  const { channel = '', id = '', more } = route.exec(path)?.groups ?? {};
  if (more === 'threads') {
    channels.add(id);
    return { status: 201, body: { id } };
  }
  if (!channels.has(channel)) {
    return { status: 404, body: { code: 10_003, message: 'Unknown Channel' } };
  }
  const at = shown.findIndex((item) => item.id === id);
  if (method === 'POST') {
    const made = look(body);
    const old = shown.find((item) => item.nonce === made.nonce);
    const res = old ?? { id: String(5000 + shown.length), channel, ...made };
    shown.push(...(old ? [] : [res]));
    return { body: { id: res.id } };
  }
  if (at === -1) {
    return { status: 404, body: { code: 10_008, message: 'Unknown Message' } };
  }
  if (method === 'DELETE') {
    shown.splice(at, 1);
    return { status: 204, body: '' };
  }
  Object.assign(shown[at] ?? {}, { ...look(body), nonce: shown[at]?.nonce });
  return { body: { id } };
}

function reply(state: State, url: string, asked: Asked): Told {
  const { method, path, headers } = asked;
  state.calls.push({ name: `${method} ${path}`, asked });
  const told = state.next.shift()?.();
  if (told) {
    return told;
  }
  if (path.startsWith('/files/')) {
    return { body: 'data' };
  }
  if (headers.authorization !== `Bot ${bot.token}`) {
    return { status: 401, body: { code: 0, message: '401: Unauthorized' } };
  }
  if (path === '/gateway/bot') {
    const { shards, width, remaining, reset } = state.size;
    const limit = { total: 1000, remaining, reset_after: reset, max_concurrency: width };
    return { body: { url: url.replace('http', 'ws'), shards, session_start_limit: limit } };
  }
  return path.startsWith('/interactions/') ? { status: 204, body: '' } : message(state, asked);
}

function countof(data: unknown): number {
  return z.object({ shard: z.tuple([z.number(), z.number()]) }).parse(data).shard[1];
}

function hear(state: State, line: WebSocket, url: string, { op, data }: Frame): void {
  const { sent, pulse, frames, lines } = state;
  frames.push({ op, data });
  if (op === 1 && pulse.answers) {
    line.send(framed(11, {}));
  }
  if (op === 2 && countof(data) < state.size.least) {
    state.size.shards = state.size.grown;
    line.close(4011);
  } else if (op === 2) {
    const ready = { session_id: 's1', resume_gateway_url: url.replace('http', 'ws') };
    const hello = framed(0, ready, { name: 'READY', seq: sent.length + 1 });
    sent.push(hello);
    line.send(hello);
    lines.add(line);
  }
  if (op === 6) {
    const { seq } = z.object({ seq: z.number() }).parse(data);
    for (const old of sent.slice(seq)) {
      line.send(old);
    }
    lines.add(line);
  }
}

export async function discordmock(): Promise<DiscordMock> {
  const state: State = {
    shown: [],
    calls: [],
    next: [],
    channels: new Set(['100', '200']),
    frames: [],
    lines: new Set(),
    sent: [],
    pulse: { every: 60_000, answers: true },
    size: { shards: 1, least: 1, width: 1, remaining: 1000, reset: 1, grown: 1 },
    texts: () => state.shown.map(({ text }) => text),
  };
  const own = { url: '' };
  const { url, server } = await host(async (asked) => reply(state, own.url, asked));
  own.url = url;
  const gateway = new WebSocketServer({ server });
  gateway.on('connection', (line) => {
    line.on('message', (data) => {
      hear(state, line, url, parsed(z.instanceof(Buffer).parse(data).toString('utf8')));
    });
    line.on('close', () => {
      state.lines.delete(line);
    });
    line.send(framed(10, { heartbeat_interval: state.pulse.every }));
  });
  onTestFinished(() => {
    gateway.close();
  });
  return {
    ...state,
    url,
    tell: (name, data): void => {
      const event = framed(0, data, { name, seq: state.sent.length + 1 });
      state.sent.push(event);
      for (const line of state.lines) {
        line.send(event);
      }
    },
  };
}

// A message. https://docs.discord.com/developers/events/gateway-events#message-create
export function said(data: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return {
    id: '1001',
    type: 0,
    channel_id: '100',
    channel_type: 1,
    author: { id: 'U1', username: 'ada', global_name: 'Ada' },
    content: 'Hi',
    mentions: [],
    attachments: [],
    ...data,
  };
}

// A message in a channel of a server that names the bot.
export function named(data: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const mentions = [{ id: bot.bot, username: 'helper', bot: true }];
  return said({ guild_id: '1', channel_id: '200', channel_type: 0, mentions, ...data });
}

// A click. https://docs.discord.com/developers/interactions/receiving-and-responding
export function pressed(
  value: string,
  user = 'U1',
  id = '7001',
): Readonly<Record<string, unknown>> {
  const who = { user: { id: user, username: 'ada' } };
  return { id, token: 'tok', type: 3, member: who, data: { component_type: 2, custom_id: value } };
}

// https://docs.discord.com/developers/interactions/overview#setting-up-an-endpoint-validating-security-request-headers
export function signed(data: unknown, time: number = Date.now()): Request {
  const body = JSON.stringify(data);
  const at = String(Math.floor(time / 1000));
  return new Request('https://app.test/discord', {
    method: 'POST',
    headers: {
      'x-signature-timestamp': at,
      'x-signature-ed25519': sign(undefined, Buffer.from(at + body), privateKey).toString('hex'),
    },
    body,
  });
}
