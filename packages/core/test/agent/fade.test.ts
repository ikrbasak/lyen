import { describe, expect, test } from 'vitest';
import { attach, mockModel } from '#src/index';
import { log } from '#test/log';
import { about, kit, load, results, sent, steps } from '#test/long';
import { photo, png, shoot } from '#test/photo';

const { tool, agent, start } = kit;

describe('files in the results of long runs', () => {
  const compact = { tokens: 6000 };
  const large = tool({
    ...photo,
    show: ({ text, image }) => attach(text, [png(image, 1_000_000)]),
  });

  test('count little, are left out when old, and can be seen again', async () => {
    const again = [{ name: 'reread', input: { call: '1-0' } }];
    const model = mockModel([shoot(), ...steps(6).slice(0, -1), again, 'Done']);
    const chat = agent({ ...about, model, tools: { load, photo: large }, compact });
    const { messages } = await start({ agents: { chat }, log }).run('chat', 'Go');
    const [early] = results(sent(model, 3));
    const [late] = results(sent(model, 6));

    expect(early).toHaveProperty('files');
    expect(late).not.toHaveProperty('files');
    expect(late?.data).toBe(
      'Photo of cat\n[Left out to save space: 1 of type image/png. Call `reread` with call "1-0" to see all files of this result]',
    );
    expect(results(messages).at(-1)).toMatchObject({
      name: 'reread',
      data: { text: 'Photo of cat' },
      files: [png('cat', 1_000_000)],
    });
  });

  test('count the same when they come from background calls', async () => {
    const aside = tool({ ...large, id: 'aside', name: 'Aside', background: true });
    const four = ['a', 'b', 'c', 'd', 'e'].flatMap((input) => shoot(input, 'aside'));
    const model = mockModel([four, ...steps(4)]);
    // Five pictures are more than this, and all else is less.
    const chat = agent({ ...about, model, tools: { load, aside }, compact: { tokens: 7000 } });
    await start({ agents: { chat }, log }).run('chat', 'Go');
    const last = JSON.stringify(sent(model, 4));

    expect(last).toContain('Left out to save space: 1 of type image/png');
  });

  test('come with the results of background calls, and are left out there too', async () => {
    const aside = tool({ ...large, id: 'aside', name: 'Aside', background: true });
    const again = [{ name: 'reread', input: { call: '1-1' } }];
    const both = [...shoot('cat', 'aside'), ...shoot('dog', 'aside')];
    const model = mockModel([both, ...steps(7).slice(0, -1), again, 'Done']);
    const chat = agent({ ...about, model, tools: { load, aside }, compact });
    const { messages } = await start({ agents: { chat }, log }).run('chat', 'Go');
    const news = messages.find(({ role }) => role === 'user');
    const old = sent(model, 8).find((message) => 'from' in message);

    expect(news?.content).toMatchObject([{ type: 'text' }, png('cat', 1e6), png('dog', 1e6)]);
    expect(old?.content).toContain('Photo of dog');
    expect(old?.content).toContain('Left out to save space: 1 of type image/png');
    expect(results(messages).at(-1)).toMatchObject({ files: [png('dog', 1e6)] });
  });
});
