import type { Choice, View, Words } from '#src/bridge/options';
import type { Desk } from '#src/bridge/desk';
import { isdata, text } from '#src/data';

const cfg = { most: 12_000, space: 2, hex: 16, digits: 4 } as const;

/** A {@link View} with all that is needed to take an answer. */
export type Sight = {
  readonly text: string;
  readonly choices: readonly Choice[];
};

// Data in a block of code. Letters that are not visible, that turn the direction of the text or
// that end the block are written as JSON escapes, so that a person sees what is really there.
function shown(data: unknown): string {
  const json = JSON.stringify(data, undefined, cfg.space) ?? '';
  const safe = json.replaceAll(
    /[`\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/gu,
    (sign) => `\\u${(sign.codePointAt(0) ?? 0).toString(cfg.hex).padStart(cfg.digits, '0')}`,
  );
  const more = safe.length - cfg.most;
  const note = `\n**${more} more letters are not shown.**`;
  return `\`\`\`json\n${safe.slice(0, cfg.most)}\n\`\`\`${more > 0 ? note : ''}`;
}

export function isapproval(question: unknown): boolean {
  return isdata(question) && question.type === 'approval';
}

function approval(question: unknown, words: Words): View {
  const name = text(question, 'name');
  const about = text(question, 'description');
  const input = isdata(question) ? question.input : undefined;
  return { text: `**${name}** ${words.approve}\n${about}\n\n${shown(input)}` };
}

function plain(question: unknown): View {
  const said = typeof question === 'string' ? question : text(question, 'text');
  const options: unknown = isdata(question) ? question.choices : undefined;
  const names = Array.isArray(options)
    ? options.filter((item): item is string => typeof item === 'string')
    : [];
  return {
    text: said === '' ? shown(question) : said,
    choices: names.map((label) => ({ label, value: label })),
  };
}

// How a question looks. An approval always has buttons, because a message is never one.
export function sight({ ask, words }: Pick<Desk, 'ask' | 'words'>, question: unknown): Sight {
  const gate = isapproval(question);
  const view = ask?.(question) ?? (gate ? approval(question, words) : plain(question));
  const { choices = [] } = view;
  if (choices.length > 0) {
    return { text: view.text, choices };
  }
  return gate
    ? {
        text: view.text,
        choices: [
          { label: words.yes, value: true, style: 'good' },
          { label: words.no, value: false, style: 'bad' },
        ],
      }
    : { text: view.text, choices };
}
