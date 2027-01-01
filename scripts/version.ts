import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { belongs } from '#scripts/channel';
import type { Channel } from '#scripts/channel';
import { field, lines, released, root, run } from '#scripts/workspace';

/** What is new is in the first folder. An alpha or a beta moves it to the second one. */
export const folders = { fresh: '.changeset', told: '.changeset/pre' } as const;

export function changesets(folder: string): readonly string[] {
  const full = path.join(root, folder);
  return existsSync(full)
    ? readdirSync(full).filter((file) => file.endsWith('.md') && file !== 'README.md')
    : [];
}

// Makes changes new again, so that they are described in the next version too.
export function renew(files: readonly string[]): void {
  for (const file of files) {
    renameSync(path.join(root, folders.told, file), path.join(root, folders.fresh, file));
  }
}

function mode(): string {
  const file = path.join(root, folders.fresh, 'pre.json');
  if (!existsSync(file)) {
    return 'latest';
  }
  const pre: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return String(field(pre, 'tag'));
}

// Users of one channel have not read what was new in another one.
function catchup(channel: Channel): void {
  const tags = lines('git', 'tag', '--list', `v*-${channel}.*`, '--sort=-version:refname');
  const [last] = tags;
  const old = last === undefined ? [] : lines('git', 'ls-tree', '-r', '--name-only', last);
  renew(changesets(folders.told).filter((file) => !old.includes(`${folders.told}/${file}`)));
}

// After a stable version, Changesets starts at 0 again, also if a beta with that number exists.
function renumber(from: string): string {
  const name = from.replace(/\d+$/u, '');
  const used = [
    ...lines('git', 'tag', '--list', `v${name}*`),
    ...lines('git', 'log', '--format=%s', '--fixed-strings', `--grep=chore: release ${name}`),
  ].map((text) => Number(/\d+$/u.exec(text)?.[0] ?? -1));
  const to = `${name}${Math.max(-1, ...used) + 1}`;
  for (const { folder } of released()) {
    for (const file of ['package.json', 'CHANGELOG.md']) {
      const full = path.join(root, 'packages', folder, file);
      const text = readFileSync(full, 'utf8');
      // What follows the newest part of a changelog is about older versions.
      const end = text.indexOf('\n## ', text.indexOf('\n## ') + 1);
      const size = end === -1 ? text.length : end;
      writeFileSync(full, text.slice(0, size).replaceAll(from, to) + text.slice(size));
    }
  }
  return to;
}

function current(): string {
  const all = released();
  const [version = '', ...others] = new Set(all.map((one) => one.version));
  if (others.length > 0) {
    const list = all.map((one) => `${one.name} ${one.version}`).join(', ');
    throw new Error(`The packages have different versions: ${list}`);
  }
  return version;
}

// Writes the next version and its changelogs. Returns nothing if there is nothing new.
export function bump(channel: Channel): string | undefined {
  const before = mode();
  if (before !== channel && channel !== 'latest') {
    catchup(channel);
  }
  const fresh = changesets(folders.fresh);
  const told = channel === 'latest' ? changesets(folders.told) : [];
  if (fresh.length + told.length === 0) {
    return undefined;
  }
  if (before !== channel && before !== 'latest') {
    run('pnpm', 'changeset', 'pre', 'exit');
  }
  if (before !== channel && channel !== 'latest') {
    run('pnpm', 'changeset', 'pre', 'enter', channel);
  }
  run('pnpm', 'changeset', 'version');
  const next = current();
  belongs(next, channel);
  const version = channel === 'latest' ? next : renumber(next);
  run('pnpm', 'format');
  return version;
}
