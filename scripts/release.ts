// The steps of the `release` workflow. RELEASING.md describes the whole way to npm.
import { appendFileSync } from 'node:fs';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { parse } from '#scripts/channel';
import { commit, propose } from '#scripts/commit';
import { announce, author } from '#scripts/github';
import { merge } from '#scripts/merge';
import { approval, known, promote } from '#scripts/registry';
import { bump } from '#scripts/version';
import { read } from '#scripts/workspace';

const {
  GITHUB_ACTIONS: actions,
  GITHUB_OUTPUT: output,
  GITHUB_REF_NAME: branch = '',
} = process.env;

// Writes the next version and commits it, unless there is nothing new.
async function version(name: string | undefined): Promise<void> {
  const next = bump(parse(name));
  if (next === undefined) {
    console.log('::notice::Nothing to release. `pnpm changeset` describes what is new');
    return;
  }
  await known();
  console.log(next);
  if (actions !== undefined && output !== undefined) {
    const sha = await commit(branch, `chore: release ${next}`);
    if (sha === undefined) {
      console.log(`::notice::${branch} has moved. The run of the newer push releases this too`);
      return;
    }
    appendFileSync(output, `version=${next}\ncommit=${sha}\n`);
  }
}

// Brings one branch into another, which has to be checked out.
async function bring(from: string, to: string): Promise<void> {
  if (merge(from, to) && output !== undefined) {
    const other = read('git', 'rev-parse', from).trim();
    const name = from.replace('origin/', '');
    const sha = await propose(`merge/${name}-into-${to}`, `chore: merge ${name} into ${to}`, other);
    appendFileSync(output, `commit=${sha}\n`);
  }
}

const { positionals } = parseArgs({ allowPositionals: true });
const [task, name, value, kind] = positionals;
if (task === 'version') {
  await version(name);
} else if (task === 'merge' && name !== undefined && value !== undefined) {
  await bring(name, value);
} else if (task === 'wait' && name !== undefined) {
  await approval(name);
} else if (task === 'promote' && value !== undefined) {
  await promote(parse(name), value);
} else if (task === 'author') {
  console.log(`BOT=${await author()}`);
} else if (task === 'announce' && name !== undefined && value !== undefined) {
  await announce(name, value, `--${kind ?? 'prerelease'}`);
} else {
  throw new Error(
    'Use: version <channel>, merge <from> <to>, wait <version>, promote <channel> <version>, author, announce <version> <commit> latest|prerelease',
  );
}
