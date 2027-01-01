import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { released, root } from '#scripts/workspace';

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

/**
 * Describes a version of all packages together, from their changelogs. Each change is there once,
 * with the packages that it is about.
 *
 * @param version - The version.
 * @returns The text, in Markdown.
 */
export function notes(version: string): string {
  const logs = released().flatMap(({ name, folder }) => {
    const file = path.join(root, 'packages', folder, 'CHANGELOG.md');
    return existsSync(file)
      ? [{ name, text: between(readFileSync(file, 'utf8'), `\n## ${version}\n`, '\n## ') }]
      : [];
  });
  return Object.entries(kinds)
    .flatMap(([kind, title]) => {
      const found = new Map<string, string[]>();
      for (const { name, text } of logs) {
        const part = between(text, `### ${kind} Changes\n`, '\n### ');
        for (const one of part.split(/\n(?=- )/u).map((item) => item.trim())) {
          if (one !== '' && !one.startsWith('- Updated dependencies')) {
            found.set(one, [...(found.get(one) ?? []), name]);
          }
        }
      }
      const entries = [...found].map(([text, packages]) => entry(text, packages));
      return entries.length > 0 ? [`## ${title}\n\n${entries.join('\n')}`] : [];
    })
    .join('\n\n');
}
