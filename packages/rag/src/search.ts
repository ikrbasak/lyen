import type { Embedder, Keywords, Match, Text, Vector, Vectors } from '@lyen/core';
import { embed } from '#src/embed';
import type { EmbedOptions } from '#src/embed';
import { merge, relative, settle } from '#src/merge';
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

/** A document with numbered pages, such as a PDF. No piece goes over the end of a page. */
export type Paged = Omit<Doc, 'text'> & {
  readonly pages: readonly { readonly page: number; readonly text: string }[];
};

/** A piece of a document that fits a question. */
export type Hit = {
  /** The id of the document. */
  readonly doc: string;
  /** The position of the piece in the document. */
  readonly part: number;
  /** The page it is on, if the document has pages. */
  readonly page?: number;
  readonly text: string;
  /**
   * How well it fits. Higher is better, and what it means depends on the search:
   *
   * - By meaning: how close the piece is to the question. 1 is the same, and 0 has nothing in common.
   * - By keywords: compared with the best hit, which has 1. It says nothing about how good that one is.
   * - By both: its places in the two lists. 1 is the first in both, and about 0.5 the first in one.
   * - With `rank`: what the ranker gave it, from 0 to 1 for `ranker`.
   */
  readonly score: number;
  readonly data: Vector['data'];
};

/** What to find. */
export type FindOptions = {
  /** The most hits to return. 5 by default. */
  readonly top?: number;
  /** Only hits with at least this score, which means something else for each kind of search. See {@link Hit}. */
  readonly score?: number;
  /** Only documents whose data has all of these values. */
  readonly where?: Vector['data'];
  readonly signal?: AbortSignal;
};

/** Documents that can be searched. */
export type Search = {
  /**
   * Cuts, embeds and stores documents, replacing those with the same id. If a
   * database fails, it rejects, and the documents may be missing or be found in
   * only one of two ways until you add them again.
   */
  add(docs: readonly (Doc | Paged)[], opts?: { readonly signal?: AbortSignal }): Promise<void>;
  /** Returns the pieces that fit the question, the best first. */
  find(query: string, opts?: FindOptions): Promise<readonly Hit[]>;
  /** Removes a document. Does nothing if it is not there. */
  delete(id: string): Promise<void>;
};

/** What {@link createSearch} takes: an embedder with vectors, keywords, or all of them. */
export type SearchOptions = {
  /** How to cut documents, or a function that does it. It gets each page on its own. */
  readonly split?: SplitOptions | ((doc: Doc) => readonly string[]);
  /** Sorts more hits than asked for again, more carefully, and keeps the best. */
  readonly rank?: Ranker;
} & (
  | ({
      readonly embedder: Embedder;
      /** Finds pieces by meaning. Use one set of vectors for nothing else. */
      readonly vectors: Vectors;
      /** Finds pieces by the words too, such as names and codes. Use one set of keywords for nothing else. */
      readonly keywords?: Keywords;
    } & Omit<EmbedOptions, 'signal'>)
  | {
      readonly embedder?: never;
      readonly vectors?: never;
      readonly keywords: Keywords;
      readonly retry?: never;
      readonly cached?: never;
      readonly log?: never;
    }
);

// The names of the values of this package, next to those of the document.
const own = { doc: '_doc', part: '_part', page: '_page', text: '_text' } as const;

function hit({ data, score }: Match): Hit {
  const { [own.doc]: doc, [own.part]: part, [own.page]: page, [own.text]: text, ...rest } = data;
  const res: Hit = {
    doc: String(doc),
    part: Number(part),
    ...(page === undefined ? {} : { page: Number(page) }),
    text: String(text),
    score,
    data: rest,
  };
  return res;
}

type Piece = { readonly text: string; readonly page?: number };

function slice(doc: Doc | Paged, cut: (doc: Doc) => readonly string[]): readonly Piece[] {
  if (!('pages' in doc)) {
    return cut(doc).map((text) => ({ text }));
  }
  const { pages, ...rest } = doc;
  return pages.flatMap(({ page, text: whole }) =>
    cut({ ...rest, text: whole }).map((text) => ({ text, page })),
  );
}

// The same steps for each way to search.
type Index = {
  add(pieces: readonly Text[], signal: AbortSignal): Promise<() => Promise<void>>;
  find(query: Query): Promise<readonly Match[]>;
  delete(where: Vector['data']): Promise<void>;
};

type Query = {
  readonly text: string;
  readonly top: number;
  readonly where: Vector['data'];
  readonly signal: AbortSignal;
};

function meaning(embedder: Embedder, vectors: Vectors, opts: EmbedOptions): Index {
  const index: Index = {
    add: async (pieces, signal) => {
      const texts = pieces.map(({ text }) => text);
      const list = await embed(embedder, texts, { ...opts, signal });
      const items = pieces.map(({ id, data }, at): Vector => ({
        id,
        data,
        vector: list[at] ?? [],
      }));
      return async () => vectors.set(items);
    },
    find: async ({ text, signal, ...query }) => {
      const vector = await embed(embedder, text, { ...opts, signal });
      return vectors.find({ vector, ...query });
    },
    delete: async (where) => vectors.delete(where),
  };
  return index;
}

function wording(keywords: Keywords): Index {
  const index: Index = {
    add: async (pieces) => async () => keywords.set(pieces),
    find: async ({ text, top, where, signal }) => {
      signal.throwIfAborted();
      return relative(await keywords.find({ text, top, where }));
    },
    delete: async (where) => keywords.delete(where),
  };
  return index;
}

/**
 * Makes documents searchable by meaning, by keywords, or by both. Meaning finds
 * other words for the same thing, and keywords find names and codes. Pass it to
 * an app as a dependency, so a tool can limit what is found to what the current
 * user may see.
 *
 * @param opts - What to search with: `embedder` and `vectors`, `keywords`, or all three.
 * @returns Functions to add, find and delete.
 *
 * @example
 * ```ts
 * const docs = createSearch({ embedder, vectors, keywords, split: { markdown: true } });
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
  const { rank, split: how = {} } = opts;
  const cut =
    typeof how === 'function' ? how : ({ text }: Doc): readonly string[] => split(text, how);
  const never = new AbortController().signal;
  const indexes = [
    ...(opts.embedder ? [meaning(opts.embedder, opts.vectors, opts)] : []),
    ...(opts.keywords ? [wording(opts.keywords)] : []),
  ];
  const mixed = indexes.length > 1;

  const search: Search = {
    add: async (docs, { signal = never } = {}) => {
      // A later document with the same id wins.
      const all = new Map(docs.map((doc) => [doc.id, doc]));
      const items = [...all.values()].flatMap((doc) =>
        slice(doc, cut).map(({ text, page }, part): Text => {
          const place = { [own.doc]: doc.id, [own.part]: part, [own.text]: text };
          const data = {
            ...doc.data,
            ...place,
            ...(page === undefined ? {} : { [own.page]: page }),
          };
          return { id: `${doc.id}#${part}`, text, data };
        }),
      );
      // Embedded first, so a failure leaves the old version in place.
      const writes = await Promise.all(indexes.map(async (index) => index.add(items, signal)));
      // Removed everywhere first, so that no index has an old version next to a new one.
      await settle([...all.keys()].map(async (id) => search.delete(id)));
      await settle(writes.map(async (write) => write()));
    },
    find: async (query, { top = cfg.top, score = 0, where = {}, signal = never } = {}) => {
      const wide = rank || mixed ? top * cfg.wider : top;
      const lists = await Promise.all(
        indexes.map(async (index) => index.find({ text: query, top: wide, where, signal })),
      );
      const found = mixed ? merge(lists) : lists.flat();
      const hits = found.slice(0, rank ? wide : top).map((item) => hit(item));
      const sorted = rank && hits.length > 0 ? await rank(query, hits, signal) : hits;
      return sorted.filter((item) => item.score >= score).slice(0, top);
    },
    delete: async (id) => settle(indexes.map(async (index) => index.delete({ [own.doc]: id }))),
  };
  return search;
}
