import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { again } from '#scripts/again';
import { github } from '#scripts/github';
import { field, read } from '#scripts/workspace';

type Body = Readonly<Record<string, unknown>>;

const encoding = 'base64';

async function ask(method: string, url: string, body?: Body): Promise<unknown> {
  const args = ['api', '--method', method, `repos/{owner}/{repo}/git/${url}`];
  const text = await (body === undefined
    ? github(args)
    : github([...args, '--input', '-'], JSON.stringify(body)));
  return JSON.parse(text);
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
async function upload(all: readonly Body[], parents: readonly string[]): Promise<void> {
  const old = new Set(parents.flatMap((one) => files(one)).map(({ sha }) => sha));
  for (const sha of new Set(all.map(({ sha: id }) => String(id)))) {
    if (!old.has(sha)) {
      const content = execFileSync('git', ['cat-file', 'blob', sha]).toString(encoding);
      await ask('POST', 'blobs', { content, encoding });
    }
  }
}

// Makes the commit. It is on no branch yet.
async function make(title: string, parents: readonly string[]): Promise<string> {
  const wanted = read('git', 'write-tree').trim();
  const all = files(wanted);
  await upload(all, parents);
  const tree = idof(await ask('POST', 'trees', { tree: all }));
  if (tree !== wanted) {
    throw new Error(`GitHub has other files: ${tree} is not ${wanted}`);
  }
  const { BOT: author = '' } = process.env;
  const message = `${title}\n\nSigned-off-by: ${author}`;
  const made = await ask('POST', 'commits', { message, tree, parents });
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
export async function commit(branch: string, title: string): Promise<string | undefined> {
  const base = head();
  const sha = await make(title, [base]);
  try {
    await ask('PATCH', `refs/heads/${branch}`, { sha, force: false });
  } catch (error) {
    if (idof(field(await ask('GET', `ref/heads/${branch}`), 'object')) === base) {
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
export async function propose(branch: string, title: string, other: string): Promise<string> {
  const sha = await make(title, [head(), other]);
  const ref = `refs/heads/${branch}`;
  // It may be there although GitHub answered with an error, so each try looks first.
  await again(`The branch ${branch}`, async () => {
    // GitHub gives a list of all that begin with the name.
    const found = JSON.stringify(await ask('GET', `matching-refs/heads/${branch}`));
    await (found.includes(`"${ref}"`)
      ? ask('PATCH', ref, { sha, force: true })
      : ask('POST', 'refs', { ref, sha }));
  });
  return sha;
}
