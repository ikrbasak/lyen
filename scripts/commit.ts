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

// Makes the commit. It is on no branch yet.
function make(title: string, parents: readonly string[]): string {
  const wanted = read('git', 'write-tree').trim();
  const all = files(wanted);
  upload(all, parents);
  const tree = idof(ask('POST', 'trees', { tree: all }));
  if (tree !== wanted) {
    throw new Error(`GitHub has other files: ${tree} is not ${wanted}`);
  }
  const { BOT: author = '' } = process.env;
  const message = `${title}\n\nSigned-off-by: ${author}`;
  const made = ask('POST', 'commits', { message, tree, parents });
  const proof = field(made, 'verification');
  if (field(proof, 'verified') !== true) {
    throw new Error(`GitHub did not sign the commit: ${JSON.stringify(proof)}`);
  }
  return idof(made);
}

function head(): string {
  execFileSync('git', ['add', '--all']);
  return read('git', 'rev-parse', 'HEAD').trim();
}

/**
 * Commits all changes. GitHub makes the commit for the GitHub App and signs it, so no key is needed.
 * It refuses if somebody has pushed in the meantime.
 *
 * @param branch - Where the commit goes.
 * @param title - The first line of the message.
 * @returns The id of the commit, or `undefined` if the branch has moved.
 */
export function commit(branch: string, title: string): string | undefined {
  const base = head();
  const sha = make(title, [base]);
  try {
    ask('PATCH', `refs/heads/${branch}`, { sha, force: false });
  } catch (error) {
    if (idof(field(ask('GET', `ref/heads/${branch}`), 'object')) === base) {
      throw error;
    }
    return undefined;
  }
  return sha;
}

/**
 * Commits the merge that has begun to a new branch, so that it can be checked first.
 *
 * @param branch - The new branch. One that an earlier try has left is replaced.
 * @param title - The first line of the message.
 * @param other - The commit that was merged.
 * @returns The id of the commit.
 */
export function propose(branch: string, title: string, other: string): string {
  const sha = make(title, [head(), other]);
  const ref = `refs/heads/${branch}`;
  // GitHub gives a list of all that begin with the name.
  const left = JSON.stringify(ask('GET', `matching-refs/heads/${branch}`)).includes(`"${ref}"`);
  if (left) {
    ask('PATCH', ref, { sha, force: true });
  } else {
    ask('POST', 'refs', { ref, sha });
  }
  return sha;
}
