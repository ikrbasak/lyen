import { env } from 'node:process';
import { guard } from '#test/leftovers';
import { ask, image } from '#test/boxes';

// Gets the image once, because sandboxes never do that themselves. The tests inherit how the names
// of the containers begin, so that none stays behind.
export async function setup(): Promise<void> {
  env.SANDBOX_PREFIX = await guard();
  try {
    await ask('image', 'inspect', image);
  } catch {
    await ask('pull', image);
  }
}
