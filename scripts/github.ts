import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { again } from '#scripts/again';
import { notes } from '#scripts/notes';
import { field } from '#scripts/workspace';

// GitHub has a problem, or cannot be reached. Anything else would fail again.
const passing = /HTTP (?:5\d\d|429)|error connecting|timeout|timed out|connection reset|\bEOF\b/iu;

function temporary(problem: unknown): boolean {
  return passing.test(String(problem));
}

function once(args: readonly string[], input?: string): string {
  // What `gh` writes about a failure becomes a part of the error.
  return execFileSync('gh', args, {
    encoding: 'utf8',
    stdio: 'pipe',
    ...(input !== undefined && { input }),
  });
}

/**
 * Runs `gh`, and again if GitHub has a problem.
 *
 * @param args - The arguments.
 * @param input - What it reads.
 * @returns What it prints.
 */
export async function github(args: readonly string[], input?: string): Promise<string> {
  return again(`gh ${args.join(' ')}`, () => once(args, input), temporary);
}

/**
 * Looks up the GitHub App that commits, whose name is in `BOT`.
 *
 * @returns Its name and address, as Git writes them.
 */
export async function author(): Promise<string> {
  const { BOT: name = '' } = process.env;
  const about: unknown = JSON.parse(await github(['api', `users/${name}`]));
  const id = field(about, 'id');
  if (typeof id !== 'number') {
    throw new TypeError(`GitHub does not know ${name}`);
  }
  return `${name} <${id}+${name}@users.noreply.github.com>`;
}

/**
 * Makes the release of a version, unless it is there. GitHub can answer with an error after it has
 * made the tag, or even the release.
 *
 * @param version - The version.
 * @param commit - What the tag points to.
 * @param kind - `--latest` or `--prerelease`.
 */
export async function announce(version: string, commit: string, kind: string): Promise<void> {
  const tag = `v${version}`;
  const text = notes(version);
  await again(
    `The release ${tag}`,
    () => {
      const list = ['release', 'list', '--exclude-drafts', '--limit', '100', '--json', 'tagName'];
      const found = once([...list, '--jq', '.[].tagName']).split('\n');
      if (found.includes(tag)) {
        console.log(`${tag} is released`);
        return;
      }
      const make = ['release', 'create', tag, '--target', commit, '--title', version, kind];
      console.log(once([...make, '--notes-file', '-'], text));
    },
    temporary,
  );
}
