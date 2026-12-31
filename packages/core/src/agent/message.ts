/** Text in a message. */
export type TextBlock = {
  readonly type: 'text';
  readonly text: string;
  /** Data that the model's provider needs back, unread by Lyen. */
  readonly meta?: unknown;
};

/** What a model thought before it answered. */
export type ReasoningBlock = {
  readonly type: 'reasoning';
  readonly text: string;
  readonly meta?: unknown;
};

/** A file or image in a message. `data` is a URL or base64 text. */
export type FileBlock = {
  readonly type: 'file';
  readonly data: string;
  /** The media type, such as `image/png`. */
  readonly media: string;
  readonly name?: string;
};

/** A model asking for a tool to run. */
export type CallBlock = {
  readonly type: 'call';
  readonly id: string;
  /** The key the tool is registered under. */
  readonly name: string;
  readonly input: unknown;
  readonly meta?: unknown;
};

/** The outcome of a tool call. */
export type ResultBlock = {
  readonly type: 'result';
  /** The id of the call this answers. */
  readonly id: string;
  readonly name: string;
  /** What the tool returned, or the error text if it failed. */
  readonly data: unknown;
  readonly failed: boolean;
};

/** One message of a conversation, as plain data. */
export type Message =
  | { readonly role: 'system'; readonly content: string }
  | {
      readonly role: 'user';
      readonly content: string | readonly (TextBlock | FileBlock)[];
      /** Who wrote it, if it was not a person: the judge of a goal, or a tool that ran in the background. */
      readonly from?: 'goal' | 'task';
    }
  | {
      readonly role: 'assistant';
      readonly content: readonly (TextBlock | ReasoningBlock | CallBlock)[];
    }
  | { readonly role: 'tool'; readonly content: readonly ResultBlock[] };

/** What a model can put in an assistant message. */
export type Block = TextBlock | ReasoningBlock | CallBlock;

export function textof(message: Message): string {
  if (typeof message.content === 'string') {
    return message.content;
  }
  return message.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
}
