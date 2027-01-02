import type { PastContent } from '#src/service/archive';

// A longer text is most likely a file, which has no place in a history.
const cfg = { longest: 20_000 } as const;

export type Clean = (text: string) => string;

// Some databases refuse these signs.
export function plain(text: string): string {
  return text.toWellFormed().replaceAll('\0', '');
}

function shorter(text: string): string {
  return text.length > cfg.longest
    ? `${text.slice(0, cfg.longest)}… (${text.length} characters)`
    : text;
}

function isbuffer(value: unknown): value is { readonly data: readonly unknown[] } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'Buffer' &&
    'data' in value &&
    Array.isArray(value.data)
  );
}

/**
 * Turns a value into plain data to keep. Long texts are cut, and bytes are only counted.
 *
 * @param value - Anything.
 * @param clean - Changes every text in it.
 * @returns The data, or `undefined` if it cannot be kept.
 */
export function tidy(value: unknown, clean: Clean): unknown {
  try {
    const text: string | undefined = JSON.stringify(value, (_key, item: unknown) => {
      if (typeof item === 'string') {
        return shorter(plain(clean(item)));
      }
      if (item instanceof Uint8Array || isbuffer(item)) {
        return `(${item instanceof Uint8Array ? item.length : item.data.length} bytes)`;
      }
      return typeof item === 'bigint' ? String(item) : item;
    });
    return text === undefined ? undefined : JSON.parse(text);
  } catch {
    // Something that refers to itself, or a `clean` that fails. A text that is not clean must not be kept.
    return undefined;
  }
}

/** Makes what a run got or returned fit to be kept. */
export type Filter = {
  /** Leaves out what must not or cannot be kept. */
  readonly content: (values: PastContent) => PastContent;
  readonly error: (text: string) => string;
};

export function filter(clean: Clean | undefined): Filter {
  function kept(value: unknown): unknown {
    return clean && value !== undefined ? tidy(value, clean) : undefined;
  }
  const res: Filter = {
    content: ({ input, question, data }) => {
      const all = { input: kept(input), question: kept(question), data: kept(data) };
      return {
        ...(all.input !== undefined && { input: all.input }),
        ...(all.question !== undefined && { question: all.question }),
        ...(all.data !== undefined && { data: all.data }),
      };
    },
    error: (text) => {
      const own = tidy(text, clean ?? plain);
      return typeof own === 'string' ? own : 'The error could not be cleaned';
    },
  };
  return res;
}

// The messages of an agent are in its steps.
export function brief(kind: string, data: unknown): unknown {
  return kind === 'agent' && typeof data === 'object' && data !== null
    ? { ...data, messages: undefined }
    : data;
}
