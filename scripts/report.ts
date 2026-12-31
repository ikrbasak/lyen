// Writes one table about the tests of all packages, from what they printed in the last run.
import { appendFileSync, globSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { stripVTControlCharacters } from 'node:util';

const root = path.join(import.meta.dirname, '..');
const cfg = { hash: 16 } as const;

// Turbo adds a hash to the name of each file, and keeps those of earlier runs.
function read(folder: string, task: string): string {
  const name = `turbo-lyen-${path.basename(folder)}-${task}-${'[0-9a-f]'.repeat(cfg.hash)}.log`;
  const [log] = globSync(path.join(root, '.turbo', 'task-logs', name))
    .map((file) => ({ file, time: statSync(file).mtimeMs }))
    .toSorted((left, right) => right.time - left.time);
  return log ? stripVTControlCharacters(readFileSync(log.file, 'utf8')) : '';
}

// The last one counts, because the ones before it show the progress.
function last(log: string, pattern: RegExp): string | undefined {
  return [...log.matchAll(pattern)].at(-1)?.groups?.text;
}

function result(log: string): string {
  const text = last(log, /^ *Tests +(?<text>.*\(\d+\))/gmu);
  if (text === undefined) {
    return '⚠️ not run';
  }
  return `${text.includes('failed') ? '❌' : '✅'} ${text.replaceAll('|', '·')}`;
}

function failures(log: string): readonly string[] {
  const all = log.matchAll(/^ *FAIL +(?<test>.+)$/gmu);
  return [...new Set([...all].map(({ groups }) => groups?.test?.trim() ?? ''))];
}

const rows = globSync('{packages,tooling}/*/vitest.config.ts', { cwd: root })
  .toSorted()
  .map((file) => {
    const folder = path.dirname(file);
    const [tests, types] = [read(folder, 'test'), read(folder, 'test-types')];
    const typed = globSync(path.join(root, folder, 'test/**/*.test-d.ts')).length > 0;
    const time = last(tests, /^ *Duration +(?<text>\S+)/gmu) ?? '';
    const cells = [`\`${folder}\``, result(tests), typed ? result(types) : '', time];
    const failed = [...failures(tests), ...failures(types)].map(
      (test) => `- \`${folder}\`: ${test}`,
    );
    return { line: `| ${cells.join(' | ')} |`, failed };
  });
const failed = rows.flatMap((row) => row.failed);
const text = [
  '## Tests',
  '',
  '| Package | Tests | Type tests | Time |',
  '| --- | --- | --- | --- |',
  ...rows.map(({ line }) => line),
  ...(failed.length > 0 ? ['', '### Failed', '', ...failed] : []),
  '',
].join('\n');
const { GITHUB_STEP_SUMMARY: summary } = process.env;
if (summary === undefined) {
  console.log(text);
} else {
  appendFileSync(summary, text);
}
