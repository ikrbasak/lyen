import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { field, released, root } from '#scripts/workspace';

const cfg = { config: '.changeset/config.json', heading: /^## (?<version>\S+)$/gmu } as const;

const kinds = { Major: 'Breaking changes', Minor: 'New', Patch: 'Fixes' } as const;

function between(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  return from === -1 ? '' : text.slice(from + start.length, to === -1 ? undefined : to);
}

// The links come first in a changelog, but here people look for what has changed.
function entry(text: string, packages: readonly string[]): string {
  const { links = '', words = text } =
    /^- (?:(?<links>\[.*?\]\(\S+\)) - )?(?<words>.*)$/su.exec(text)?.groups ?? {};
  const [first = '', ...rest] = words.trimEnd().split('\n');
  const names = packages.map((name) => `\`${name.replace('@lyen/', '')}\``).join(', ');
  return [`- ${names}: ${first}${links === '' ? '' : ` (${links})`}`, ...rest].join('\n');
}

// A link to all commits since the version before it.
function compare(version: string, log: string): readonly string[] {
  const all = [...log.matchAll(cfg.heading)].map(({ groups }) => groups?.version);
  const before = all[all.indexOf(version) + 1];
  const config: unknown = JSON.parse(readFileSync(path.join(root, cfg.config), 'utf8'));
  const repo = field(field(field(config, 'changelog'), '1'), 'repo');
  return before === undefined
    ? []
    : [`**Full changelog:** https://github.com/${String(repo)}/compare/v${before}...v${version}`];
}

/**
 * Describes a version of all packages together, from the changelogs. Each change is there once,
 * with the packages that it is about.
 *
 * @param version - The version.
 * @returns The text, in Markdown.
 */
export function notes(version: string): string {
  const logs = released().flatMap(({ name, folder }) => {
    const file = path.join(root, 'packages', folder, 'CHANGELOG.md');
    return existsSync(file) ? [{ name, whole: readFileSync(file, 'utf8') }] : [];
  });
  const parts = logs.map(({ name, whole }) => ({
    name,
    text: between(whole, `\n## ${version}\n`, '\n## '),
  }));
  // A package that was added later does not have all versions.
  const core = logs.find(({ name }) => name === '@lyen/core')?.whole ?? '';
  const changes = Object.entries(kinds).flatMap(([kind, title]) => {
    const found = new Map<string, string[]>();
    for (const { name, text } of parts) {
      const part = between(text, `### ${kind} Changes\n`, '\n### ');
      for (const one of part.split(/\n(?=- )/u).map((item) => item.trim())) {
        if (one !== '' && !one.startsWith('- Updated dependencies')) {
          found.set(one, [...(found.get(one) ?? []), name]);
        }
      }
    }
    const entries = [...found].map(([text, packages]) => entry(text, packages));
    return entries.length > 0 ? [`## ${title}\n\n${entries.join('\n')}`] : [];
  });
  return [...changes, ...compare(version, core)].join('\n\n');
}
