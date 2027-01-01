import { generateKeyPair, sign } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { teams } from '#src/index';
import type { Platform } from '#src/index';
import { host } from '#test/host';
import type { Asked, Told } from '#test/host';

// Speaks the parts of the Bot Connector that the adapter uses, as the official pages describe them:
// https://learn.microsoft.com/azure/bot-service/rest-api/bot-framework-rest-connector-authentication
// https://learn.microsoft.com/azure/bot-service/rest-api/bot-framework-rest-connector-api-reference

export const own = {
  id: 'app-1',
  secret: 'shhh',
  tenant: '72f988bf-0000-4000-8000-00000000000a',
} as const;

const pair = promisify(generateKeyPair)('rsa', { modulusLength: 2048 });

export type Fields = Readonly<Record<string, unknown>>;

function enc(data: unknown): string {
  return Buffer.from(JSON.stringify(data)).toString('base64url');
}

const block = z.looseObject({
  type: z.string(),
  text: z.string().optional(),
  inlines: z.array(z.object({ text: z.string() }).loose()).optional(),
  actions: z
    .array(z.object({ title: z.string(), data: z.object({ value: z.string() }) }))
    .max(6)
    .optional(),
});
const posted = z.object({
  type: z.literal('message'),
  text: z.string().optional(),
  attachments: z.array(z.object({ content: z.object({ body: z.array(block) }) })).optional(),
});

/** A row of a card. */
export type Row = {
  readonly type: string;
  readonly text?: string | undefined;
  readonly inlines?: readonly { readonly text: string }[] | undefined;
  readonly actions?: readonly { readonly data: { readonly value: string } }[] | undefined;
};
export type Shown = {
  readonly spot: string;
  readonly text?: string | undefined;
  readonly attachments?:
    | readonly { readonly content: { readonly body: readonly Row[] } }[]
    | undefined;
};
// The buttons of the newest message, if it has any.
export function pressable({ shown }: Pick<Mock, 'shown'>): string[] {
  const content = [...shown.values()].at(-1)?.attachments?.[0]?.content;
  const actions = content?.body.flatMap((item) => item.actions ?? []) ?? [];
  return actions.map(({ data }) => data.value);
}

// The rows of the newest card.
export function rowsof({ shown }: Pick<Mock, 'shown'>): readonly Row[] {
  return [...shown.values()].at(-1)?.attachments?.[0]?.content.body ?? [];
}

// The same request with other claims, but with the old signature.
export function forged(good: Request, claims: Fields): string {
  const [head, , signature] = (good.headers.get('authorization') ?? '').split('.');
  return `${head}.${enc(claims)}.${signature}`;
}

export type Mock = {
  readonly url: string;
  readonly platform: Platform;
  readonly shown: Map<string, Shown>;
  readonly asked: Asked[];
  /** What to answer next to a call about messages. */
  readonly next: Told[];
  /** The keys that sign requests, which a test can change. */
  readonly keys: Fields[];
  readonly count: (path: RegExp) => number;
};

function act(shown: Mock['shown'], { method, path, body }: Asked): Told {
  const [, spot = '', old] =
    /^\/v3\/conversations\/(?<spot>[^/]+)\/activities(?:\/(?<old>[^/]+))?$/u.exec(path) ?? [];
  const id = old ?? `m${shown.size + 1}`;
  if (method === 'DELETE') {
    shown.delete(id);
    return { body: '' };
  }
  shown.set(id, { ...posted.parse(JSON.parse(body)), spot: decodeURIComponent(spot) });
  return { status: 201, body: { id } };
}

export async function teamsmock(life = 3600): Promise<Mock> {
  const { publicKey } = await pair;
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'K1', endorsements: ['msteams'] };
  const shown: Mock['shown'] = new Map();
  const [asked, next, keys]: [Asked[], Told[], Fields[]] = [[], [], [key]];
  const now = { url: '' };
  const { url } = await host(async (call) => {
    asked.push(call);
    if (call.path === '/meta') {
      return { body: { jwks_uri: `${now.url}/keys` } };
    }
    if (call.path === '/keys') {
      return { body: { keys } };
    }
    if (call.path === `/${own.tenant}/oauth2/v2.0/token`) {
      return { body: { access_token: 'T', expires_in: life } };
    }
    const told = next.shift();
    if (told) {
      return told;
    }
    return call.path === '/picture' ? { body: 'data' } : act(shown, call);
  });
  now.url = url;
  const platform = teams({ ...own, login: url, keys: `${url}/meta`, files: [url], pace: 50 });
  const count = (path: RegExp): number => asked.filter((call) => path.test(call.path)).length;
  return { url, shown, asked, next, keys, platform, count };
}

/** What a request says that differs from a good one. */
export type Change = { readonly head?: Fields; readonly claims?: Fields; readonly data?: Fields };

export function activity(url: string, data: Fields = {}): Fields {
  return {
    type: 'message',
    id: '1700000000001',
    channelId: 'msteams',
    serviceUrl: url,
    from: { id: '29:ada', name: 'Ada', aadObjectId: 'U1' },
    recipient: { id: '28:app-1', name: 'Helper' },
    conversation: { id: 'a:1', conversationType: 'personal' },
    channelData: { tenant: { id: own.tenant } },
    text: 'Hi',
    ...data,
  };
}

export async function request(url: string, { head, claims, data }: Change = {}): Promise<Request> {
  const { privateKey } = await pair;
  const now = Math.floor(Date.now() / 1000);
  const base = { iss: 'https://api.botframework.com', aud: own.id, serviceurl: url };
  const body = enc({ ...base, nbf: now, exp: now + 3600, ...claims });
  const source = `${enc({ alg: 'RS256', kid: 'K1', ...head })}.${body}`;
  const signature = sign('RSA-SHA256', Buffer.from(source), privateKey).toString('base64url');
  return new Request('https://app.test/teams', {
    method: 'POST',
    headers: { authorization: `Bearer ${source}.${signature}` },
    body: JSON.stringify(activity(url, data)),
  });
}
