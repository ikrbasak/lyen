/** A piece of what a program writes while it runs. */
export type Piece = {
  /** Whether it is normal output or came over the channel for errors. */
  readonly from: 'out' | 'err';
  readonly text: string;
};

/** How a program may run. */
export type RunOptions = {
  /** Stops the program. `run` then rejects with the reason of the signal. */
  readonly signal?: AbortSignal | undefined;
  /** Milliseconds after which the program is stopped. One minute by default. */
  readonly timeout?: number | undefined;
  /** How many bytes it may write before it is stopped. One million by default. */
  readonly max?: number | undefined;
  /** Gets the output while the program runs. */
  readonly output?: ((piece: Piece) => void) | undefined;
};

/** How a program ended. */
export type Exit = {
  /** 0 if all went well, 127 if there is no such program, 128 and more if a signal ended it. */
  readonly code: number;
  readonly out: string;
  readonly err: string;
  /** Why it was stopped, if it did not end by itself: it took too long, or wrote too much. */
  readonly stopped?: 'time' | 'output';
};

/** Which part of a file to read. */
export type ReadOptions = {
  /** The byte to start at. 0 by default. */
  readonly from?: number | undefined;
  /** How many bytes to read at most. Without it, a file of more than ten million bytes is an error. */
  readonly size?: number | undefined;
  readonly signal?: AbortSignal | undefined;
};

/** What was read from a file. */
export type Content = {
  readonly data: Uint8Array;
  /** How many bytes the whole file has. */
  readonly size: number;
};

/** What to list. */
export type ListOptions = {
  /** Also lists what is in the folders below. Links are never followed. */
  readonly deep?: boolean | undefined;
  /** Names of files and folders to leave out, with all that is in them. */
  readonly skip?: readonly string[] | undefined;
  /** How many to list at most. 10,000 by default. */
  readonly max?: number | undefined;
  readonly signal?: AbortSignal | undefined;
};

/** One thing in a folder. */
export type Item = {
  /** From the work folder on, such as `src/index.ts`. */
  readonly path: string;
  readonly type: 'file' | 'folder' | 'link' | 'other';
};

/** What is in a folder. */
export type Listing = {
  /** Where the folder really is, once links are followed. `.` is the work folder. */
  readonly path: string;
  /** Sorted by path. */
  readonly items: readonly Item[];
  /** Whether there is more than was listed. */
  readonly more: boolean;
};

/**
 * A place with a work folder, where programs run and files are kept. Write one
 * yourself to use another service, and check it with {@link contract}.
 *
 * Paths start at the work folder. One that leaves it, also through a link, is a
 * `SandboxError`. A program is not held back by that: it can do whatever the
 * sandbox allows, so how safe it is depends on the backend.
 *
 * @example
 * ```ts
 * await box.write("main.py", "print(6 * 7)");
 * const { code, out } = await box.run(["python3", "main.py"], { timeout: 5000 });
 * ```
 */
export type Sandbox = {
  /** The same each time this sandbox is opened, and different for each other one. */
  readonly key: string;
  /**
   * Runs a program in the work folder, with its arguments as they are. No shell reads them, so
   * nothing in them is special. When it ends, everything it started and left running ends too,
   * except what detached itself.
   */
  run(command: readonly [string, ...string[]], opts?: RunOptions): Promise<Exit>;
  read(path: string, opts?: ReadOptions): Promise<Content>;
  /** Writes a whole file and the folders it is in. An error leaves the old file as it was. */
  write(
    path: string,
    data: string | Uint8Array,
    opts?: { readonly signal?: AbortSignal | undefined },
  ): Promise<void>;
  list(path: string, opts?: ListOptions): Promise<Listing>;
  /** Removes a file, or a folder with all that is in it. Does nothing if it is not there. */
  delete(path: string, opts?: { readonly signal?: AbortSignal | undefined }): Promise<void>;
};

/**
 * Many sandboxes that cannot see each other, each under a key of your choice.
 * The key decides how long one is used: take the id of a run, of a conversation
 * or of a customer. Never take a key from a model.
 *
 * @example
 * ```ts
 * const box = await boxes.open(session.user);
 * ```
 */
export type Sandboxes = {
  /**
   * Finds the sandbox of this key, also one that another process has started, or starts a new and
   * empty one. Call it each time instead of keeping the result, because a sandbox can end.
   */
  open(key: string, opts?: { readonly signal?: AbortSignal | undefined }): Promise<Sandbox>;
  /** Ends the sandbox of this key and removes its files. Does nothing if there is none. */
  close(key: string): Promise<void>;
};
