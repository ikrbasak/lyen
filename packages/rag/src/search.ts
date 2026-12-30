import type { Embedder, Match, Vector, Vectors } from '@lyen/core';
import type { Ranker } from '#src/rank';
import { split } from '#src/split';
import type { SplitOptions } from '#src/split';

const cfg = { top: 5, wider: 4 } as const;

/** A text to search in. */
export type Doc = {
  /** Adding a document with the same id replaces it. */
  readonly id: string;
  readonly text: string;
  /** Plain values to filter by, and to get back with a hit, such as a title or a customer. */
  readonly data?: Vector['data'];
};

/** A piece of a document that fits a question. */
export type Hit = {
  /** The id of the document. */
  readonly doc: string;
  /** The position of the piece in the document. */
  readonly part: number;
  readonly text: string;
  /** How well it fits. Higher is better. */
  readonly score: number;
  readonly data: Vector['data'];
};

/** What to find. */
export type FindOptions = {
  /** The most hits to return. 5 by default. */
  readonly top?: number;
  /** Only hits with at least this score. */
  readonly score?: number;
  /** Only documents whose data has all of these values. */
  readonly where?: Vector['data'];
  readonly signal?: AbortSignal;
};

/** Documents that can be searched by meaning. */
export type Search = {
  /** Cuts, embeds and stores documents, replacing those with the same id. */
  add(docs: readonly Doc[], opts?: { readonly signal?: AbortSignal }): Promise<void>;
  /** Returns the pieces that fit the question, the best first. */
  find(query: string, opts?: FindOptions): Promise<readonly Hit[]>;
  /** Removes a document. Does nothing if it is not there. */
  delete(id: string): Promise<void>;
};

/** What {@link createSearch} takes. */
export type SearchOptions = {
  readonly embedder: Embedder;
  /** Use one set of vectors for nothing else. */
  readonly vectors: Vectors;
  /** How to cut documents, or a function that does it. */
  readonly split?: SplitOptions | ((doc: Doc) => readonly string[]);
  /** Sorts more hits than asked for again, more carefully, and keeps the best. */
  readonly rank?: Ranker;
};

// The names of our own values, next to those of the document.
const own = { doc: '_doc', part: '_part', text: '_text' } as const;

function hit({ data, score }: Match): Hit {
  const { [own.doc]: doc, [own.part]: part, [own.text]: text, ...rest } = data;
  return { doc: String(doc), part: Number(part), text: String(text), score, data: rest };
}

/**
 * Makes documents searchable. Pass it to an app as a dependency, so a tool can
 * limit what is found to what the current user may see.
 *
 * @param opts - The model that turns texts into vectors, and where they are kept.
 * @returns Functions to add, find and delete.
 *
 * @example
 * ```ts
 * const docs = createSearch({ embedder, vectors, split: { markdown: true } });
 * await docs.add([{ id: "guide", text, data: { team: "sales" } }]);
 *
 * const search = tool({
 *   id: "search",
 *   name: "Search",
 *   description: "Searches the company handbook",
 *   input: z.object({ query: z.string() }),
 *   needs: ["docs", "session"],
 *   run: async ({ input, deps, signal }) =>
 *     deps.docs.find(input.query, { where: { team: deps.session.team }, signal }),
 * });
 * ```
 */
export function createSearch(opts: SearchOptions): Search {
  const { embedder, vectors, rank, split: how = {} } = opts;
  const cut =
    typeof how === 'function' ? how : ({ text }: Doc): readonly string[] => split(text, how);
  const never = new AbortController().signal;

  const search: Search = {
    add: async (docs, { signal = never } = {}) => {
      // A later document with the same id wins.
      const all = new Map(docs.map((doc) => [doc.id, doc]));
      const pieces = [...all.values()].flatMap((doc) =>
        cut(doc).map((text, part) => ({ doc, text, part })),
      );
      // Embedded first, so a failure leaves the old version in place.
      const list = await embedder.embed(
        pieces.map(({ text }) => text),
        signal,
      );
      const items = pieces.map(({ doc, text, part }, at): Vector => {
        const data = { ...doc.data, [own.doc]: doc.id, [own.part]: part, [own.text]: text };
        return { id: `${doc.id}#${part}`, vector: list[at] ?? [], data };
      });
      await Promise.all([...all.keys()].map(async (id) => search.delete(id)));
      await vectors.set(items);
    },
    find: async (query, { top = cfg.top, score = 0, where = {}, signal = never } = {}) => {
      const [vector] = await embedder.embed([query], signal);
      const found = vector
        ? await vectors.find({ vector, where, top: rank ? top * cfg.wider : top })
        : [];
      const hits = found.map((item) => hit(item));
      const sorted = rank && hits.length > 0 ? await rank(query, hits, signal) : hits;
      return sorted.filter((item) => item.score >= score).slice(0, top);
    },
    delete: async (id) => vectors.delete({ [own.doc]: id }),
  };
  return search;
}
