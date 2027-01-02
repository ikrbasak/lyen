import type { Data } from '#src/data';
import type { Button, Post } from '#src/platform';

// Teams shows six buttons of a set, and hides the others.
const cfg = {
  row: 6,
  info: /^```[^\n]*\n?|\n?```$/gu,
  block: /(?<block>^```[^]*?^```)/gmu,
} as const;

const styles = { good: 'positive', bad: 'destructive' } as const;

// Markdown without what would load an address, because a model wrote it.
export function calm(source: string): string {
  return source
    .replaceAll('![', '!\u200B[')
    .replaceAll(/<(?=\s*(?:img|video|audio|at\b))/giu, '<\u200B');
}

// Text of a card takes no code, so a block of it becomes plain letters of the same width. That also
// shows the input of an approval as it is: nothing in it can turn into a link.
function textsof(source: string): readonly Data[] {
  return source
    .split(cfg.block)
    .filter((piece) => piece.trim() !== '')
    .map((piece) =>
      piece.startsWith('```')
        ? {
            type: 'RichTextBlock',
            inlines: [
              { type: 'TextRun', text: piece.replaceAll(cfg.info, ''), fontType: 'Monospace' },
            ],
          }
        : { type: 'TextBlock', text: calm(piece.trim()), wrap: true },
    );
}

function actionof({ label, value, style }: Button): Data {
  return {
    type: 'Action.Execute',
    title: label,
    verb: 'answer',
    data: { value },
    ...(style && { style: styles[style] }),
  };
}

// A message of Teams cannot have buttons itself, so they come in a card.
// https://learn.microsoft.com/microsoftteams/platform/task-modules-and-cards/cards/cards-actions
export function card({ text, buttons = [] }: Post): Data {
  const rows = Array.from({ length: Math.ceil(buttons.length / cfg.row) }, (_row, at) => ({
    type: 'ActionSet',
    actions: buttons.slice(at * cfg.row, (at + 1) * cfg.row).map((button) => actionof(button)),
  }));
  return {
    contentType: 'application/vnd.microsoft.card.adaptive',
    content: { type: 'AdaptiveCard', version: '1.4', body: [...textsof(text), ...rows] },
  };
}
