import { isdata, parse, part, text } from '#src/data';
import type { Data } from '#src/data';
import { PlatformError } from '#src/error';
import type { Reason } from '#src/error';
import { ask, download, given, on, pause, raw, unreadable } from '#src/http';
import type { Answer, Fetch } from '#src/http';
import type { Place, Platform, Post, Received } from '#src/platform';
import { calm, card } from '#src/teams/card';
import { clicks, message, spotof } from '#src/teams/read';
import { createCheck } from '#src/teams/verify';

const cfg = {
  url: 'https://smba.trafficmanager.net/teams',
  login: 'https://login.microsoftonline.com',
  keys: 'https://login.botframework.com/v1/.well-known/openidconfiguration',
  files: ['https://smba.trafficmanager.net'],
  scope: 'https://api.botframework.com/.default',
  // Bots that belong to no tenant. New ones cannot be made any more.
  shared: 'botframework.com',
  tenant: /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu,
  // A message may have 80 KB, but nobody reads one of that size.
  limit: 8000,
  // 60 messages and changes are allowed in 30 seconds, and 1800 in an hour.
  pace: 2000,
  second: 1000,
  early: 300,
  status: { ok: 200, more: 300, token: 401, gone: 404, changed: 412, many: 429 },
} as const;

/** How to reach Teams, and which requests are for this bot. */
export type TeamsOptions = {
  /** The app id of the bot, also called client id. */
  readonly id: string;
  /** The client secret of the app. */
  readonly secret: string;
  /**
   * The id of the tenant that the bot belongs to, not its domain. Messages of other tenants are left out. An old
   * bot for several tenants has `botframework.com`, and then gets those of all.
   */
  readonly tenant: string;
  /** Where tokens come from. `https://login.microsoftonline.com` by default. */
  readonly login?: string;
  /** The OpenID metadata of those who sign requests. That of the public Bot Connector by default. */
  readonly keys?: string;
  /** The origins that pictures may be downloaded from with the token. `https://smba.trafficmanager.net` by default. */
  readonly files?: readonly string[];
  /** Milliseconds between two updates of an answer. 2000 by default. */
  readonly pace?: number;
  readonly fetch?: Fetch;
};

type Signal = { readonly signal: AbortSignal };
type Token = (signal: AbortSignal) => Promise<string>;
type Pass = { readonly token: Token; readonly forget: () => void };

// https://learn.microsoft.com/azure/bot-service/rest-api/bot-framework-rest-connector-authentication
function passof(opts: TeamsOptions): Pass {
  const { id, secret, tenant, login = cfg.login, fetch = globalThis.fetch } = opts;
  const now = { token: '', until: 0 };
  const form = {
    grant_type: 'client_credentials',
    client_id: id,
    client_secret: secret,
    scope: cfg.scope,
  };
  return {
    forget: (): void => {
      now.until = 0;
    },
    token: async (signal): Promise<string> => {
      if (now.until > Date.now()) {
        return now.token;
      }
      const url = `${login}/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;
      const init = {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(form).toString(),
      };
      const { status, headers, data } = await ask({ fetch, url, init, signal });
      const token = text(data, 'access_token');
      if (status === cfg.status.many) {
        throw new PlatformError('limited', 'too many tokens', {
          after: pause(headers.get('retry-after')),
        });
      }
      if (token === '') {
        throw new PlatformError('unauthorized', text(data, 'error') || `status ${status}`);
      }
      const left = Number(text(data, 'expires_in')) - cfg.early;
      Object.assign(now, { token, until: Date.now() + left * cfg.second });
      return token;
    },
  };
}

const reasons = new Map<number, Reason>([
  [cfg.status.token, 'unauthorized'],
  [cfg.status.gone, 'gone'],
  [cfg.status.many, 'limited'],
  // Someone else has changed the conversation at the same time.
  [cfg.status.changed, 'limited'],
]);

// https://learn.microsoft.com/microsoftteams/platform/bots/how-to/rate-limit
function check({ status, headers, data }: Answer): Data {
  if (status >= cfg.status.ok && status < cfg.status.more) {
    return isdata(data) ? data : {};
  }
  const reason = reasons.get(status) ?? 'refused';
  const code = text(part(data, 'error'), 'code');
  throw new PlatformError(reason, code === '' ? `status ${status}` : code, {
    ...(reason === 'limited' && { after: pause(headers.get('retry-after')) }),
  });
}

// A card and a text in one message would become two messages, of which only one id is known.
function bodyof(post: Post): Data {
  return {
    type: 'message',
    ...(post.buttons && post.buttons.length > 0
      ? { summary: post.buttons.map(({ label }) => label).join(' / '), attachments: [card(post)] }
      : { text: calm(post.text), textFormat: 'markdown' }),
  };
}

// What people see for a moment after a click.
const heard = { statusCode: 200, type: 'application/vnd.microsoft.activity.message', value: 'OK' };

function read(activity: Data, tenant: string): Received {
  const from =
    text(part(part(activity, 'channelData'), 'tenant'), 'id') ||
    text(part(activity, 'conversation'), 'tenantId');
  if (tenant !== cfg.shared && from.toLowerCase() !== tenant.toLowerCase()) {
    return { list: [] };
  }
  if (activity.type === 'invoke' && activity.name === 'adaptiveCard/action') {
    return { list: clicks(activity), reply: heard };
  }
  const found = activity.type === 'message' ? message(activity) : undefined;
  return { list: found ? [found] : [] };
}

/**
 * Connects to Microsoft Teams, over the Bot Connector. Set the address where you call
 * `chat.respond` as the messaging endpoint of the bot.
 *
 * @param opts - The app id, its secret and the tenant.
 * @returns The platform for `createChat`.
 *
 * @example
 * ```ts
 * const platform = teams({ id: env.id, secret: env.secret, tenant: env.tenant });
 * ```
 */
export function teams(opts: TeamsOptions): Platform {
  const { id, secret, tenant, keys = cfg.keys, files = cfg.files } = opts;
  const { fetch = globalThis.fetch } = opts;
  given('Teams', { id, secret, tenant });
  // Microsoft also takes a domain to log in, but messages have the id, so all would be left out.
  if (tenant !== cfg.shared && !cfg.tenant.test(tenant)) {
    throw new TypeError('Teams needs the id of the tenant, which is a UUID');
  }
  const verified = createCheck({ keys, id, fetch });
  const { token, forget } = passof(opts);

  async function call(
    method: string,
    { place, path = '' }: { readonly place: Place; readonly path?: string },
    { body, signal }: Signal & { readonly body?: Data },
  ): Promise<Data> {
    const base = (place.url ?? cfg.url).replace(/\/+$/u, '');
    const url = `${base}/v3/conversations/${spotof(place)}/activities${path}`;
    const headers = {
      authorization: `Bearer ${await token(signal)}`,
      'content-type': 'application/json',
    };
    const init = { method, headers, ...(body && { body: JSON.stringify(body) }) };
    const answer = await ask({ fetch, url, init, signal });
    if (answer.status === cfg.status.token) {
      forget();
    }
    return check(answer);
  }

  const res: Platform = {
    limit: cfg.limit,
    pace: opts.pace ?? cfg.pace,
    receive: async (request) => {
      const source = await raw(request);
      const activity = parse(source);
      if (!isdata(activity)) {
        throw unreadable();
      }
      await verified(request.headers.get('authorization') ?? '', activity);
      return read(activity, tenant);
    },
    send: async (place, post, { signal }) =>
      text(await call('POST', { place }, { body: bodyof(post), signal }), 'id'),
    edit: async (place, post, body, { signal }) => {
      const path = `/${encodeURIComponent(post)}`;
      await call('PUT', { place, path }, { body: { ...bodyof(body), id: post }, signal });
    },
    remove: async (place, post, { signal }) => {
      await call('DELETE', { place, path: `/${encodeURIComponent(post)}` }, { signal });
    },
    load: async ({ url }, { max, signal }) => {
      if (url === undefined || !on(url, files)) {
        throw new PlatformError('refused', 'not a picture of Teams');
      }
      const init = { headers: { authorization: `Bearer ${await token(signal)}` } };
      return download({ fetch, url, init, signal }, max);
    },
  };
  return res;
}
