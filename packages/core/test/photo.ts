import { attach } from '#src/index';
import type { FileBlock, Schema, Tool } from '#src/index';
import { kit, load } from '#test/long';

const { tool } = kit;

// Its data differs from its name, so that a test can tell which one is there.
export function png(name: string, size = 0): FileBlock {
  return { type: 'file', media: 'image/png', data: `data-of-${name}`.padEnd(size, 'A'), name };
}

type Calls = readonly { readonly name: string; readonly input: unknown }[];
export type Shot = { readonly text: string; readonly image: string };
type Photo = Tool<Record<never, never>, never, Schema<string>, Shot>;

export const photo: Photo = tool({
  ...load,
  id: 'photo',
  name: 'Photo',
  description: 'Takes a photo',
  run: async ({ input }) => ({ text: `Photo of ${input}`, image: input }),
  show: ({ text, image }) => attach(text, [png(image)]),
});

export function shoot(input = 'cat', name = 'photo'): Calls {
  return [{ name, input }];
}
