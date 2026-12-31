import type { App, Event, Logger, Schema, Stream, Tools } from '@lyen/core';
import type { Hints } from '#src/options';
import type { AskOptions, Offered } from '#src/serve/options';

export type Bag = Readonly<Record<string, unknown>>;

/** What a server needs to know of a tool. */
export type Unit = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly input: Schema;
  show?(data: unknown): unknown;
};

type Running = {
  readonly id?: string;
  readonly signal?: AbortSignal;
  readonly context: Bag;
};

/** An app whose tools are looked up by name. */
export type Runner = {
  readonly run: (name: string, input: unknown, opts: Running) => Promise<unknown>;
  readonly stream: (name: string, input: unknown, opts: Running) => Stream<unknown>;
  readonly resume: (name: string, id: string, answer: unknown, opts: Running) => Promise<unknown>;
} & Pick<App<Tools<never>>, 'runs'>;

export type LooseOptions = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly version?: string;
  readonly instructions?: string;
  readonly log: Logger;
  readonly tools?: Readonly<Record<string, Unit>>;
  readonly resources?: Readonly<Record<string, Offered<Unit>>>;
  readonly prompts?: Readonly<Record<string, Unit>>;
  readonly hints?: Readonly<Record<string, Hints | undefined>>;
  readonly ask?: AskOptions<string>;
  readonly hosts?: readonly string[];
  readonly origins?: readonly string[];
  readonly explain?: (error: unknown) => string | undefined;
  readonly progress?: (event: Event) => string | undefined;
};

/** Whom a request is answered for. */
export type Visit = {
  readonly context: Bag;
  readonly caller: string;
};

/** One server and one request, or one program that stays connected. */
export type Desk = { readonly app: Runner; readonly opts: LooseOptions } & Visit;

export function isbag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
