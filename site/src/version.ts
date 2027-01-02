import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { env } from 'node:process';
import { z } from 'astro/zod';

const file = path.resolve('../packages/core/package.json');
const { version } = z.object({ version: z.string() }).parse(JSON.parse(readFileSync(file, 'utf8')));

// Only `release.yml` sets it, for a version that is out. Everything else is a preview: a branch, a pull
// request, or this machine.
const isReleased = env.DOCS_RELEASED === 'true';
const home = 'https://github.com/ikrbasak/lyen';

type Source = {
  readonly label: string;
  /** What it is, for a tooltip. */
  readonly title: string;
  readonly href: string;
};

function git(...args: readonly string[]): string {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

// What these pages were made from: a release, else a tag, else a pull request, else a commit.
function find(): Source {
  if (isReleased) {
    const href = `${home}/releases/tag/v${version}`;
    return { label: version, title: 'What changed in this release', href };
  }
  const [tag] = git('tag', '--points-at', 'HEAD', '--list', 'v*').split('\n');
  if (tag !== undefined && tag !== '') {
    return { label: tag, title: 'The tag of this preview', href: `${home}/tree/${tag}` };
  }
  // GitHub sets it in the workflows of a pull request.
  const pull = /^refs\/pull\/(?<id>\d+)\//u.exec(env.GITHUB_REF ?? '')?.groups?.id;
  if (pull !== undefined) {
    const href = `${home}/pull/${pull}`;
    return { label: `#${pull}`, title: 'The pull request of this preview', href };
  }
  const commit = git('rev-parse', 'HEAD');
  const label = git('rev-parse', '--short', 'HEAD');
  return { label, title: 'The commit of this preview', href: `${home}/commit/${commit}` };
}

/** Which version the site is about, and where its code is. */
export const about = {
  version,
  isReleased,
  source: find(),
  /** What changed in it. A preview has no release of its own. */
  notes: isReleased ? `${home}/releases/tag/v${version}` : `${home}/releases`,
  /** What Git calls this code. */
  ref: isReleased ? `v${version}` : 'beta',
  home,
} as const;
