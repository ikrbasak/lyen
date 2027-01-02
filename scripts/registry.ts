import { setTimeout } from 'node:timers/promises';
import { again } from '#scripts/again';
import { belongs } from '#scripts/channel';
import type { Channel } from '#scripts/channel';
import { field, released, run } from '#scripts/workspace';
import type { Released } from '#scripts/workspace';

const cfg = {
  registry: 'https://registry.npmjs.org',
  // An alpha or a beta is there in a few minutes, and an approval can take hours. GitHub ends a job
  // after six.
  approval: { tries: 340, often: 20, soon: 15_000, wait: 60_000 },
  missing: 404,
} as const;

async function lookup(name: string): Promise<unknown> {
  const res = await fetch(`${cfg.registry}/${name.replace('/', '%2f')}`, { cache: 'no-store' });
  if (!res.ok && res.status !== cfg.missing) {
    throw new Error(`npm answered with ${res.status} for ${name}`);
  }
  return res.json();
}

type Found = { readonly name: string; readonly about: unknown };

async function look(): Promise<readonly Found[]> {
  return Promise.all(released().map(async ({ name }) => ({ name, about: await lookup(name) })));
}

function lacking(all: readonly Found[], version: string): readonly string[] {
  return all
    .filter(({ about }) => field(field(about, 'versions'), version) === undefined)
    .map(({ name }) => name);
}

// No workflow can publish a package that npm does not know yet.
export async function known(): Promise<void> {
  const all = await again('npm', look);
  const fresh = all
    .filter(({ about }) => field(about, 'versions') === undefined)
    .map(({ name }) => name);
  if (fresh.length > 0) {
    throw new Error(`Not on npm yet: ${fresh.join(', ')}. RELEASING.md says how to add them`);
  }
}

export async function approval(version: string, left: number = cfg.approval.tries): Promise<void> {
  // One answer of npm that fails must not end a wait of hours.
  const missing = await look()
    .then((all) => lacking(all, version))
    .catch((error: unknown) => [String(error)]);
  if (missing.length === 0) {
    console.log(`All packages are on npm as ${version}`);
    return;
  }
  if (left === 0) {
    throw new Error(`Not approved on npm: ${missing.join(', ')}. Approve, then rerun failed jobs`);
  }
  console.log(`Waiting for ${version}: ${missing.join(', ')}`);
  const { tries, often, soon, wait } = cfg.approval;
  await setTimeout(tries - left < often ? soon : wait);
  await approval(version, left - 1);
}

function tag(name: string, version: string, channel: Channel): void {
  run('npm', 'dist-tag', 'add', `${name}@${version}`, channel);
}

// Either all packages move or none, as far as npm allows.
export async function promote(channel: Channel, version: string): Promise<void> {
  belongs(version, channel);
  const all = await again('npm', look);
  const missing = lacking(all, version);
  if (missing.length > 0) {
    throw new Error(`${version} is not on npm for ${missing.join(', ')}`);
  }
  const moved: Pick<Released, 'name' | 'version'>[] = [];
  for (const { name, about } of all) {
    const before = field(field(about, 'dist-tags'), channel);
    try {
      await again(name, () => {
        tag(name, version, channel);
      });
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
