import { createHmac } from 'node:crypto';
import { isdata, list, parse, part, text } from '#src/data';
import type { Data } from '#src/data';
import { PlatformError, RequestError } from '#src/error';
import type { Reason } from '#src/error';
import { ask, download, given, on, pause, raw, same, unreadable, unsigned } from '#src/http';
import type { Fetch } from '#src/http';
import type { Button, Platform, Post } from '#src/platform';
import { format } from '#src/whatsapp/format';
import { messages } from '#src/whatsapp/read';

const cfg = {
  // A version lives for about two years.
  url: 'https://graph.facebook.com/v26.0',
  files: ['https://lookaside.fbsbx.com'],
  request: 3_000_000,
  limit: 4096,
  pace: 1000,
  // https://developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-reply-buttons-messages
  buttons: { count: 3, title: 20, text: 1024 },
  // https://developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-list-messages
  rows: { count: 10, title: 24, about: 72 },
  status: { ok: 200, token: 401, many: 429, forbidden: 403 },
} as const;

/** How to reach WhatsApp, and how to know that a request is from it. */
export type WhatsAppOptions = {
  /** An access token with the permission `whatsapp_business_messaging`. Use one of a system user, because others expire. */
  readonly token: string;
  /** The app secret, under "App settings" and "Basic". */
  readonly secret: string;
  /** The verify token that you chose for the webhook. */
  readonly verify: string;
  /** The id of the phone number, which is not the number itself. */
  readonly number: string;
  /** What the button says that opens a list of answers, at most 20 letters. `Choose` by default. */
  readonly choose?: string;
  /** Where the Graph API is, with its version. `https://graph.facebook.com/v26.0` by default. */
  readonly url?: string;
  /** The origins that files may be downloaded from with the token. `https://lookaside.fbsbx.com` by default. */
  readonly files?: readonly string[];
  readonly fetch?: Fetch;
};

// https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
const reasons = new Map<string, Reason>([
  ...['4', '80007', '130429', '131056'].map((code) => [code, 'limited'] as const),
  ...['1', '2', '131000', '131016'].map((code) => [code, 'offline'] as const),
  ...['0', '190'].map((code) => [code, 'unauthorized'] as const),
]);

type Graph = (path: string, body: Data | undefined, signal: AbortSignal) => Promise<unknown>;

// https://developers.facebook.com/docs/graph-api/guides/error-handling
function graph({ token, url = cfg.url, fetch = globalThis.fetch }: WhatsAppOptions): Graph {
  return async (path, body, signal) => {
    const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    const init = body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers };
    const answer = await ask({ fetch, url: `${url}/${path}`, init, signal });
    const { status, data } = answer;
    if (status === cfg.status.ok && isdata(data) && !('error' in data)) {
      return data;
    }
    const code = text(part(data, 'error'), 'code');
    const plain = new Map<number, Reason>([
      [cfg.status.many, 'limited'],
      [cfg.status.token, 'unauthorized'],
    ]);
    const reason = reasons.get(code) ?? plain.get(status) ?? 'refused';
    throw new PlatformError(reason, code === '' ? `status ${status}` : `error ${code}`, {
      ...(reason === 'limited' && { after: pause(answer.headers.get('retry-after')) }),
    });
  };
}

// Buttons are short and there are at most three, so all else becomes a list. That has room for a
// longer text, and for the whole label under a title that was cut.
function choices(body: string, buttons: readonly Button[], choose: string): Data {
  const { count, title, text: room } = cfg.buttons;
  const short = buttons.every(({ label }) => label.length <= title);
  if (buttons.length <= count && short && body.length <= room) {
    const all = buttons.map(({ label, value }) => ({
      type: 'reply',
      reply: { id: value, title: label },
    }));
    return { type: 'button', body: { text: body }, action: { buttons: all } };
  }
  const { rows } = cfg;
  if (buttons.length > rows.count) {
    throw new PlatformError('refused', `more than ${rows.count} choices`);
  }
  const all = buttons.map(({ label, value }) => ({
    id: value,
    title: label.slice(0, rows.title),
    ...(label.length > rows.title && { description: label.slice(0, rows.about) }),
  }));
  return {
    type: 'list',
    body: { text: body },
    action: { button: choose.slice(0, title), sections: [{ rows: all }] },
  };
}

function bodyof({ text: source, buttons = [] }: Post, choose: string): Data {
  const body = format(source);
  if (buttons.length > 0) {
    return { type: 'interactive', interactive: choices(body, buttons, choose) };
  }
  // A preview would tell the server of a link what a model wrote into it.
  return { type: 'text', text: { body, preview_url: false } };
}

// An id for the business begins with a country, such as `US.13491208655302741918`.
function receiver(channel: string): Data {
  return /^[A-Z]{2}\./u.test(channel) ? { recipient: channel } : { to: channel };
}

// Meta asks once, when the address is set, whether it belongs to someone who knows the token.
// https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint
function greet(url: string, verify: string): Response {
  const { searchParams: query } = new URL(url);
  const known = same(verify, query.get('hub.verify_token') ?? '');
  if (query.get('hub.mode') !== 'subscribe' || !known) {
    throw new RequestError(cfg.status.forbidden, 'The verify token is wrong');
  }
  return new Response(query.get('hub.challenge') ?? '', {
    headers: { 'content-type': 'text/plain', 'x-content-type-options': 'nosniff' },
  });
}

/**
 * Connects to WhatsApp, over the Cloud API of Meta. Set the address where you call `chat.respond`
 * as the webhook of the app, for `GET` and `POST`, and subscribe to `messages`.
 *
 * @param opts - The tokens, the app secret and the id of the phone number.
 * @returns The platform for `createChat`.
 *
 * @example
 * ```ts
 * const platform = whatsapp({
 *   token: env.token,
 *   secret: env.secret,
 *   verify: env.verify,
 *   number: '106540352242922',
 * });
 * ```
 */
export function whatsapp(opts: WhatsAppOptions): Platform {
  const { token, secret, verify, number, choose = 'Choose' } = opts;
  const { files = cfg.files, fetch = globalThis.fetch } = opts;
  given('WhatsApp', { token, secret, verify, number });
  const call = graph(opts);
  const path = `${encodeURIComponent(number)}/messages`;
  const base = { messaging_product: 'whatsapp' } as const;
  const res: Platform = {
    limit: cfg.limit,
    pace: cfg.pace,
    receive: async (request) => {
      if (request.method === 'GET') {
        return { list: [], reply: greet(request.url, verify) };
      }
      const source = await raw(request, cfg.request);
      const own = createHmac('sha256', secret).update(source).digest('hex');
      if (!same(`sha256=${own}`, request.headers.get('x-hub-signature-256') ?? '')) {
        throw unsigned();
      }
      const data = parse(source);
      if (!isdata(data)) {
        throw unreadable();
      }
      return { list: messages(data, number) };
    },
    send: async ({ channel }, post, { signal }) => {
      const to = { recipient_type: 'individual', ...receiver(channel) };
      const data = await call(path, { ...base, ...to, ...bodyof(post, choose) }, signal);
      return text(list(data, 'messages')[0], 'id');
    },
    // https://developers.facebook.com/documentation/business-messaging/whatsapp/typing-indicators
    typing: async (_place, id, { signal }) => {
      const sign = { status: 'read', message_id: id, typing_indicator: { type: 'text' } };
      await call(path, { ...base, ...sign }, signal);
    },
    // https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media
    load: async ({ id }, { max, signal }) => {
      const url = text(await call(encodeURIComponent(id), undefined, signal), 'url');
      if (!on(url, files)) {
        throw new PlatformError('refused', 'not a file of WhatsApp');
      }
      const init = { headers: { authorization: `Bearer ${token}` } };
      return download({ fetch, url, init, signal }, max);
    },
  };
  return res;
}
