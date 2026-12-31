import { isInputRequiredResult } from '@modelcontextprotocol/client';
import type {
  CallToolResult,
  InputRequest,
  InputRequiredResult,
} from '@modelcontextprotocol/client';
import type { Schema } from '@lyen/core';
import { RemoteError } from '#src/error';
import { schemaof } from '#src/schema';
import type { Answer, CallContext, Question } from '#src/options';

const cfg = { rounds: 10, asks: 10 } as const;

/** What is sent again with the answers. */
export type Extra = {
  readonly inputResponses?: Readonly<Record<string, Answer>>;
  readonly requestState?: string;
};

type Sent = CallToolResult | InputRequiredResult;
type About = { readonly server: string; readonly tool: string };

function form(schema?: Readonly<Record<string, unknown>>): Schema<Answer> {
  const accept = {
    type: 'object',
    properties: { action: { const: 'accept' }, ...(schema && { content: schema }) },
    required: ['action', ...(schema ? ['content'] : [])],
  };
  const refuse = {
    type: 'object',
    properties: { action: { enum: ['decline', 'cancel'] } },
    required: ['action'],
  };
  return schemaof<Answer>({ anyOf: [accept, refuse] });
}

function question(about: About, request: InputRequest): readonly [Question, Schema<Answer>] {
  const { server } = about;
  if (request.method !== 'elicitation/create') {
    throw new RemoteError(server, 'The server asked for something that Lyen does not offer');
  }
  const { params } = request;
  const { message } = params;
  if (params.mode !== 'url') {
    const { requestedSchema } = params;
    return [{ type: 'mcp', ...about, message, form: requestedSchema }, form(requestedSchema)];
  }
  const { url } = params;
  if (!['https:', 'http:'].includes(URL.parse(url)?.protocol ?? '')) {
    throw new RemoteError(server, 'The server wants to open an address that is not a web page');
  }
  return [{ type: 'mcp', ...about, message, url }, form()];
}

async function direct<TData>(work: () => Promise<TData>): Promise<TData> {
  return work();
}

/**
 * Makes a call, and asks the user when the server wants to know something. Each
 * question pauses the run, and the call is made again with the answers.
 *
 * @param about - What is called.
 * @param ctx - What it can use of the run.
 * @param send - Makes the call once.
 * @returns What the tool returned.
 */
export async function converse(
  about: About,
  ctx: CallContext,
  send: (extra: Extra) => Promise<Sent>,
): Promise<CallToolResult> {
  const { step = direct, ask } = ctx;
  const { server } = about;
  let extra: Extra = {};
  for (let round = 0; round < cfg.rounds; round += 1) {
    const now = extra;
    // Kept, so that a question which has been answered is not asked again.
    const res = await step(async () => send(now));
    if (!isInputRequiredResult(res)) {
      return res;
    }
    const wanted = Object.entries(res.inputRequests ?? {});
    if (wanted.length > cfg.asks) {
      throw new RemoteError(server, 'The server asks too many questions');
    }
    const answers: Record<string, Answer> = {};
    for (const [key, request] of wanted) {
      const [asked, schema] = question(about, request);
      if (!ask) {
        throw new RemoteError(server, 'The server asks the user, which this call cannot do');
      }
      answers[key] = await ask(asked, schema);
    }
    const { requestState } = res;
    extra = { inputResponses: answers, ...(requestState !== undefined && { requestState }) };
  }
  throw new RemoteError(server, 'The server asks too many questions');
}
