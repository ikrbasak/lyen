import { apis } from '@lyen/providers';
import type { Answer, Received } from '@lyen/providers';
import { describe, expect, test } from 'vitest';
import { world } from '#test/play';

function bodies(requests: readonly Received[]): readonly string[] {
  return requests.map(({ body }) => JSON.stringify(body));
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

const look: Answer = { say: [{ think: 'Hm.' }, { call: 'look', input: { order: 'A1' } }] };
const wait: Answer = { cut: 'hold' };

// Two agents ask at the same time, so what they get depends on who they are.
function opinions(judged: readonly Answer[]): (req: Received) => Answer {
  const left = [...judged];
  return ({ body }) => {
    const text = JSON.stringify(body);
    const name = /You are the (?<name>\w+)/u.exec(text)?.groups?.name ?? '';
    if (name === 'judge') {
      return left.shift() ?? {};
    }
    return text.includes('price')
      ? { say: [{ text: `The ${name} has spoken.` }] }
      : { say: [{ call: 'look', input: { order: name } }] };
  };
}

describe('whole apps', () => {
  test.each(apis)('remembers, and asks a person before a refund: %s', async (api) => {
    const { server, run, done } = await world(api, [
      look,
      { say: [{ text: 'I must ask.' }, { call: 'refund', input: { order: 'A1' } }] },
      { say: [{ text: 'You got 20 back.' }] },
      { say: [{ text: 'It was A1.' }] },
    ]);
    const asked = await run({
      do: 'run',
      name: 'desk',
      id: 'r1',
      prompt: 'Refund order A1',
      thread: 't1',
    });

    expect(asked).toMatchObject({ question: { tool: 'refund', input: { order: 'A1' } } });
    expect(done()).toStrictEqual(['look A1']);
    expect(server.requests).toHaveLength(2);

    await expect(
      run({ do: 'resume', name: 'desk', id: 'r1', answer: true }),
    ).resolves.toStrictEqual({ text: 'You got 20 back.' });
    await expect(
      run({ do: 'run', name: 'desk', id: 'r2', prompt: 'Which order?', thread: 't1' }),
    ).resolves.toStrictEqual({ text: 'It was A1.' });

    expect(done()).toStrictEqual(['look A1', 'refund A1']);
    expect(server.refused).toStrictEqual([]);

    const last = String(bodies(server.requests).at(-1));

    expect(last).toMatch(/Refund order A1.*I must ask.*refunded.*You got 20 back.*Which order/u);
    expect(
      ['Refund order A1', 'I must ask', 'refunded', 'You got 20 back', 'Which order'].map((part) =>
        count(last, part),
      ),
    ).toStrictEqual([1, 1, 1, 1, 1]);
  });

  test.each(apis)('goes on in a new process after a crash: %s', async (api) => {
    const { server, run, crash, done } = await world(api, [
      look,
      wait,
      { say: [{ call: 'look', input: { order: 'B2' } }] },
      wait,
      { say: [{ text: 'Both cost 20.' }] },
    ]);
    const about = { name: 'desk', id: 'r1' } as const;
    await crash({ ...about, do: 'run', prompt: 'Prices?', thread: 't1' }, 2);
    await crash({ ...about, do: 'continue' }, 4);

    await expect(run({ ...about, do: 'continue' })).resolves.toStrictEqual({
      text: 'Both cost 20.',
    });

    const sent = bodies(server.requests);

    expect(done()).toStrictEqual(['look A1', 'look B2']);
    expect(server.refused).toStrictEqual([]);
    expect(sent).toHaveLength(5);
    // The new process asks exactly what the old one had asked.
    expect(sent[2]).toBe(sent[1]);
    expect(sent[4]).toBe(sent[3]);
  });

  test.each(apis)('does not ask agents again that were done before a crash: %s', async (api) => {
    const { server, run, crash, done } = await world(
      api,
      opinions([wait, { say: [{ text: 'Keep it.' }] }]),
    );
    const about = { name: 'review', id: 'w1' } as const;
    await crash({ ...about, do: 'run', prompt: 'A1' }, 5);

    await expect(run({ ...about, do: 'continue' })).resolves.toStrictEqual({ text: 'Keep it.' });

    const sent = bodies(server.requests);

    expect(server.refused).toStrictEqual([]);
    expect(done().toSorted()).toStrictEqual(['look critic', 'look fan']);
    expect(sent).toHaveLength(6);
    expect(sent[5]).toBe(sent[4]);
    expect(sent[5]).toContain('The fan has spoken. The critic has spoken.');
  });

  test.each(apis)('goes on inside an agent that another one called: %s', async (api) => {
    const { server, run, crash, done } = await world(api, [
      { say: [{ call: 'clerk', input: { prompt: 'Look at A1' } }] },
      look,
      wait,
      { say: [{ text: 'It costs 20.' }] },
      { say: [{ text: 'Fine.' }] },
    ]);
    const about = { name: 'boss', id: 'b1' } as const;
    await crash({ ...about, do: 'run', prompt: 'Is A1 fine?' }, 3);

    await expect(run({ ...about, do: 'continue' })).resolves.toStrictEqual({ text: 'Fine.' });

    const sent = bodies(server.requests);

    expect(server.refused).toStrictEqual([]);
    expect(done()).toStrictEqual(['look A1']);
    expect(sent).toHaveLength(5);
    expect(sent[3]).toBe(sent[2]);
    // The boss only gets what the clerk said in the end.
    expect(sent[4]).toContain('It costs 20.');
    expect(sent[4]).not.toContain('You are the clerk.');
  });
});
