import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ready } from '#scripts/ready';
import { changesets, folders, renew } from '#scripts/version';
import { lines, read, root } from '#scripts/workspace';

const cfg = { version: /"version": "(?<version>[^"]+)"/u, none: '"version": "0.0.0"' } as const;

function show(at: string, file: string): string | undefined {
  const res = spawnSync('git', ['show', `${at}:${file}`], { cwd: root, encoding: 'utf8' });
  return res.status === 0 ? res.stdout : undefined;
}

function versionat(at: string): string {
  const text = show(at, 'packages/core/package.json') ?? '';
  return cfg.version.exec(text)?.groups?.version ?? '';
}

// Merges the rest of a file whose version differs on each side.
function join(file: string, sides: readonly string[], version: string): void {
  const texts = sides.map((at) => show(at, file)?.replace(cfg.version, cfg.none));
  const full = path.join(root, file);
  const [mine, base, other] = texts;
  let text = mine ?? other;
  if (mine !== undefined && other !== undefined) {
    const folder = mkdtempSync(path.join(tmpdir(), 'lyen-merge-'));
    const files = [mine, base ?? '', other].map((side, at) => {
      const name = path.join(folder, String(at));
      writeFileSync(name, side);
      return name;
    });
    const res = spawnSync('git', ['merge-file', '-p', ...files], { encoding: 'utf8' });
    rmSync(folder, { recursive: true });
    if (res.status !== 0) {
      // A person has to look at it.
      return;
    }
    text = res.stdout;
  }
  if (text !== undefined && existsSync(full)) {
    writeFileSync(full, text.replace(cfg.none, `"version": "${version}"`));
    execFileSync('git', ['add', file], { cwd: root });
  }
}

function take(at: string, file: string): void {
  const text = show(at, file);
  if (text === undefined) {
    execFileSync('git', ['rm', '--quiet', '--force', '--ignore-unmatch', '--', file], {
      cwd: root,
    });
  } else {
    writeFileSync(path.join(root, file), text);
    execFileSync('git', ['add', '--', file], { cwd: root });
  }
}

type Sides = {
  readonly incoming: string;
  readonly base: string;
  /** The side whose versions and changelogs stay. */
  readonly owner: string;
};

function settle({ incoming, base, owner }: Sides): void {
  const version = versionat(owner);
  take(owner, '.changeset/pre.json');
  for (const folder of readdirSync(path.join(root, 'packages'))) {
    join(`packages/${folder}/package.json`, ['HEAD', base, incoming], version);
    const log = `packages/${folder}/CHANGELOG.md`;
    if (show(owner, log) !== undefined) {
      take(owner, log);
    }
  }
}

// What a stable version does not have is for the next one. And what was fixed on the other branch
// is new here.
function sort(mine: ReadonlySet<string>, stable: boolean): void {
  const fresh = new Set(changesets(folders.fresh));
  const told = changesets(folders.told);
  for (const file of told.filter((one) => fresh.has(one))) {
    rmSync(path.join(root, folders.told, file));
  }
  renew(told.filter((one) => !fresh.has(one) && (stable || !mine.has(one))));
  execFileSync('git', ['add', '--all', '--', folders.fresh], { cwd: root });
}

/**
 * Merges a branch into the current one, without a commit. Versions and changelogs differ on each
 * branch, so nobody has to merge those by hand: a stable version replaces them, and otherwise the
 * current branch keeps its own.
 *
 * @param from - The branch that was released.
 * @param to - The current branch, or the one that it will be merged into.
 * @returns Whether there was anything to merge.
 */
export function merge(from: string, to: string): boolean {
  ready(from, to);
  const incoming = read('git', 'rev-parse', from).trim();
  const base = read('git', 'merge-base', 'HEAD', incoming).trim();
  if (base === incoming) {
    return false;
  }
  const stable = show(incoming, '.changeset/pre.json') === undefined;
  // What is here but not released yet stays new, also if the other branch has released it.
  const mine = new Set(changesets(folders.told));
  const args = ['-c', 'merge.directoryRenames=false', 'merge', '--no-commit', '--no-ff', incoming];
  spawnSync('git', args, { cwd: root, stdio: 'inherit' });
  settle({ incoming, base, owner: stable ? incoming : 'HEAD' });
  sort(mine, stable);
  const open = lines('git', 'diff', '--name-only', '--diff-filter=U');
  if (open.length > 0) {
    throw new Error(`Both branches have changed: ${open.join(', ')}. RELEASING.md says what to do`);
  }
  return true;
}
