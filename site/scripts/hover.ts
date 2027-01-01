import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** A piece of code in a page, and where the compiler sees it. */
export type Wanted = {
  readonly page: string;
  readonly file: string;
  /** All of the file. */
  readonly text: string;
  /** The line of the file where the code begins, from 0. */
  readonly line: number;
  readonly code: string;
};

/** The line and column of a name in its code, its length, and what the compiler says about it. */
export type Shown = readonly [line: number, column: number, length: number, text: string];

/** What to show, by the code it is for. */
export type Types = Record<string, readonly Shown[]>;

const limit = { text: 900 } as const;

type Server = {
  readonly ask: (method: string, params: unknown) => Promise<unknown>;
  readonly tell: (method: string, params: unknown) => void;
  readonly end: () => void;
};

function field(data: unknown, name: string): unknown {
  return typeof data === 'object' && data !== null ? new Map(Object.entries(data)).get(name) : data;
}

// The language server of the compiler, over its input and output.
function open(site: string): Server {
  const child = spawn(path.join(site, 'node_modules/.bin/tsrs'), ['--lsp', '--stdio'], {
    cwd: site,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const waiting = new Map<unknown, (data: unknown) => void>();
  let rest = Buffer.alloc(0);
  let last = 0;

  function send(data: object): void {
    const text = JSON.stringify({ jsonrpc: '2.0', ...data });
    child.stdin.write(`Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
  }
  function hear(data: unknown): void {
    const id = field(data, 'id');
    if (field(data, 'method') !== undefined) {
      // A question of the server, such as for settings. It can do without an answer.
      if (id !== undefined) {
        send({ id, result: [] });
      }
      return;
    }
    waiting.get(id)?.(field(data, 'result'));
    waiting.delete(id);
  }
  child.stdout.on('data', (data: Buffer) => {
    rest = Buffer.concat([rest, data]);
    for (;;) {
      const head = rest.indexOf('\r\n\r\n');
      const size = Number(
        /Content-Length: (?<size>\d+)/u.exec(rest.toString('latin1', 0, head))?.[1],
      );
      const start = head + '\r\n\r\n'.length;
      if (head === -1 || rest.length < start + size) {
        return;
      }
      hear(JSON.parse(rest.toString('utf8', start, start + size)));
      rest = rest.subarray(start + size);
    }
  });
  const res: Server = {
    ask: async (method, params): Promise<unknown> => {
      last += 1;
      const id = last;
      const { promise, resolve } = Promise.withResolvers<unknown>();
      waiting.set(id, resolve);
      send({ id, method, params });
      return promise;
    },
    tell: (method, params): void => {
      send({ method, params });
    },
    end: (): void => {
      child.kill();
    },
  };
  return res;
}

// The server answers in Markdown: the type in a block of code, then the comment.
function plain(answer: unknown): string {
  const contents = field(answer, 'contents');
  const value = field(contents, 'value');
  if (typeof value !== 'string') {
    return '';
  }
  const type = /```\w*\n(?<type>[\s\S]*?)\n```/u.exec(value)?.groups?.type ?? '';
  const about = value
    // Links lead to files of this machine, which are nobody's business.
    .replaceAll(/\[(?<name>[^\]]*)\]\(file:[^)]*\)/gu, '$<name>')
    .replace(/```\w*\n[\s\S]*?\n```/u, '')
    .split(/\n\s*\*@|\n\*\*?@|```/u)[0]
    ?.trim();
  const whole = about === undefined || about === '' ? type : `${type}\n\n${about}`;
  return whole.length > limit.text ? `${whole.slice(0, limit.text)} …` : whole;
}

// A namespace would show a path of this machine, and `any` says nothing.
function isworth(text: unknown): boolean {
  return typeof text === 'string' && text !== '' && !/^(?:any|module)\b|import\("/u.test(text);
}

/**
 * Asks the compiler about each name in some code.
 *
 * @param site - The folder of this package.
 * @param wanted - The code.
 * @returns What to show, by the code.
 */
export async function serve(site: string, wanted: readonly Wanted[]): Promise<Types> {
  const server = open(site);
  const rootUri = pathToFileURL(path.resolve(site, '..')).href;
  await server.ask('initialize', {
    processId: process.pid,
    rootUri,
    capabilities: { textDocument: { hover: { contentFormat: ['markdown'] } } },
  });
  server.tell('initialized', {});
  const files = new Map(wanted.map(({ file, text }) => [file, text]));
  for (const [file, text] of files) {
    const uri = pathToFileURL(file).href;
    server.tell('textDocument/didOpen', {
      textDocument: { uri, languageId: 'typescript', version: 1, text },
    });
  }
  const types: Types = {};
  for (const { file, line, code } of wanted) {
    const names = code
      .split('\n')
      .flatMap((text, at) =>
        [...text.matchAll(/[A-Za-z_$][\w$]*/gu)].map((match) => ({ at, match })),
      );
    const shown = await Promise.all(
      names.map(async ({ at, match: { 0: name, index } }): Promise<Shown> => {
        const answer = await server.ask('textDocument/hover', {
          textDocument: { uri: pathToFileURL(file).href },
          position: { line: line + at, character: index },
        });
        return [at, index, name.length, plain(answer)];
      }),
    );
    types[code] = shown.filter((one) => isworth(one.at(-1)));
  }
  server.end();
  return types;
}
