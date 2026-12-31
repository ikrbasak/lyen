import { setTimeout } from 'node:timers/promises';
import { describe, expect, test } from 'vitest';
import { mockModel } from '#src/index';
import type { FileBlock, Heard, Message, MockModel } from '#src/index';
import { png, shoot } from '#test/photo';
import { begin, boot, context, shared } from '#test/talk/talk';
import type { Process } from '#test/talk/talk';

const thread = { thread: 't', user: 'ada' };
const line = { ...thread, prompt: 'Go' };

// The files in messages, with who they are from.
function filesin(messages: readonly Message[]): readonly (readonly [string, FileBlock])[] {
  return messages.flatMap(({ role, content }) => {
    const blocks = typeof content === 'string' ? [] : content;
    return blocks.flatMap((block) => {
      const own = block.type === 'file' ? [block] : [];
      const files = block.type === 'result' ? (block.files ?? []) : own;
      return files.map((file) => [role, file] as const);
    });
  });
}

// What the model was asked last.
function asked(model: MockModel): readonly Message[] {
  return model.requests.at(-1)?.messages ?? [];
}

// What someone hears who comes once all is done.
async function told(app: Process): Promise<readonly Message[]> {
  const all: Heard[] = [];
  for await (const heard of app.listen('chat', thread)) {
    all.push(heard);
    if (heard.type === 'ended') {
      break;
    }
  }
  return all.flatMap((heard) => (heard.type === 'message' ? [heard.message] : []));
}

describe('files in a conversation', () => {
  test('those of people, tools and background calls reach the model and listeners', async () => {
    const both = shared();
    const model = mockModel([[...shoot('cat'), ...shoot('dog', 'later')], 'Wait', 'Done', 'More']);
    const app = boot(model, both);
    begin(app);
    const prompt = [{ type: 'text', text: 'Like this' }, png('mine')] as const;
    const { run } = await app.say('chat', { ...thread, prompt }, { context });
    await app.result('chat', String(run));
    const heard = await told(boot(model, both));
    const next = await app.say('chat', line, { context });
    await app.result('chat', String(next.run));
    const all = [
      ['user', png('mine')],
      ['tool', png('cat')],
      ['user', png('dog')],
    ];

    expect(filesin(heard)).toStrictEqual(all);
    expect(filesin(asked(model))).toStrictEqual(all);
  });

  test('a result with files stays when a message interrupts the call next to it', async () => {
    const both = shared();
    const begun = Promise.withResolvers<boolean>();
    const model = mockModel([[...shoot(), { name: 'work', input: 'a' }], 'Fine']);
    const hook = async (_input: string, signal: AbortSignal): Promise<string> => {
      begun.resolve(true);
      return setTimeout(60_000, 'late', { signal });
    };
    const app = boot(model, { ...both, hook });
    begin(app);
    const { run } = await app.say('chat', line, { context });
    await begun.promise;
    const picture = { ...thread, prompt: [png('new')] };
    await boot(model, both).say('chat', picture, { context, busy: 'stop' });
    await app.result('chat', String(run));

    expect(filesin(asked(model))).toStrictEqual([
      ['tool', png('cat')],
      ['user', png('new')],
    ]);
  });
});
