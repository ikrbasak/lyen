import { SandboxError } from '#src/error';
import { launch } from '#src/launch';
import type { Done, Task } from '#src/launch';
import { usual } from '#src/limits';

type Options = Partial<Pick<Task, 'input' | 'max' | 'output' | 'signal' | 'timeout'>>;

// Asks Docker with the command of this machine, which knows where it runs and how to sign in.
export async function call(args: readonly string[], opts: Options = {}): Promise<Done> {
  const { timeout, max } = usual.files;
  try {
    return await launch({ program: 'docker', args, timeout, max, ...opts });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new SandboxError('down', 'The command `docker` is not on this machine', {
        cause: error,
      });
    }
    if (error instanceof Error && 'code' in error && error.code === 'E2BIG') {
      throw new SandboxError('large', 'The arguments are too long', { cause: error });
    }
    throw error;
  }
}

/** Input that ends at once. */
export const nothing: Uint8Array = new Uint8Array();

export function failed(message: string, { err, out }: Pick<Done, 'err' | 'out'>): SandboxError {
  return new SandboxError('down', message, {
    cause: new Error(`${err.toString()}${out.toString()}`.trim()),
  });
}

// Asks for something short, and gets the text or the error.
export async function ask(args: readonly string[]): Promise<Done & { readonly text: string }> {
  const res = await call(args, { input: nothing });
  return { ...res, text: res.out.toString().trim() };
}
