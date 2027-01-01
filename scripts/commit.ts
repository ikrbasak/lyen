import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { field, read } from '#scripts/workspace';

type Body = Readonly<Record<string, unknown>>;

const encoding = 'base64';

function ask(method: string, url: string, body?: Body): unknown {
  const args = ['api', '--method', method, `repos/{owner}/{repo}/git/${url}`];
  const input = body && JSON.stringify(body);
  return JSON.parse(
    execFileSync('gh', input === undefined ? args : [...args, '--input', '-'], {
      encoding: 'utf8',
      ...(input !== undefined && { input }),
    }),
  );
}

function idof(made: unknown): string {
  const id = field(made, 'sha');
  if (typeof id !== 'string') {
    throw new TypeError(`GitHub made nothing: ${JSON.stringify(made)}`);
  }
  return id;
}

const line = /(?<mode>\d+) (?<type>\w+) (?<sha>\w+)\t(?<path>[^\0]+)\0/gu;

// All files of a commit or a tree, as GitHub takes them.
function files(tree: string): readonly Body[] {
  const all = read('git', 'ls-tree', '-r', '-z', '--full-tree', tree);
  return [...all.matchAll(line)].flatMap(({ groups }) => (groups ? [groups] : []));
}

// Uploads the contents that none of the parents has.
function upload(all: readonly Body[], parents: readonly string[]): void {
  const old = new Set(parents.flatMap((one) => files(one)).map(({ sha }) => sha));
  for (const sha of new Set(all.map(({ sha: id }) => String(id)))) {
    if (!old.has(sha)) {
      const content = execFileSync('git', ['cat-file', 'blob', sha]).toString(encoding);
      ask('POST', 'blobs', { content, encoding });
    }
  }
}

/**
 * Commits what is staged, or the merge that has begun. GitHub makes the commit for our app and signs
 * it, so there is no key of ours. It refuses if somebody has pushed in the meantime: the release of
 * that push then takes these changes along.
 *
 * @param branch - Where the commit goes.
 * @param title - The first line of the message.
 * @param other - The commit that was merged, if any.
 * @returns The id of the commit.
 */
export function commit(branch: string, title: string, other?: string): string {
  execFileSync('git', ['add', '--all']);
  const head = read('git', 'rev-parse', 'HEAD').trim();
  const parents = other === undefined ? [head] : [head, other];
  const wanted = read('git', 'write-tree').trim();
  const all = files(wanted);
  upload(all, parents);
  const tree = idof(ask('POST', 'trees', { tree: all }));
  if (tree !== wanted) {
    throw new Error(`GitHub has other files than we: ${tree} is not ${wanted}`);
  }
  const { BOT: author = '' } = process.env;
  const made = ask('POST', 'commits', {
    message: `${title}\n\nSigned-off-by: ${author}`,
    tree,
    parents,
  });
  if (field(field(made, 'verification'), 'verified') !== true) {
    throw new Error(
      `GitHub did not sign the commit: ${JSON.stringify(field(made, 'verification'))}`,
    );
  }
  const sha = idof(made);
  ask('PATCH', `refs/heads/${branch}`, { sha, force: false });
  return sha;
}
