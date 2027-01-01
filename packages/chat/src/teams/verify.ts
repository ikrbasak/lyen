import { createPublicKey, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { isdata, list, parse, text } from '#src/data';
import type { Data } from '#src/data';
import { PlatformError } from '#src/error';
import { ask, unsigned } from '#src/http';
import type { Fetch } from '#src/http';

const cfg = {
  issuer: 'https://api.botframework.com',
  algorithm: 'RS256',
  channel: 'msteams',
  second: 1000,
  // Clocks may differ by five minutes.
  skew: 300,
  // Keys can come at any time, but a made up one must not cause a request each time.
  age: { most: 86_400_000, least: 60_000 },
  ok: 200,
} as const;

/** Who signs, and for whom. */
export type Signer = {
  /** The address of the OpenID metadata, which says where the keys are. */
  readonly keys: string;
  /** The id of the bot. */
  readonly id: string;
  readonly fetch: Fetch;
};

type Key = { readonly key: KeyObject; readonly endorsed: readonly unknown[] };
type Ring = { readonly time: number; readonly keys: ReadonlyMap<string, Key> };

// Only the public parts of an RSA key, whatever else there is.
function keyof(item: Data): KeyObject {
  const key = Object.fromEntries(['kty', 'n', 'e'].map((name) => [name, text(item, name)]));
  return createPublicKey({ key, format: 'jwk' });
}

function keysof(data: unknown): ReadonlyMap<string, Key> {
  const all = list(data, 'keys').filter(({ kty }) => kty === 'RSA');
  return new Map(
    all.map((item) => {
      const { endorsements } = item;
      const endorsed: readonly unknown[] = Array.isArray(endorsements) ? endorsements : [];
      return [text(item, 'kid'), { key: keyof(item), endorsed }] as const;
    }),
  );
}

async function read({ fetch }: Signer, url: string): Promise<unknown> {
  const { signal } = new AbortController();
  const { status, data } = await ask({ fetch, url, init: {}, signal });
  if (status !== cfg.ok) {
    throw new PlatformError('offline', `status ${status} for the keys`);
  }
  return data;
}

function decoded(source: string): Data {
  const data = parse(Buffer.from(source, 'base64url').toString('utf8'));
  return isdata(data) ? data : {};
}

// A claim that is missing or no number never holds.
function current({ nbf, exp }: Data): boolean {
  const now = Date.now() / cfg.second;
  return (
    typeof nbf === 'number' &&
    typeof exp === 'number' &&
    nbf <= now + cfg.skew &&
    exp >= now - cfg.skew
  );
}

/** Checks the token of a request against what the request says. Rejects if it does not hold. */
export type Check = (authorization: string, activity: Data) => Promise<void>;

/**
 * Checks that requests are from the Bot Connector and for this bot.
 * https://learn.microsoft.com/azure/bot-service/rest-api/bot-framework-rest-connector-authentication
 *
 * @param signer - Where the keys are, and who the bot is.
 * @returns What checks one request.
 */
export function createCheck(signer: Signer): Check {
  const now: { ring?: Ring } = {};

  async function find(kid: string): Promise<Key | undefined> {
    const { ring } = now;
    const age = Date.now() - (ring?.time ?? 0);
    const known = ring?.keys.get(kid);
    if (ring && (known ? age < cfg.age.most : age < cfg.age.least)) {
      return known;
    }
    const about = await read(signer, signer.keys);
    const keys = keysof(await read(signer, text(about, 'jwks_uri')));
    now.ring = { time: Date.now(), keys };
    return keys.get(kid);
  }

  return async (authorization, activity) => {
    const [, token = ''] = /^Bearer (?<token>[\w.-]+)$/iu.exec(authorization) ?? [];
    const [head = '', body = '', signature = '', ...more] = token.split('.');
    const { alg, kid } = decoded(head);
    // Others could be made by anyone, such as `none`, or with the public key as the secret.
    if (alg !== cfg.algorithm || typeof kid !== 'string' || more.length > 0) {
      throw unsigned();
    }
    const found = await find(kid);
    const bytes = Buffer.from(signature, 'base64url');
    if (!found || !verify('RSA-SHA256', Buffer.from(`${head}.${body}`), found.key, bytes)) {
      throw unsigned();
    }
    const claims = decoded(body);
    // It gets the token of the bot, so it must be the one that was signed.
    const url = text(claims, 'serviceurl') || text(claims, 'serviceUrl');
    const fits =
      claims.iss === cfg.issuer &&
      claims.aud === signer.id &&
      current(claims) &&
      url !== '' &&
      url === activity.serviceUrl &&
      activity.channelId === cfg.channel &&
      found.endorsed.includes(cfg.channel);
    if (!fits) {
      throw unsigned();
    }
  };
}
