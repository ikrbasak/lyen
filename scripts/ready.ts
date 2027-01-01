import { lines, read } from '#scripts/workspace';

const cfg = {
  version: /"version": "(?<version>[^"]+)"/u,
  order: ['alpha', 'beta', 'main'],
} as const;

/**
 * Stops a promotion if something in it has not been released on its own branch first. A merge back
 * is always allowed, because it brings what was fixed on a later branch.
 *
 * @param from - The branch that is merged, such as `origin/alpha`.
 * @param to - Where it goes.
 */
export function ready(from: string, to: string): void {
  const places: readonly string[] = cfg.order;
  const name = from.replace('origin/', '');
  const [start, end] = [places.indexOf(name), places.indexOf(to)];
  if (start === -1 || end === -1 || start === end) {
    throw new Error(`Name two of these branches: ${places.join(', ')}`);
  }
  if (start > end) {
    return;
  }
  const waiting = lines('git', 'ls-tree', '--name-only', from, '.changeset/').filter(
    (file) => file.endsWith('.md') && !file.endsWith('/README.md'),
  );
  if (waiting.length > 0) {
    throw new Error(`Release this on ${name} first: ${waiting.join(', ')}`);
  }
  const { version = '' } =
    cfg.version.exec(read('git', 'show', `${from}:packages/core/package.json`))?.groups ?? {};
  if (lines('git', 'tag', '--list', `v${version}`).length === 0) {
    throw new Error(`The release of ${version} on ${name} has not finished. Wait for it first`);
  }
}
