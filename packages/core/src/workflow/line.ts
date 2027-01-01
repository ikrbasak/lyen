/** A list that can only get longer. Each one shares its start with the one it was made from. */
export type Line<TPart> = {
  readonly add: (part: TPart) => Line<TPart>;
  readonly all: () => readonly TPart[];
};

/**
 * Makes something when it is first needed, and only once.
 *
 * @param make - Makes it.
 * @returns A function that returns it.
 */
export function once<TData>(make: () => TData): () => TData {
  const now: { made?: { readonly data: TData } } = {};
  return () => {
    now.made ??= { data: make() };
    return now.made.data;
  };
}

type Link<TPart> = { readonly part: TPart; readonly before: Link<TPart> | undefined };

function read<TPart>(last: Link<TPart> | undefined): readonly TPart[] {
  const parts: TPart[] = [];
  for (let link = last; link; link = link.before) {
    parts.push(link.part);
  }
  return parts.toReversed();
}

// Nothing is copied before someone asks for the whole list.
function grow<TPart>(last?: Link<TPart>): Line<TPart> {
  const res: Line<TPart> = {
    add: (part) => grow({ part, before: last }),
    all: once(() => read(last)),
  };
  return res;
}

export function line<TPart>(): Line<TPart> {
  return grow<TPart>();
}
