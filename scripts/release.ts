// Keeps the channels `alpha`, `beta` and `latest` apart. Used by hand and by the `release` workflow.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const root = path.join(import.meta.dirname, '..');
const channels = ['alpha', 'beta', 'latest'] as const;
const cfg = {
  registry: 'https://registry.npmjs.org',
  tries: 10,
  wait: 15_000,
  missing: 404,
} as const;

type Channel = (typeof channels)[number];
type Released = { readonly name: string; readonly version: string };

function field(data: unknown, name: string): unknown {
  return typeof data === 'object' && data !== null
    ? new Map(Object.entries(data)).get(name)
    : undefined;
}

function json(...parts: readonly string[]): unknown {
  return JSON.parse(readFileSync(path.join(root, ...parts), 'utf8'));
}

function run(cmd: string, ...args: readonly string[]): void {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd: root, stdio: 'inherit' });
}

function parse(text: string | undefined): Channel {
  const channel = channels.find((one) => one === text);
  if (!channel) {
    throw new Error(`Name a channel: ${channels.join(', ')}`);
  }
  return channel;
}

function channelof(version: string): string {
  const { kind = 'latest' } = /^\d+\.\d+\.\d+(?:-(?<kind>.+)\.\d+)?$/u.exec(version)?.groups ?? {
    kind: 'unknown',
  };
  return kind;
}

function released(): readonly Released[] {
  return readdirSync(path.join(root, 'packages')).flatMap((folder) => {
    const file = json('packages', folder, 'package.json');
    const [name, version] = [String(field(file, 'name')), String(field(file, 'version'))];
    return field(file, 'private') === true ? [] : [{ name, version }];
  });
}

// All packages are released together, so there is only one version.
function check(channel: Channel): string {
  const all = released();
  const [version = '', ...others] = new Set(all.map((one) => one.version));
  if (others.length > 0) {
    const list = all.map((one) => `${one.name} ${one.version}`).join(', ');
    throw new Error(`The packages have different versions: ${list}`);
  }
  if (channelof(version) !== channel) {
    throw new Error(`${version} is not a version for ${channel}`);
  }
  return version;
}

function bump(channel: Channel): void {
  const pre = existsSync(path.join(root, '.changeset', 'pre.json'))
    ? String(field(json('.changeset', 'pre.json'), 'tag'))
    : 'latest';
  const news = readdirSync(path.join(root, '.changeset')).filter(
    (file) => file.endsWith('.md') && file !== 'README.md',
  );
  if (pre === 'beta' && channel === 'alpha') {
    throw new Error('A beta cannot become an alpha again. Release it as latest first');
  }
  if (news.length === 0 && (channel !== 'latest' || pre === 'latest')) {
    throw new Error('Nothing has changed. Describe what is new with `pnpm changeset` first');
  }
  if (pre !== channel && pre !== 'latest') {
    run('pnpm', 'changeset', 'pre', 'exit');
  }
  if (pre !== channel && channel !== 'latest') {
    run('pnpm', 'changeset', 'pre', 'enter', channel);
  }
  run('pnpm', 'changeset', 'version');
  run('pnpm', 'format');
  console.log(`Ready for ${channel}: ${check(channel)}`);
}

async function lookup(name: string): Promise<unknown> {
  const res = await fetch(`${cfg.registry}/${name.replace('/', '%2f')}`, { cache: 'no-store' });
  if (!res.ok && res.status !== cfg.missing) {
    throw new Error(`npm answered with ${res.status} for ${name}`);
  }
  return res.json();
}

// What was approved can take minutes to show up on npm.
async function find(name: string, version: string, left: number = cfg.tries): Promise<unknown> {
  const about = await lookup(name);
  if (field(field(about, 'versions'), version) !== undefined) {
    return about;
  }
  if (left === 0) {
    throw new Error(`${name}@${version} is not on npm. Approve it there, then run this job again`);
  }
  await setTimeout(cfg.wait);
  return find(name, version, left - 1);
}

async function live(version: string): Promise<ReadonlyMap<string, unknown>> {
  const all = released().map(async ({ name }) => [name, await find(name, version)] as const);
  return new Map(await Promise.all(all));
}

function tag(name: string, version: string, channel: Channel): void {
  run('npm', 'dist-tag', 'add', `${name}@${version}`, channel);
}

// Either all packages move or none, as far as npm lets us.
async function promote(channel: Channel, version: string): Promise<void> {
  if (channelof(version) !== channel) {
    throw new Error(`${version} is not a version for ${channel}`);
  }
  const moved: Released[] = [];
  for (const [name, about] of await live(version)) {
    const before = field(field(about, 'dist-tags'), channel);
    try {
      tag(name, version, channel);
    } catch (error) {
      for (const old of moved) {
        tag(old.name, old.version, channel);
      }
      throw error;
    }
    if (typeof before === 'string') {
      moved.push({ name, version: before });
    }
  }
  console.log(`${channel} is now ${version}`);
}

const { positionals } = parseArgs({ allowPositionals: true });
const [task, name, wanted] = positionals;
if (task === 'version') {
  bump(parse(name));
} else if (task === 'check') {
  const version = check(parse(name));
  const { GITHUB_OUTPUT: output } = process.env;
  if (output !== undefined) {
    appendFileSync(output, `version=${version}\n`);
  }
  console.log(version);
} else if (task === 'live' && name !== undefined) {
  await live(name);
} else if (task === 'promote' && wanted !== undefined) {
  await promote(parse(name), wanted);
} else {
  throw new Error(
    'Use: version <channel>, check <channel>, live <version>, promote <channel> <version>',
  );
}
