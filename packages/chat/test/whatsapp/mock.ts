import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { whatsapp } from '#src/index';
import type { Platform } from '#src/index';
import { host } from '#test/host';
import type { Asked, Told } from '#test/host';

// Speaks the parts of the Cloud API that the adapter uses, as the official pages describe them:
// https://developers.facebook.com/docs/whatsapp/cloud-api/reference/messages
// https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media

export const own = { token: 'EAA-test', secret: 'shhh', verify: 'mine', number: '106' } as const;

type Choice = { readonly id: string; readonly title: string };
type Row = Choice & { readonly description?: string | undefined };
type Offer =
  | {
      readonly type: 'button';
      readonly body: { readonly text: string };
      readonly action: { readonly buttons: readonly { readonly reply: Choice }[] };
    }
  | {
      readonly type: 'list';
      readonly body: { readonly text: string };
      readonly action: {
        readonly button: string;
        readonly sections: readonly { readonly rows: readonly Row[] }[];
      };
    };
export type Sent = {
  readonly to?: string | undefined;
  readonly recipient?: string | undefined;
  readonly text?: { readonly body: string } | undefined;
  readonly interactive?: Offer | undefined;
  readonly status?: 'read' | undefined;
  readonly message_id?: string | undefined;
};

const choice = z.object({ id: z.string().max(200), title: z.string().min(1).max(24) });
const row = choice.extend({ description: z.string().max(72).optional() });
const offer = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('button'),
    body: z.object({ text: z.string().max(1024) }),
    action: z.object({
      buttons: z
        .array(z.object({ type: z.literal('reply'), reply: choice }))
        .min(1)
        .max(3),
    }),
  }),
  z.object({
    type: z.literal('list'),
    body: z.object({ text: z.string().max(4096) }),
    action: z.object({
      button: z.string().max(20),
      sections: z.array(z.object({ rows: z.array(row).min(1).max(10) })).length(1),
    }),
  }),
]);
const sent: z.ZodType<Sent> = z.object({
  messaging_product: z.literal('whatsapp'),
  to: z.string().optional(),
  recipient: z.string().optional(),
  text: z.object({ body: z.string().max(4096), preview_url: z.literal(false) }).optional(),
  interactive: offer.optional(),
  status: z.literal('read').optional(),
  message_id: z.string().optional(),
});

export type Mock = {
  readonly url: string;
  readonly platform: Platform;
  /** What people see. */
  readonly shown: Sent[];
  /** The messages that the agent was shown to work on. */
  readonly signs: (string | undefined)[];
  readonly asked: Asked[];
  /** What to answer next, instead of the usual. */
  readonly next: Told[];
  /** The address of each file. */
  readonly files: Map<string, string>;
};

export async function whatsappmock(): Promise<Mock> {
  const [shown, signs, asked, next]: [Sent[], Mock['signs'], Asked[], Told[]] = [[], [], [], []];
  const files: Mock['files'] = new Map();
  const { url } = await host(async (call) => {
    asked.push(call);
    const told = next.shift();
    if (told) {
      return told;
    }
    if (call.headers.authorization !== `Bearer ${own.token}`) {
      return { status: 401, body: { error: { code: 190, message: 'Invalid token' } } };
    }
    if (call.path === '/file') {
      return { body: 'data' };
    }
    if (call.path !== `/${own.number}/messages`) {
      return { body: { url: files.get(call.path.slice(1)) } };
    }
    const data = sent.parse(JSON.parse(call.body));
    if (data.status) {
      signs.push(data.message_id);
      return { body: { success: true } };
    }
    shown.push(data);
    return { body: { messages: [{ id: `wamid.out${shown.length}` }] } };
  });
  return {
    url,
    shown,
    signs,
    asked,
    next,
    files,
    platform: whatsapp({ ...own, url, files: [url] }),
  };
}

// The ids of the buttons of the newest message, if it has any.
export function pressable({ shown }: Pick<Mock, 'shown'>): string[] {
  const inner = shown.at(-1)?.interactive;
  return inner?.type === 'button' ? inner.action.buttons.map(({ reply }) => reply.id) : [];
}

export function signed(data: unknown, secret: string = own.secret): Request {
  const body = JSON.stringify(data);
  const hash = createHmac('sha256', secret).update(body).digest('hex');
  const headers = { 'x-hub-signature-256': `sha256=${hash}` };
  return new Request('https://app.test/whatsapp', { method: 'POST', headers, body });
}

type Fields = Readonly<Record<string, unknown>>;

export function hook(messages: readonly Fields[], number: string = own.number): unknown {
  const contacts = [{ profile: { name: 'Ada' }, wa_id: '4917', user_id: 'DE.1' }];
  const metadata = { phone_number_id: number };
  const value = { messaging_product: 'whatsapp', metadata, contacts, messages };
  return {
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value }] }],
  };
}

export function note(data: Fields = {}): Fields {
  const base = { id: 'wamid.1', from: '4917', from_user_id: 'DE.1', timestamp: '1700000000' };
  return { ...base, type: 'text', text: { body: 'Hi' }, ...data };
}
