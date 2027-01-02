import { readFileSync } from 'node:fs';
import path from 'node:path';
import { known } from '#scripts/types';

const file = path.resolve('snippets/home.md');

function safe(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// The client that the page is about has the accent, in `needs` and where the tool uses it.
function color(word: string, before: string, after: string): string {
  if (word === "'db'" || (word === 'db' && before.endsWith('.'))) {
    return `<mark>${word}</mark>`;
  }
  if (word.startsWith("'")) {
    return `<q>${safe(word)}</q>`;
  }
  if (word === 'const' || word === 'async') {
    return `<i>${word}</i>`;
  }
  return after.startsWith('(') || word === 'run' ? `<b>${word}</b>` : safe(word);
}

const button =
  '<button type="button" aria-pressed="true" aria-label="Pass db to start"><span>db</span></button>';

/**
 * Writes the code of the first page, with the types that the compiler found.
 *
 * @returns HTML for the inside of two `<code>`: the tool, and the app that it is a part of.
 */
export function socket(): { readonly tool: string; readonly app: string } {
  const blocks = [...readFileSync(file, 'utf8').matchAll(/^```ts\n(?<code>[\s\S]*?)\n```$/gmu)];
  const code = blocks.at(-1)?.groups?.code ?? '';
  const names = known()[code] ?? [];
  const lines = code.split('\n').map((line, row) => {
    const html = [...line.matchAll(/'[^']*'|\w+|[^\w']+/gu)]
      .map(({ 0: word, index }) => {
        const shown = color(word, line.slice(0, index), line.slice(index + word.length));
        const type = names.find(([at, column]) => at === row && column === index)?.at(-1);
        return typeof type === 'string' ? `<span data-type="${safe(type)}">${shown}</span>` : shown;
      })
      .join('');
    // What `start` gets can be taken away. It shows no type, because a click is for that.
    return line.startsWith('  deps: {') ? `  <span class="deps">deps: { ${button} }</span>,` : html;
  });
  // The tool ends at the first empty line.
  const end = lines.indexOf('');
  return { tool: lines.slice(0, end).join('\n'), app: lines.slice(end + 1).join('\n') };
}
