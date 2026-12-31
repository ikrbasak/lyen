import { SandboxError } from '#src/error';
import type { Sandbox } from '#src/sandbox';

/** Something that every backend must do. */
export type ContractCase<TService> = {
  readonly name: string;
  /** Uses a new and empty sandbox, or new sandboxes, and returns what it saw. */
  readonly run: (service: TService) => Promise<unknown>;
  readonly expected: unknown;
};

/** Names that a shell or a careless backend would trip over. */
export const odd = ['a b', "it's", '$HOME', '*', '-x', 'é', '`id`', 'a\nb', '"', '\\'] as const;

export async function text(box: Sandbox, path: string): Promise<string> {
  const { data } = await box.read(path);
  return new TextDecoder().decode(data);
}

// The reason of a failure, or what came back instead.
export async function why(work: Promise<unknown>): Promise<unknown> {
  try {
    return { worked: await work };
  } catch (error) {
    return error instanceof SandboxError ? error.reason : error;
  }
}

export async function whys(...work: readonly Promise<unknown>[]): Promise<readonly unknown[]> {
  return Promise.all(work.map(async (one) => why(one)));
}
