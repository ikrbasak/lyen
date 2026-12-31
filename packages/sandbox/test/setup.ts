import { ask, image } from '#test/boxes';

// Gets the image once, because sandboxes never do that themselves.
export async function setup(): Promise<void> {
  try {
    await ask('image', 'inspect', image);
  } catch {
    await ask('pull', image);
  }
}
