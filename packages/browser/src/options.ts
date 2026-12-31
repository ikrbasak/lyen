import type { Readable } from 'node:stream';
import type { Logger } from '@lyen/core';

/**
 * A browser of `playwright-core`, however it was started. Only what is needed is
 * described here, so that your app does not need the types of the DOM.
 */
export type AnyBrowser = {
  newContext(options?: never): Promise<object>;
  isConnected(): boolean;
  close(): Promise<void>;
};

type Cookie = {
  readonly name: string;
  readonly value: string;
  readonly domain: string;
  readonly path: string;
  readonly expires: number;
  readonly httpOnly: boolean;
  readonly secure: boolean;
  readonly sameSite: 'Strict' | 'Lax' | 'None';
};

/** How a session looks to pages, in the words of Playwright. */
export type Look = {
  readonly locale?: string;
  readonly timezoneId?: string;
  readonly userAgent?: string;
  readonly viewport?: { readonly width: number; readonly height: number };
  readonly colorScheme?: 'light' | 'dark' | 'no-preference';
  /** A login that was saved with `storageState` of Playwright. */
  readonly storageState?: {
    readonly cookies: readonly Cookie[];
    readonly origins: readonly {
      readonly origin: string;
      readonly localStorage: readonly { readonly name: string; readonly value: string }[];
    }[];
  };
};

/** A question that a page shows in a window of its own. */
export type DialogInfo = {
  /** The key of the session. */
  readonly key: string;
  readonly type: string;
  /** What the page says. It is text from a stranger. */
  readonly message: string;
  readonly url: string;
};

/** A file that a page sends. */
export type DownloadInfo = {
  /** The key of the session. */
  readonly key: string;
  /** What the page calls it, without folders. */
  readonly name: string;
  readonly url: string;
  readonly stream: Readable;
};

/** Limits of a browser. Each has a default. */
export type Limits = {
  /** Milliseconds for one action. 30 seconds by default. */
  readonly time?: number;
  /** Milliseconds without an action after which a session is closed. Five minutes by default. */
  readonly idle?: number;
  /** Open sessions. 10 by default. */
  readonly sessions?: number;
  /** Open tabs in one session. 5 by default. */
  readonly tabs?: number;
  /** Letters of a page that a model gets at once. 20,000 by default. */
  readonly size?: number;
  /** Bytes that one session may load in all. 200 MB by default. Not checked with `remote`. */
  readonly bytes?: number;
};

/** What {@link createBrowser} takes. */
export type BrowserOptions = {
  readonly id: string;
  /** What people see. */
  readonly name: string;
  /** What the browser is for. */
  readonly description: string;
  /**
   * The browser. One that you pass stays yours to close. A function is called when a browser is
   * first needed, and again if it is gone, and what it returns is closed by `close`.
   */
  readonly browser: AnyBrowser | (() => Promise<AnyBrowser>);
  /**
   * The hosts whose pages may be opened, such as `shop.example`, `*.shop.example` for all names
   * below it, or `*` for the whole internet. Without a port, only the usual ones are allowed.
   */
  readonly hosts: readonly string[];
  /** Hosts from which pages may only load parts, such as scripts and pictures. */
  readonly assets?: readonly string[];
  /** Which of them may be in your own network, such as `localhost:3000`. None by default. */
  readonly internal?: readonly string[];
  /**
   * Whether the browser runs on another machine that cannot reach this one. Redirects are then
   * noticed only after the browser has followed them, so see the README first.
   */
  readonly remote?: boolean;
  /** How the session of a key looks to pages, for example its language or a saved login. */
  readonly look?: Look | ((key: string) => Look | Promise<Look>);
  /**
   * Answers a dialog: yes, no, or a text for a prompt. By default, alerts are closed and all others
   * are answered with no.
   */
  readonly dialog?: (dialog: DialogInfo) => boolean | string | Promise<boolean | string>;
  /**
   * Takes a file that a page sends, and returns what the model reads about it. Read or destroy the
   * stream. Without it, nothing can be downloaded.
   */
  readonly download?: (file: DownloadInfo) => string | Promise<string>;
  /** Your Pino logger. */
  readonly log: Logger;
  readonly limit?: Limits;
};

/** A page as a model reads it. */
export type View = {
  /** The name of the page as it is now, which each action needs. It begins with the host. */
  readonly page: string;
  readonly url: string;
  readonly title: string;
  /** The elements of the page, with a reference such as `[ref=e5]` for each. */
  readonly text: string;
  /** Where the next part of a long page begins. */
  readonly next?: number;
  /** What else happened, such as a new tab, a dialog or a host that was blocked. */
  readonly notes?: readonly string[];
};

/** A picture of what is visible of a page. */
export type Picture = {
  readonly page: string;
  readonly url: string;
  /** JPEG, as base64. */
  readonly data: string;
};

/** An open tab. */
export type TabInfo = { readonly page: string; readonly url: string; readonly title: string };

/** An element of a page. */
export type Target = {
  readonly ref: string;
  /** What it is, as in the text of the page, such as `button "Pay"`. */
  readonly element: string;
};

/** Something to do with a page. */
export type Action =
  | ({ readonly type: 'click' } & Target)
  | ({ readonly type: 'type'; readonly text: string } & Target)
  | ({ readonly type: 'choose'; readonly options: readonly string[] } & Target)
  | ({ readonly type: 'press'; readonly key: string } & Partial<Target>)
  | { readonly type: 'scroll'; readonly to: 'up' | 'down' | 'top' | 'end' }
  | { readonly type: 'back' }
  | { readonly type: 'wait'; readonly text?: string; readonly seconds?: number }
  | ({
      readonly type: 'secret';
      readonly value: string;
      readonly hosts: readonly string[];
    } & Target)
  | ({ readonly type: 'upload'; readonly file: Upload } & Target);

/** A file for a page. */
export type Upload = {
  readonly name: string;
  readonly media: string;
  readonly data: Uint8Array;
  /** The hosts that may get it, written as in `hosts`. */
  readonly hosts: readonly string[];
};

/** What is known about an action before it is done. */
export type Preview = {
  /** The address of the page now, if it is still open. */
  readonly url?: string;
  /**
   * Whether it is likely to send a form. True as well if that is not known. A page can also send
   * data in ways that nobody can see before.
   */
  readonly sends: boolean;
};

type Sending = { readonly signal?: AbortSignal };

/**
 * The pages of one customer or conversation, with their own cookies and logins.
 * Actions are done one after the other. Each rejects with a `PageError`.
 */
export type Session = {
  readonly key: string;
  /** Opens an address in a new tab, or in the tab of `page`. */
  readonly open: (url: string, opts?: { readonly page?: string } & Sending) => Promise<View>;
  /** Reads a page as it is now. */
  readonly read: (page: string, opts?: { readonly from?: number } & Sending) => Promise<View>;
  /** Does something, and reads the page after it. */
  readonly act: (page: string, action: Action, opts?: Sending) => Promise<View>;
  /** Looks at an action without doing it. */
  readonly preview: (
    page: string,
    action: Pick<Action, 'type'> & Partial<Target>,
  ) => Promise<Preview>;
  readonly picture: (page: string, opts?: Sending) => Promise<Picture>;
  readonly tabs: () => Promise<readonly TabInfo[]>;
  /** Closes one tab, or everything, with cookies and logins. */
  readonly close: (page?: string) => Promise<void>;
};

/** Pages for agents, kept apart by a key. Create one with {@link createBrowser}. */
export type Pages = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /**
   * The session of a key, such as the id of a customer and a conversation. The same key gets the
   * same pages and logins, so take it from your own data and never from a model.
   */
  readonly within: (key: string) => Session;
  /** Whether a browser answers, for the `checks` of an app. Starts one if there is none. */
  readonly check: () => Promise<void>;
  /** Closes all sessions, and the browser if this opened it. */
  readonly close: () => Promise<void>;
  readonly [Symbol.asyncDispose]: () => Promise<void>;
};
