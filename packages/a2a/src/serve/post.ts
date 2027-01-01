import { lookup } from 'node:dns/promises';
import { request as plain } from 'node:http';
import type { RequestOptions } from 'node:http';
import { request as secure } from 'node:https';
import { isIP } from 'node:net';
import { allows, ispublic, rule } from '#src/hosts';
import type { Rule } from '#src/hosts';
import type { PushOptions } from '#src/serve/options';

const cfg = { timeout: 15_000, ok: { from: 200, to: 300 } } as const;

/** Which hosts may be told. */
export type Reach = { readonly hosts: readonly Rule[]; readonly internal: readonly Rule[] };

export function reachof({ hosts, internal = [] }: PushOptions): Reach {
  return { hosts: hosts.map((host) => rule(host)), internal: internal.map((host) => rule(host)) };
}

function bare(url: URL): string {
  return url.hostname.replaceAll(/^\[|\]$/gu, '');
}

// Whether requests may go to an address, as far as one can tell without looking up its host.
export function permitted(url: URL, { hosts, internal }: Reach): boolean {
  if (url.username !== '' || url.password !== '') {
    return false;
  }
  if (allows(internal, url)) {
    return true;
  }
  const host = bare(url);
  const open = isIP(host) === 0 || ispublic(host);
  return url.protocol === 'https:' && open && allows(hosts, url);
}

// Connects to the very address that was checked, whatever the name leads to a moment later. The
// certificate must still be that of the name.
async function guarded(url: URL): Promise<RequestOptions & { readonly servername?: string }> {
  const host = bare(url);
  const found = await lookup(host, { all: true });
  const [first] = found;
  if (!first || !found.every(({ address }) => ispublic(address))) {
    throw new Error('The host is in a private network');
  }
  return { hostname: first.address, ...(isIP(host) === 0 && { servername: host }) };
}

/** What to send. */
export type Letter = {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
};

// Sends a request to an address that a stranger chose, and returns whether it was taken. Redirects
// are not followed, and nothing of the answer is read but its status.
export async function post(letter: Letter, reach: Reach, signal: AbortSignal): Promise<boolean> {
  const url = new URL(letter.url);
  if (!permitted(url, reach)) {
    throw new Error('The host is not allowed');
  }
  const place = allows(reach.internal, url) ? {} : await guarded(url);
  const { promise, resolve, reject } = Promise.withResolvers<number>();
  const options: RequestOptions = {
    ...place,
    method: 'POST',
    headers: {
      ...letter.headers,
      host: url.host,
      'content-length': Buffer.byteLength(letter.body),
    },
    signal: AbortSignal.any([signal, AbortSignal.timeout(cfg.timeout)]),
  };
  const send = url.protocol === 'https:' ? secure : plain;
  const sent = send(url, options, (answer) => {
    resolve(answer.statusCode ?? 0);
    answer.destroy();
  });
  sent.on('error', reject);
  sent.end(letter.body);
  const status = await promise;
  return status >= cfg.ok.from && status < cfg.ok.to;
}
