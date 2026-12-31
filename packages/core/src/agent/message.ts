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
  /** Data that the provider of a model that made the file needs back, unread by Lyen. */
  readonly meta?: unknown;
};

/** A model asking for a tool to run. */
export type CallBlock = {
  readonly type: 'call';
  readonly id: string;
  /** The key the tool is registered under. */
  readonly name: string;
  readonly input: unknown;
  /** The provider that runs it. Without it, Lyen does. */
  readonly by?: string;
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
  /** Pictures and other files that the model sees next to `data`. */
  readonly files?: readonly FileBlock[];
  readonly failed: boolean;
};

/** What a tool that the provider of a model ran returned. It is part of the model's message. */
export type HostedResult = ResultBlock & {
  /** The provider that ran it, the only one that can read it back. */
  readonly by: string;
  /** Whether a guard changed it. Its provider then does not get the call and the result back. */
  readonly edited?: true;
  readonly meta?: unknown;
};

/** A page or document that a model used for its answer. Models do not get it back. */
export type SourceBlock = {
  readonly type: 'source';
  readonly id: string;
  readonly title?: string;
  /** The address, if it is a page. */
  readonly url?: string;
  /** The media type, if it is a document. */
  readonly media?: string;
  /** The file name, if it is a document. */
  readonly name?: string;
  /** Whether the text refers to it. Without it, the model may have only seen it. */
  readonly cited?: true;
  readonly meta?: unknown;
};

/** What a model can put in an assistant message. */
export type Block = TextBlock | ReasoningBlock | CallBlock | HostedResult | SourceBlock | FileBlock;

/** Who wrote a message in a conversation of several people. */
export type Author = {
  /** What the platform calls the person. A name can be chosen freely, an id cannot. */
  readonly id: string;
  readonly name?: string;
};

/** One message of a conversation, as plain data. */
export type Message =
  | { readonly role: 'system'; readonly content: string }
  | {
      readonly role: 'user';
      readonly content: string | readonly (TextBlock | FileBlock)[];
      /**
       * Who wrote it, if it was not a person: the judge of a goal, a tool that ran in the
       * background, or a guard that asked for another answer.
       */
      readonly from?: 'goal' | 'task' | 'guard';
      /** The id it was said with, if it came through `app.say`. Models do not get it. */
      readonly id?: string;
      /**
       * The person who wrote it, if there are several. The model gets such a message as JSON with
       * `from` and `text`, so nobody can write a text that looks like one of someone else.
       */
      readonly author?: Author;
    }
  | { readonly role: 'assistant'; readonly content: readonly Block[] }
  | { readonly role: 'tool'; readonly content: readonly ResultBlock[] };

export function textof(message: Message): string {
  if (typeof message.content === 'string') {
    return message.content;
  }
  return message.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
}

// A message as a model reads it. Its id is left out: it differs each time, so with it no provider or
// cache would see the same request twice.
export function plain(message: Message): Message {
  if (message.role !== 'user' || (message.id === undefined && message.author === undefined)) {
    return message;
  }
  const { id: _id, author: from, content, ...rest } = message;
  if (!from) {
    return { ...rest, content };
  }
  if (typeof content === 'string') {
    return { ...rest, content: JSON.stringify({ from, text: content }) };
  }
  const signed = content.map((block) =>
    block.type === 'text' ? { ...block, text: JSON.stringify({ from, text: block.text }) } : block,
  );
  const silent = content.every(({ type }) => type !== 'text');
  const head = { type: 'text', text: JSON.stringify({ from }) } as const;
  return { ...rest, content: silent ? [head, ...signed] : signed };
}
