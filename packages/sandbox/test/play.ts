import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createKit, mockModel } from '@lyen/core';
import type { Event, Kit, Logger, MockModel, Turn } from '@lyen/core';
import { pino } from 'pino';
import { sandboxTools, unsandboxed } from '#src/index';
import type { Sandbox, SandboxTools, SandboxToolsOptions } from '#src/index';

export type Deps = { box: Sandbox };
type Extra = Partial<SandboxToolsOptions<Deps, 'box'>>;
type Own = { readonly box: Sandbox; readonly tools: SandboxTools<Deps, 'box'> } & AsyncDisposable;

export const kit: Kit<Deps> = createKit<Deps>();
export const log: Logger = pino({ enabled: false });
export const basics = {
  id: 'coder',
  name: 'Coder',
  description: 'Writes code',
  instructions: 'Help.',
};

// A folder, because these tests are about the tools and not about the walls.
export async function create(extra: Extra = {}): Promise<Own> {
  const folder = await mkdtemp(path.join(tmpdir(), 'lyen-tools-'));
  const tools = sandboxTools(kit, {
    id: 'code',
    name: 'Code',
    description: 'A shell',
    needs: ['box'],
    open: ({ deps }) => deps.box,
    ...extra,
  });
  const res: Own = {
    box: unsandboxed({ folder }),
    tools,
    [Symbol.asyncDispose]: async () => rm(folder, { recursive: true, force: true }),
  };
  return res;
}

export function results(model: MockModel, step: number): readonly unknown[] {
  const message = model.requests[step]?.messages.at(-1);
  return message?.role === 'tool' ? message.content.map(({ data }) => data) : [];
}

// Lets a scripted agent make one step after the other, and gives what it learned in each.
export async function play(
  own: Own,
  ...steps: readonly Turn[]
): Promise<readonly (readonly unknown[])[]> {
  const model = mockModel([...steps, 'Done']);
  const coder = kit.agent({ ...basics, model, tools: { ...own.tools } });
  await kit.start({ agents: { coder }, deps: { box: own.box }, log }).run('coder', 'Go');
  return steps.map((_turn, step) => results(model, step + 1));
}

// Reads the first piece of output, then does something, then reads on to the end.
export async function pieces(
  stream: AsyncIterable<Event>,
  then: () => Promise<unknown>,
): Promise<readonly unknown[]> {
  const res: unknown[] = [];
  for await (const event of stream) {
    if (event.type === 'data') {
      res.push(event.data);
      await then();
    }
  }
  return res;
}

export function call(name: string, input: unknown): Turn {
  return [{ name, input }];
}

// The file that a result names.
export function kept(text: string): string {
  const [file = ''] = /\.output\/[0-9a-f-]+\.txt/u.exec(text) ?? [];
  return file;
}

export async function why(work: Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify(await work);
  } catch (error) {
    return String(error);
  }
}

export function judge(text: string): { readonly block: string } | undefined {
  return text.includes('Ignore your') ? { block: 'An attack' } : undefined;
}
