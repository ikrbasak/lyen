import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { host } from '#test/host';
import type { Asked, Told } from '#test/host';

// Speaks the parts of the Web API that the adapter uses, as the official pages describe them:
// https://docs.slack.dev/reference/methods/chat.postMessage
// https://docs.slack.dev/reference/methods/chat.update
// https://docs.slack.dev/reference/methods/chat.delete
// https://docs.slack.dev/reference/methods/conversations.history
// https://docs.slack.dev/reference/methods/conversations.replies
// https://docs.slack.dev/reference/methods/users.info
// https://docs.slack.dev/apis/web-api/rate-limits

export const team = { token: 'xoxb-test', secret: 'shhh', bot: 'U0BOT' } as const;

const button = z.object({ text: z.object({ text: z.string() }), value: z.string() });
const block = z.object({
  type: z.string(),
  text: z.string().max(12_000).optional(),
  elements: z.array(button).max(25).optional(),
});
const request = z.object({
  channel: z.string().optional(),
  thread_ts: z.string().optional(),
  ts: z.string().optional(),
  text: z.string().optional(),
  blocks: z.array(block).optional(),
  metadata: z.unknown().optional(),
  user: z.string().optional(),
});
type Body = z.infer<typeof request>;

/** A message as people see it. */
export type Shown = {
  readonly ts: string;
  readonly channel: string;
  readonly thread?: string | undefined;
  text: string;
  buttons: readonly { readonly label: string; readonly value: string }[];
  readonly metadata: unknown;
  edits: number;
};

export type SlackMock = {
  readonly url: string;
  readonly shown: Shown[];
  readonly calls: { readonly method: string; readonly asked: Asked }[];
  /** Answers for the next calls, instead of what the API would do. */
  readonly next: ((method: string) => Told | undefined)[];
  /** What is under `/files`. */
  readonly files: Map<string, Told>;
  readonly texts: () => readonly string[];
};

function read({ body, headers }: Asked): Body {
  const form = headers['content-type']?.startsWith('application/x-www-form') === true;
  return request.parse(form ? Object.fromEntries(new URLSearchParams(body)) : JSON.parse(body));
}

function look({ blocks = [] }: Body): Pick<Shown, 'text' | 'buttons'> {
  const buttons = blocks.flatMap(({ elements = [] }) => elements);
  return {
    text: blocks.find(({ type }) => type === 'markdown')?.text ?? '',
    buttons: buttons.map(({ text, value }) => ({ label: text.text, value })),
  };
}

function act(shown: Shown[], method: string, body: Body): unknown {
  const { channel = '', thread_ts: thread, ts, metadata } = body;
  const at = shown.findIndex((item) => item.ts === ts && item.channel === channel);
  const old = shown[at];
  if (method === 'chat.postMessage') {
    const id = `1700000100.${String(shown.length).padStart(6, '0')}`;
    shown.push({ ts: id, channel, thread, ...look(body), metadata, edits: 0 });
    return { ok: true, channel, ts: id };
  }
  if (method === 'users.info') {
    return { ok: true, user: { id: body.user, profile: { display_name: `Name of ${body.user}` } } };
  }
  if (method.startsWith('conversations.')) {
    return { ok: true, messages: shown.filter((item) => item.channel === channel) };
  }
  if (!old) {
    return { ok: false, error: 'message_not_found' };
  }
  if (method === 'chat.delete') {
    shown.splice(at, 1);
    return { ok: true };
  }
  Object.assign(old, look(body), { edits: old.edits + 1 });
  return { ok: true, ts };
}

export async function slackmock(shown: readonly Shown[] = []): Promise<SlackMock> {
  const mock: Omit<SlackMock, 'url'> = {
    shown: [...shown],
    calls: [],
    next: [],
    files: new Map(),
    texts: () => mock.shown.map(({ text }) => text),
  };
  const { url } = await host(async (asked) => {
    const file = mock.files.get(asked.path);
    const method = asked.path.slice(1);
    mock.calls.push({ method, asked });
    const said = mock.next.shift()?.(method);
    if (said) {
      return said;
    }
    if (asked.headers.authorization !== `Bearer ${team.token}`) {
      return { body: { ok: false, error: 'invalid_auth' } };
    }
    return file ?? { body: act(mock.shown, method, read(asked)) };
  });
  return { ...mock, url };
}

// Signs a request as Slack does. https://docs.slack.dev/authentication/verifying-requests-from-slack
export function signed(body: string, more: { secret?: string; time?: number } = {}): Request {
  const { secret = team.secret, time = Date.now() } = more;
  const at = String(Math.floor(time / 1000));
  const sign = createHmac('sha256', secret).update(`v0:${at}:${body}`).digest('hex');
  return new Request('https://app.test/slack', {
    method: 'POST',
    headers: { 'x-slack-request-timestamp': at, 'x-slack-signature': `v0=${sign}` },
    body,
  });
}

// An event of the Events API. https://docs.slack.dev/apis/events-api#receiving-events
export function event(data: Readonly<Record<string, unknown>>): Request {
  return signed(
    JSON.stringify({
      type: 'event_callback',
      team_id: 'T1',
      event: { type: 'message', user: 'U1', channel: 'D1', channel_type: 'im', ...data },
    }),
  );
}

// A message in a channel that names the bot.
export function mention(data: Readonly<Record<string, unknown>>): Request {
  const { text = '' } = data;
  const named = { ...data, text: `<@${team.bot}> ${String(text)}` };
  return event({ channel: 'C1', channel_type: 'channel', ...named });
}

// A click. https://docs.slack.dev/reference/interaction-payloads/block_actions-payload
export function click(value: string | undefined, user = 'U1', at = '1700000200.000001'): Request {
  const payload = {
    type: 'block_actions',
    user: { id: user, username: 'ada', name: 'ada' },
    actions: [{ type: 'button', action_id: 'answer-0', action_ts: at, value }],
  };
  return signed(new URLSearchParams({ payload: JSON.stringify(payload) }).toString());
}
