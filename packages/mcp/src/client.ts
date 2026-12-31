import type { Schema } from '@lyen/core';
import type { Prompt, Resource } from '@modelcontextprotocol/client';
import { converse } from '#src/ask';
import type { Extra } from '#src/ask';
import { convert, filed, message } from '#src/content';
import type { Result } from '#src/content';
import { RemoteError } from '#src/error';
import { translate } from '#src/fault';
import { connect } from '#src/link';
import type { Link } from '#src/link';
import type {
  Args,
  CallContext,
  Client,
  ClientOptions,
  PromptInfo,
  ResourceInfo,
} from '#src/options';
import { catalog, inform } from '#src/tools';
import { cfg, remote } from '#src/transport';

type Calling = CallContext & { readonly output?: Schema };

async function send(
  { id, link }: { readonly id: string; readonly link: Link },
  call: { readonly tool: string; readonly input: Args },
  { output, ...ctx }: Calling,
): Promise<unknown> {
  const { tool, input } = call;
  const { signal, emit } = ctx;
  const res = await converse({ server: id, tool }, ctx, async (extra: Extra) =>
    link.use(
      async (client, opts) =>
        client.callTool(
          { name: tool, arguments: { ...input }, ...extra },
          {
            ...opts,
            allowInputRequired: true,
            ...(emit && {
              onprogress: ({ progress, total, message: text }): void => {
                emit({ type: 'progress', server: id, tool, progress, total, message: text });
              },
            }),
          },
        ),
      { signal, safe: false },
    ),
  );
  const result: Result = convert(res);
  if (res.isError === true) {
    throw new RemoteError(id, result.text || 'The tool failed', { result });
  }
  if (!output) {
    return result;
  }
  const checked = await output['~standard'].validate(result.data);
  if (checked.issues) {
    const why = checked.issues.map((issue) => issue.message).join('; ');
    throw new RemoteError(id, `The result does not fit: ${why}`, { result });
  }
  return checked.value;
}

function resource({ uri, name, title, description, mimeType: media }: Resource): ResourceInfo {
  return {
    uri,
    name: title ?? name,
    ...(description !== undefined && { description }),
    ...(media !== undefined && { media }),
  };
}

function prompt({ name, title, description, arguments: args = [] }: Prompt): PromptInfo {
  return {
    prompt: name,
    name: title ?? name,
    ...(description !== undefined && { description }),
    args: args.map((arg) => ({ name: arg.name, required: arg.required === true })),
  };
}

// The error of the reply says it too.
function ignore(): void {
  // Nothing else depends on this connection.
}

const valid = /^[\w-]{1,32}$/u;

/**
 * Prepares a connection to one MCP server. Nothing is opened until it is used,
 * and it connects again by itself after it broke. Pass it to `start` in `deps`,
 * and close it when your app ends. A call that was cut off is never repeated by
 * itself, because the server may have carried it out.
 *
 * What a server sends is text from a stranger, also the names and descriptions
 * of its tools. Read "Trust" in the README before you connect to one that is
 * not yours. Throws if `id` cannot begin the name of a tool.
 *
 * @param opts - The server, and how to use it.
 * @returns The client.
 *
 * @example
 * ```ts
 * const github = createClient({
 *   id: "github",
 *   name: "GitHub",
 *   description: "Issues and code",
 *   server: { url: "https://mcp.example.com", headers: { authorization: `Bearer ${token}` } },
 *   log,
 * });
 * ```
 */
export function createClient(opts: ClientOptions): Client {
  const { id, name, description, server, max = cfg.max } = opts;
  if (!valid.test(id)) {
    throw new Error(`The id "${id}" must have 1 to 32 letters, digits, "-" and "_"`);
  }
  const link = connect(opts);

  function call<TData>(
    tool: string,
    input: Args,
    ctx: CallContext & { readonly output: Schema<unknown, TData> },
  ): Promise<TData>;
  function call(tool: string, input: Args, ctx?: CallContext): Promise<Result>;
  async function call(tool: string, input: Args, ctx: Calling = {}): Promise<unknown> {
    return send({ id, link }, { tool, input }, ctx);
  }

  const { list, tools } = catalog({ ...opts, link, call });
  const res: Client = {
    id,
    name,
    description,
    call,
    tools,
    list: async ({ signal } = {}) => {
      const all = await list(signal);
      return all.map((tool) => inform(tool));
    },
    resources: async ({ signal } = {}) => {
      const { resources } = await link.use(
        async (client, sending) => client.listResources(undefined, sending),
        { signal, safe: true },
      );
      return resources.map((item) => resource(item));
    },
    read: async (uri, { signal } = {}) => {
      const { contents } = await link.use(
        async (client, sending) => client.readResource({ uri }, sending),
        { signal, safe: true },
      );
      return contents.map((part) => filed(part));
    },
    prompts: async ({ signal } = {}) => {
      const { prompts } = await link.use(
        async (client, sending) => client.listPrompts(undefined, sending),
        { signal, safe: true },
      );
      return prompts.map((item) => prompt(item));
    },
    prompt: async (key, args = {}, { signal } = {}) => {
      const { messages } = await link.use(
        async (client, sending) => client.getPrompt({ name: key, arguments: { ...args } }, sending),
        { signal, safe: true },
      );
      return messages.map((item) => message(item));
    },
    check: async (signal) => {
      await link.use(
        async (client, sending) =>
          client.getProtocolEra() === 'modern' ? client.discover(sending) : client.ping(sending),
        { signal, safe: true },
      );
    },
    finish: async (query) => {
      if (!('url' in server)) {
        throw new TypeError('Only a remote server signs in');
      }
      try {
        await remote(server, { max, flood: ignore }).finishAuth(query);
      } catch (error) {
        throw translate(id, error);
      }
    },
    close: async () => link.close(),
    [Symbol.asyncDispose]: async () => link.close(),
  };
  return res;
}
