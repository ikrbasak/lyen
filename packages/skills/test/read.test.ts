import path from 'node:path';
import { createKit, mockModel } from '@lyen/core';
import type { Message, ResultBlock } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { readSkill, readSkills } from '#src/index';

const data = path.join(import.meta.dirname, 'data');
const log = pino({ enabled: false });
const { agent, skill, tool, start } = createKit<{ shop: { refund(): string } }>();
const about = { id: 'chat', name: 'Chat', description: 'Chats', instructions: 'Help.' };

function resultsof(message: Message): readonly ResultBlock[] {
  return message.role === 'tool' ? message.content : [];
}

describe('skills from files', () => {
  test('an agent loads a skill and reads its files, and no others', async () => {
    const skills = await readSkills(path.join(data, 'good'));
    const files = ['docs/limits.md', '../tone/SKILL.md', 'logo.bin'];
    const model = mockModel([
      [{ name: 'skill', input: { name: 'refunds' } }],
      files.map((file) => ({ name: 'refunds-file', input: { file } })),
      'Done',
    ]);
    const chat = agent({ ...about, model, skills });
    const { messages } = await start({ agents: { chat }, log }).run('chat', 'Hi');
    const results = messages.flatMap((message) => resultsof(message));

    expect(Object.keys(skills)).toStrictEqual(['refunds', 'tone']);
    expect(model.requests[0]?.tools[0]?.description).toContain('- refunds: How to refund an order');
    expect(results[0]?.data).toStrictEqual({
      skill: 'refunds',
      instructions:
        '# Refunds\n\nBe fair.\n\nRead these files with the tool `refunds-file` when you need them:\n- docs/limits.md\n- logo.bin',
    });
    expect(results.slice(1)).toMatchObject([
      { failed: false, data: 'Up to 20 dollars.\n' },
      { failed: true },
      { failed: true, data: expect.stringContaining('logo.bin is not a text file') as unknown },
    ]);
  });

  test('a skill from a file can get tools of its own', async () => {
    const refund = tool({
      id: 'refund',
      name: 'Refund',
      description: 'Refunds an order',
      input: z.object({}),
      needs: ['shop'],
      run: async ({ deps }) => deps.shop.refund(),
    });
    const file = await readSkill(path.join(data, 'good/refunds'));
    const refunds = skill({ ...file, tools: { ...file.tools, refund } });

    expect(refunds.needs).toStrictEqual(['shop']);
    expect(Object.keys(refunds.tools)).toStrictEqual(['refunds-file', 'refund']);
  });

  test('says what is wrong with a file', async () => {
    await expect(readSkills(path.join(data, 'bad'))).rejects.toThrow('SKILL.md must begin with');
    await expect(readSkills(path.join(data, 'twice'))).rejects.toThrow('have the same name');
    await expect(readSkill(path.join(data, 'none'))).rejects.toThrow('ENOENT');
  });
});
