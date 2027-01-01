import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ExpressiveCodeAnnotation, definePlugin } from '@astrojs/starlight/expressive-code';
import type {
  AnnotationRenderOptions,
  ExpressiveCodePlugin,
} from '@astrojs/starlight/expressive-code';
import { h, select } from '@astrojs/starlight/expressive-code/hast';
import { z } from 'astro/zod';

const file = path.resolve(import.meta.dirname, '../.snippets/types.json');

const count = z.number();
const shown = z.tuple([count, count, count, z.string()]);
const schema = z.record(z.string(), z.array(shown));

// A name that tells its type. `src/keys.ts` shows it.
class TypeAnnotation extends ExpressiveCodeAnnotation {
  readonly #text: string;

  constructor(text: string, start: number, size: number) {
    super({ inlineRange: { columnStart: start, columnEnd: start + size }, renderPhase: 'latest' });
    this.#text = text;
  }

  override render({
    nodesToTransform: nodes,
  }: AnnotationRenderOptions): ReturnType<ExpressiveCodeAnnotation['render']> {
    return nodes.map((node) => h('span', { 'data-type': this.#text }, node));
  }
}

/**
 * Adds the types that `scripts/snippets.ts` found to the code of the pages. In `astro dev`, a page
 * shows those of the last build.
 *
 * @returns A plugin of Expressive Code.
 */
export function types(): ExpressiveCodePlugin {
  const found = existsSync(file) ? schema.parse(JSON.parse(readFileSync(file, 'utf8'))) : {};
  return definePlugin({
    name: 'Types',
    hooks: {
      annotateCode: ({ codeBlock }) => {
        const names = codeBlock.language === 'ts' ? (found[codeBlock.code] ?? []) : [];
        for (const [line, column, size, text] of names) {
          codeBlock.getLine(line)?.addAnnotation(new TypeAnnotation(text, column, size));
        }
      },
      // Keys can only go through the names if the code can have the focus.
      postprocessRenderedBlock: ({ codeBlock, renderData }) => {
        const pre = select('pre', renderData.blockAst);
        if (pre && Object.hasOwn(found, codeBlock.code)) {
          pre.properties.tabIndex = 0;
        }
      },
    },
  });
}
