import { describe, expect, test } from 'vitest';
import { guard, kinds } from '#test/parts';
import { dial } from '#test/phone';

const hide = guard({
  on: ['output'],
  check: ({ text }) => ({ text: text.replaceAll(/\d/gu, '#') }),
});
const clean = guard({
  on: ['input'],
  check: ({ text }) => ({ text: text.replaceAll(/\d/gu, '#') }),
});
const block = guard({
  on: ['input'],
  check: ({ text }) => (text === 'Bad' ? { block: 'Bad' } : undefined),
});

describe('guards in a call', () => {
  test.each([
    ['after the whole answer', hide],
    ['while it is written', { ...hide, live: { size: 1 } }],
  ])('what they change %s is not heard', async (_name, one) => {
    const phone = await dial({
      guards: [one],
      hears: ['Hi', 'Again'],
      answers: [{ say: 'The code is 1234 now.' }, { say: 'All is fine.' }],
    });
    phone.say();

    await expect.poll(async () => phone.memory.read('t')).toHaveLength(2);
    expect(phone.heard()).not.toMatch(/\d/u);

    phone.say();

    await expect.poll(phone.heard).toMatch(/All is fine\.$/u);
    expect(phone.heard()).not.toMatch(/\d/u);
    // The model does not remember it either.
    expect(phone.known().join(',')).not.toMatch(/\d/u);
  });

  test('what they change in the words of the person is not heard by the model', async () => {
    const phone = await dial({
      guards: [clean],
      hears: ['My pin is 1234'],
      answers: [{ say: 'Okay.' }],
    });
    phone.say();

    await expect.poll(phone.heard).toBe('Okay.');
    expect(phone.known()).toStrictEqual(['user: My pin is ####', 'assistant: Okay.']);
  });

  test('what they refuse is never answered', async () => {
    const phone = await dial({
      guards: [block],
      hears: ['Bad', 'Good'],
      answers: [{ say: 'Okay.' }],
    });
    phone.say();

    await expect.poll(() => kinds(phone)).toStrictEqual(['said', 'failed']);

    phone.say();

    await expect.poll(phone.heard).toBe('Okay.');
    expect(phone.known()).toStrictEqual(['user: ', 'assistant: Okay.']);
  });
});
