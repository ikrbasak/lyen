import { createHash } from 'node:crypto';
import {
  CLIENT_CAPABILITIES_META_KEY,
  createRequestStateCodec,
} from '@modelcontextprotocol/server';
import type { RequestStateCodec, ServerContext } from '@modelcontextprotocol/server';
import { schemaof } from '#src/schema';
import { isbag } from '#src/serve/desk';
import type { Bag } from '#src/serve/desk';
import type { AskOptions, Asked, Form } from '#src/serve/options';

const cfg = { expires: 600_000, second: 1000 } as const;

/** What the client keeps. It can read this, but not change it. */
export type Ticket = { readonly run: string; readonly time: number; readonly asked: string };

// The same text for the same value, in whatever order a client writes the keys.
function stable(value: unknown): string {
  const text = JSON.stringify(value, (_key, item: unknown) =>
    isbag(item)
      ? Object.fromEntries(
          Object.entries(item).toSorted(([left], [right]) => (left < right ? -1 : 1)),
        )
      : item,
  );
  return text ?? '';
}

/**
 * Makes a short text that stands for a value.
 *
 * @param value - Plain data.
 * @returns The same text for equal data only.
 */
export function digest(value: unknown): string {
  return createHash('sha256').update(stable(value)).digest('base64url');
}

/**
 * Makes what signs the tickets. Throws if the key is too short.
 *
 * @param opts - The key, and how long a ticket is good.
 * @param bound - What a ticket is good for.
 * @returns It signs tickets, and checks them.
 */
export function sealer(
  opts: Pick<AskOptions<string>, 'key' | 'expires'>,
  bound: string,
): RequestStateCodec<Ticket> {
  const { key, expires = cfg.expires } = opts;
  return createRequestStateCodec<Ticket>({
    key,
    ttlSeconds: expires / cfg.second,
    bind: () => bound,
  });
}

const approval = schemaof<{ approve: boolean }>({
  type: 'object',
  properties: { approve: { type: 'boolean', title: 'Approve' } },
  required: ['approve'],
});

/**
 * Whether a run waits for a yes or a no.
 *
 * @param question - What the run waits with.
 * @returns Whether it is an approval.
 */
export function isapproval(question: unknown): question is Bag {
  return isbag(question) && question.type === 'approval';
}

/**
 * Finds the form for a question.
 *
 * @param asked - The question, and the tool that was called.
 * @param ask - Which questions there are forms for.
 * @returns The form, or `undefined` if the caller cannot answer this.
 */
export function formof(asked: Asked, ask: AskOptions<string>): Form | undefined {
  const { question } = asked;
  if (!isapproval(question)) {
    return ask.form?.(asked);
  }
  const { name, description, input } = question;
  return {
    message: `Allow "${String(name)}"? ${String(description)}\n${JSON.stringify(input)}`,
    schema: approval,
    field: 'approve',
  };
}

/**
 * Whether the client can show a form. Older clients without a session never say.
 *
 * @param ctx - The request.
 * @returns Whether to ask it.
 */
export function asks(ctx: ServerContext): boolean {
  const envelope: unknown = ctx.mcpReq.envelope;
  if (!isbag(envelope)) {
    return ctx.http === undefined;
  }
  const client = envelope[CLIENT_CAPABILITIES_META_KEY];
  const can = isbag(client) ? client.elicitation : undefined;
  return isbag(can) && (can.form !== undefined || can.url === undefined);
}
