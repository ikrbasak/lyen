import { isdata, part, text } from '#src/data';
import type { Data } from '#src/data';
import { FaultError, invalid } from '#src/serve/fault';
import { contents, saidof, stateof } from '#src/wire';
import type { Said, State } from '#src/wire';

const cfg = { id: 256, url: 2048, secret: 4096, page: { usual: 50, max: 100 } } as const;

// Reads an id, which becomes part of a key of the store.
export function idof(value: unknown, key: string): string {
  const id = text(value, key);
  if (id === undefined || id.length > cfg.id) {
    throw invalid(key, `This must be a text of 1 to ${cfg.id} characters`);
  }
  return id;
}

function limited(value: unknown, key: string, max: number): string | undefined {
  const words = text(value, key);
  if (words !== undefined && words.length > max) {
    throw invalid(key, `This can have at most ${max} characters`);
  }
  return words;
}

function count(value: Data, key: string, least = 0): number | undefined {
  const number = value[key];
  if (number === undefined || number === null) {
    return undefined;
  }
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < least) {
    throw invalid(key, `This must be a whole number from ${least}`);
  }
  return number;
}

export function historyof(value: Data): number | undefined {
  return count(value, 'historyLength');
}

/** Where to tell a caller about a task. */
export type Config = {
  readonly id: string;
  readonly url: string;
  readonly token?: string;
  readonly auth?: { readonly scheme: string; readonly credentials?: string };
};

const token = /^[\w!#$%&'*+.^`|~-]+$/u;
const plain = /^[\u0020-\u007E]*$/u;

// Both become part of a header, so nothing in them may begin another one.
function authof(value: unknown): Config['auth'] {
  const auth = part(value, 'authentication');
  if (!auth) {
    return undefined;
  }
  const scheme = limited(auth, 'scheme', cfg.id) ?? '';
  const credentials = limited(auth, 'credentials', cfg.secret);
  if (!token.test(scheme) || !plain.test(credentials ?? '')) {
    throw invalid('authentication', 'This cannot be sent in a header');
  }
  return { scheme, ...(credentials !== undefined && { credentials }) };
}

// Reads where a caller wants to be told.
export function configof(value: unknown, id: string): Config {
  const url = limited(value, 'url', cfg.url);
  const secret = limited(value, 'token', cfg.secret);
  if (url === undefined || !URL.canParse(url)) {
    throw invalid('url', 'This must be an address');
  }
  if (!plain.test(secret ?? '')) {
    throw invalid('token', 'This cannot be sent in a header');
  }
  const auth = authof(value);
  return {
    id: limited(value, 'id', cfg.id) ?? id,
    url,
    ...(secret !== undefined && { token: secret }),
    ...(auth && { auth }),
  };
}

/** What a caller sends. */
export type Sending = {
  readonly message: Said;
  readonly history: number | undefined;
  /** Whether not to wait for the end. */
  readonly now: boolean;
  /** A `TaskPushNotificationConfig`, not read yet. */
  readonly push: Data | undefined;
};

// Reads the parameters of `SendMessage`.
export function sendingof(value: Data): Sending {
  const raw = part(value, 'message');
  if (!raw) {
    throw invalid('message', 'A message is required');
  }
  idof(raw, 'messageId');
  limited(raw, 'taskId', cfg.id);
  limited(raw, 'contextId', cfg.id);
  if (!contents(raw)) {
    throw invalid('message.parts', 'There must be at least one part, each with one content');
  }
  const message = saidof(raw);
  if (message?.role !== 'user') {
    throw invalid('message.role', 'This must be ROLE_USER');
  }
  const opts = part(value, 'configuration') ?? {};
  return {
    message,
    history: historyof(opts),
    now: opts.returnImmediately === true,
    push: part(opts, 'taskPushNotificationConfig'),
  };
}

/** Which tasks a caller wants to see. */
export type Listing = {
  readonly context: string | undefined;
  readonly state: State | undefined;
  readonly after: number;
  readonly size: number;
  readonly token: { readonly time: number; readonly id: string } | undefined;
  readonly history: number | undefined;
  readonly artifacts: boolean;
};

export function tokenof(time: number, id: string): string {
  return Buffer.from(JSON.stringify([time, id])).toString('base64url');
}

function cursor(value: Data): Listing['token'] {
  const words = limited(value, 'pageToken', cfg.url);
  if (words === undefined) {
    return undefined;
  }
  const [time, id = ''] = /^\[(?<time>\d{1,16}),"(?<id>[\w-]+)"\]$/u
    .exec(Buffer.from(words, 'base64url').toString('utf8'))
    ?.slice(1) ?? [''];
  if (id === '') {
    throw invalid('pageToken', 'This is not a token of an earlier answer');
  }
  return { time: Number(time), id };
}

function moment(value: Data, key: string): number {
  const words = text(value, key);
  const time = words === undefined ? 0 : Date.parse(words);
  if (Number.isNaN(time)) {
    throw invalid(key, 'This must be a time such as 2026-01-31T10:00:00.000Z');
  }
  return time;
}

// Reads the parameters of `ListTasks`.
export function listingof(value: Data): Listing {
  const { page } = cfg;
  const size = count(value, 'pageSize', 1) ?? page.usual;
  if (size > page.max) {
    throw invalid('pageSize', `This can be at most ${page.max}`);
  }
  const wanted = text(value, 'status');
  const state = stateof(wanted);
  if (wanted !== undefined && wanted !== 'TASK_STATE_UNSPECIFIED' && !state) {
    throw invalid('status', 'There is no such state');
  }
  return {
    context: limited(value, 'contextId', cfg.id),
    state,
    after: moment(value, 'statusTimestampAfter'),
    size,
    token: cursor(value),
    history: historyof(value),
    artifacts: value.includeArtifacts === true,
  };
}

/** A request, before its parameters are read. */
export type Asked = {
  readonly id: string | number;
  readonly method: string;
  readonly params: Data;
};

export function askedof(value: unknown): Asked {
  const { jsonrpc, id, method, params = {} } = isdata(value) ? value : {};
  const named = typeof id === 'string' || typeof id === 'number';
  if (jsonrpc !== '2.0' || !named || typeof method !== 'string') {
    throw new FaultError('request', 'This is not a JSON-RPC 2.0 request');
  }
  if (!isdata(params)) {
    throw invalid('params', 'The parameters must be an object');
  }
  return { id, method, params };
}
