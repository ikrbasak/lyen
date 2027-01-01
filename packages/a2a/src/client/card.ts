import { broken } from '#src/client/error';
import { open, watch } from '#src/client/http';
import type { AgentCard, ClientOptions } from '#src/client/options';
import { limitof } from '#src/client/rpc';
import type { Endpoint } from '#src/client/rpc';
import { isdata, list, parse, part, text } from '#src/data';
import { drain } from '#src/drain';
import { allows, rule } from '#src/hosts';
import type { Ability } from '#src/serve/options';
import { binding, known, version } from '#src/wire';

const cfg = { keep: 300_000 } as const;

/** What a client needs to know of an agent. */
export type Known = {
  readonly card: AgentCard;
  readonly to: Endpoint;
  /** Whether it can send events. */
  readonly streams: boolean;
};

function texts(value: unknown, key: string): readonly string[] {
  return list(value, key).filter((item) => typeof item === 'string');
}

function skillof(value: unknown): Ability {
  const id = text(value, 'id') ?? '';
  return {
    id,
    name: text(value, 'name') ?? id,
    description: text(value, 'description') ?? '',
    tags: texts(value, 'tags'),
    examples: texts(value, 'examples'),
  };
}

// The first address that this client can talk to, in the order that the agent prefers.
function endpointof(value: unknown): Endpoint | undefined {
  const found = list(value, 'supportedInterfaces').find(
    (item) =>
      text(item, 'protocolBinding')?.toUpperCase() === binding &&
      text(item, 'protocolVersion')?.split('.').slice(0, version.split('.').length).join('.') ===
        version,
  );
  const url = text(found, 'url');
  const tenant = text(found, 'tenant');
  return url === undefined ? undefined : { url, ...(tenant !== undefined && { tenant }) };
}

// Where a card is. Only a host means the usual place.
export function placeof({ url }: ClientOptions): URL {
  const res = new URL(url);
  if (res.pathname === '/' && res.search === '') {
    res.pathname = known;
  }
  return res;
}

// A card must not send the credentials, or what the user says, to a place that the user does not
// know.
function trusted(url: string, place: URL, hosts: readonly string[]): boolean {
  const to = URL.parse(url);
  if (!to || to.username !== '' || to.password !== '') {
    return false;
  }
  const rules = hosts.map((host) => rule(host));
  return to.origin === place.origin || (to.protocol === 'https:' && allows(rules, to));
}

function read(opts: ClientOptions, body: string): Known {
  const { id, hosts = [] } = opts;
  const value = parse(body);
  const name = text(value, 'name');
  if (!isdata(value) || name === undefined) {
    throw broken(id, 'This is not the card of an agent');
  }
  const to = endpointof(value);
  if (!to) {
    throw broken(id, `The agent does not offer version ${version} over ${binding}`);
  }
  if (!trusted(to.url, placeof(opts), hosts)) {
    throw broken(id, `The card leads to ${to.url}, whose host is not in \`hosts\``);
  }
  const able = part(value, 'capabilities');
  const needed = list(able, 'extensions').find((item) => isdata(item) && item.required === true);
  if (needed !== undefined) {
    throw broken(id, `The agent needs the extension ${text(needed, 'uri') ?? ''}`);
  }
  return {
    to,
    streams: able?.streaming === true,
    card: {
      name,
      description: text(value, 'description') ?? '',
      version: text(value, 'version') ?? '',
      skills: list(value, 'skills').map((item) => skillof(item)),
    },
  };
}

async function load(opts: ClientOptions, signal?: AbortSignal): Promise<Known> {
  const time = watch(opts, signal);
  try {
    const response = await open(opts, { url: placeof(opts).href, signal: time.signal });
    return read(opts, await drain(response.body, limitof(opts)));
  } catch (error) {
    throw time.explain(error);
  } finally {
    time.stop();
  }
}

/** Reads the card of an agent, or the one of a moment ago. */
export type Library = (signal?: AbortSignal, fresh?: boolean) => Promise<Known>;

export function library(opts: ClientOptions): Library {
  const now: { known?: Known; until: number } = { until: 0 };
  return async (signal, fresh = false) => {
    if (!fresh && now.known && now.until > Date.now()) {
      return now.known;
    }
    const res = await load(opts, signal);
    now.known = res;
    now.until = Date.now() + cfg.keep;
    return res;
  };
}
