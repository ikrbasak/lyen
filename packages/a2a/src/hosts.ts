import { BlockList, isIPv6 } from 'node:net';

const cfg = {
  ports: { 'http:': '80', 'https:': '443' },
  closed: [
    '0.0.0.0/8',
    '10.0.0.0/8',
    '100.64.0.0/10',
    '127.0.0.0/8',
    '169.254.0.0/16',
    '172.16.0.0/12',
    '192.0.0.0/24',
    '192.0.2.0/24',
    '192.88.99.0/24',
    '192.168.0.0/16',
    '198.18.0.0/15',
    '198.51.100.0/24',
    '203.0.113.0/24',
    '224.0.0.0/4',
    '240.0.0.0/4',
    '2001::/23',
    '2001:db8::/32',
    '2002::/16',
    '3fff::/20',
  ],
  // All that is public in IPv6 today. Some parts of it, above, hold other addresses.
  open: ['2000::/3'],
} as const;

/** A host that may be used. */
export type Rule = {
  /** The name, without `*.`. Nothing for every host. */
  readonly name: string | undefined;
  readonly below: boolean;
  /** Without it, the usual ports of HTTP and HTTPS. */
  readonly port: string | undefined;
};

const shape = /^(?<below>\*\.)?(?<name>[^*/@?#\s:]+|\[[\da-f:.]+\])(?::(?<port>\d{1,5}))?$/iu;

// Reads the name of a host as the user wrote it.
export function rule(text: string): Rule {
  if (text === '*') {
    return { name: undefined, below: false, port: undefined };
  }
  const { below, name, port } = shape.exec(text)?.groups ?? {};
  const url = name === undefined ? undefined : URL.parse(`http://${name}`);
  if (!url) {
    throw new Error(`"${text}" is not a host. Write "shop.example", "*.shop.example" or "*"`);
  }
  return { name: url.hostname, below: below !== undefined, port };
}

function fits({ name, below, port }: Rule, url: URL): boolean {
  const own = url.port === '' ? undefined : url.port;
  const host = url.hostname.replace(/\.$/u, '');
  const usual = Object.entries(cfg.ports).some(
    ([key, value]) => key === url.protocol && value === port,
  );
  const same =
    port === undefined ? own === undefined : own === port || (own === undefined && usual);
  if (!same || name === undefined) {
    return same;
  }
  return below ? host.endsWith(`.${name}`) : host === name;
}

// Whether one of the rules allows an address. Only HTTP and HTTPS ever are.
export function allows(rules: readonly Rule[], url: URL): boolean {
  return url.protocol in cfg.ports && rules.some((one) => fits(one, url));
}

function blocks(ranges: readonly string[]): BlockList {
  const res = new BlockList();
  for (const range of ranges) {
    const [address = '', bits] = range.split('/');
    res.addSubnet(address, Number(bits), isIPv6(address) ? 'ipv6' : 'ipv4');
  }
  return res;
}

const closed = blocks(cfg.closed);
const open = blocks(cfg.open);

// Whether an IP address is one that anyone on the internet can reach. All
// others can lead into the user's own network.
export function ispublic(ip: string): boolean {
  if (isIPv6(ip)) {
    return open.check(ip, 'ipv6') && !closed.check(ip, 'ipv6');
  }
  return !closed.check(ip);
}
