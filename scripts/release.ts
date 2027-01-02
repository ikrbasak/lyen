// Writes the next version of all packages with its changelogs, for the workflow `release`.
// `node scripts/release.ts beta` or `latest` finds the version, and does nothing if there is nothing
// new. `node scripts/release.ts beta 0.3.0-beta.1` writes that one again. RELEASING.md has the rest.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { notes } from '#scripts/notes';
import { lines, packages, root, run } from '#scripts/workspace';

const {
  GITHUB_OUTPUT: output,
  GITHUB_REPOSITORY: repo,
  GITHUB_REF_NAME: branch,
  GITHUB_SHA: head,
  BOT: bot = '',
} = process.env;
const [channel, exact] = parseArgs({ allowPositionals: true }).positionals;
if (channel !== 'beta' && channel !== 'latest') {
  throw new Error('Name a channel: beta or latest');
}

// The changesets that no beta has had yet. A stable version takes, and deletes, all of them.
function fresh(): readonly string[] {
  const all = readdirSync(path.join(root, '.changeset')).filter(
    (file) => file.endsWith('.md') && file !== 'README.md',
  );
  const [last] = lines('git', 'tag', '--list', 'v*-beta.*', '--sort=-version:refname');
  if (channel === 'latest' || exact !== undefined || last === undefined) {
    return all;
  }
  const old = lines('git', 'ls-tree', '-r', '--name-only', last, '.changeset/');
  return all.filter((file) => !old.some((one) => path.basename(one) === file));
}

// The version that Changesets has written becomes a beta. Only its tag is saved in Git, so the
// branches never differ in versions or changelogs.
function beta(stable: string): string {
  const used = lines('git', 'tag', '--list', `v${stable}-beta.*`).map((tag) =>
    Number(tag.split('.').at(-1)),
  );
  const version = exact ?? `${stable}-beta.${Math.max(-1, ...used) + 1}`;
  for (const name of packages) {
    for (const [file, line] of [
      ['package.json', '"version": "?"'],
      ['CHANGELOG.md', '\n## ?\n'],
    ] as const) {
      const full = path.join(root, 'packages', name, file);
      const text = existsSync(full) ? readFileSync(full, 'utf8') : '';
      if (text !== '') {
        writeFileSync(full, text.replace(line.replace('?', stable), line.replace('?', version)));
      }
    }
  }
  return version;
}

// `D` gives the files that were deleted, and `d` all others that differ from the last commit.
function changed(kind: 'D' | 'd'): readonly string[] {
  return lines('git', 'diff', '--name-only', `--diff-filter=${kind}`, 'HEAD');
}

// GitHub makes the commit for the GitHub App and signs it, so no key is needed. It refuses if
// somebody has pushed in the meantime.
function commit(version: string): string {
  const input = {
    branch: { repositoryNameWithOwner: repo, branchName: branch },
    expectedHeadOid: head,
    message: {
      headline: `chore: release ${version}`,
      body: `Signed-off-by: ${bot} <${bot}@users.noreply.github.com>`,
    },
    fileChanges: {
      additions: changed('d').map((file) => ({
        path: file,
        contents: readFileSync(path.join(root, file)).toString('base64'),
      })),
      deletions: changed('D').map((file) => ({ path: file })),
    },
  };
  const query =
    'mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }';
  const args = ['api', 'graphql', '--input', '-', '--jq', '.data.createCommitOnBranch.commit.oid'];
  return execFileSync('gh', args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'inherit'],
    input: JSON.stringify({ query, variables: { input } }),
  }).trim();
}

function main(): void {
  if (fresh().length === 0) {
    console.log('::notice::Nothing to release. `pnpm changeset` describes what is new');
    return;
  }
  run('pnpm', 'changeset', 'version');
  const text = readFileSync(path.join(root, 'packages/core/package.json'), 'utf8');
  const stable = /"version": "(?<version>[^"]+)"/u.exec(text)?.groups?.version ?? '';
  const version = channel === 'beta' ? beta(stable) : stable;
  run('pnpm', 'format');
  console.log(`${version}\n\n${notes(version)}`);
  if (output === undefined || exact !== undefined) {
    return;
  }
  const sha = channel === 'beta' ? head : commit(version);
  const end = crypto.randomUUID();
  appendFileSync(
    output,
    `version=${version}\ncommit=${sha}\nnotes<<${end}\n${notes(version)}\n${end}\n`,
  );
}

main();
