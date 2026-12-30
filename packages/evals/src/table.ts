import type { Report } from '#src/evaluate';

const cfg = { width: 40, digits: 2 } as const;

function short(value: unknown): string {
  const text = typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
  const line = text.replaceAll(/\s+/gu, ' ').replaceAll('|', String.raw`\|`);
  return line.length > cfg.width ? `${line.slice(0, cfg.width - 1)}…` : line;
}

/**
 * Writes a report as a Markdown table, for a terminal or a pull request.
 *
 * @param report - From `evaluate`.
 * @returns One line per run, the averages, and what went wrong.
 *
 * @example
 * ```ts
 * console.log(table(report));
 * ```
 */
export function table(report: Report): string {
  const ids = report.scorers.map(({ id }) => id);
  const lines = [
    ['input', ...report.scorers.map(({ name }) => name)],
    ['---', ...ids.map(() => '---:')],
    ...report.rows.map((row) => [
      short(
        typeof row.case === 'object' && row.case !== null && 'input' in row.case
          ? row.case.input
          : row.case,
      ),
      ...ids.map((id) => (row.scores[id]?.score ?? 0).toFixed(cfg.digits)),
    ]),
    ['**average**', ...ids.map((id) => `**${(report.scores[id] ?? 0).toFixed(cfg.digits)}**`)],
  ];
  const text = lines.map((cells) => `| ${cells.join(' | ')} |`).join('\n');
  const verdict = report.passed ? 'passed' : 'failed';
  const problems = report.problems.map((problem) => `- ${problem}`);
  return [
    `${report.name}: ${verdict}`,
    '',
    text,
    ...(problems.length > 0 ? ['', ...problems] : []),
  ].join('\n');
}
