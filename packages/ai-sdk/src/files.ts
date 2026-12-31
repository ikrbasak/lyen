import type {
  LanguageModelV4,
  LanguageModelV4FilePart,
  LanguageModelV4ToolResultPart,
} from '@ai-sdk/provider';
import type { FileBlock, ResultBlock } from '@lyen/core';

/**
 * Where the files in the results of tools go: into the `result` itself, into a
 * `message` after it, or to nobody. With `none`, the model reads a line that
 * says what is there.
 */
export type Place = 'result' | 'message' | 'none';

/** How a model gets the files in the results of tools. */
export type Sight = {
  readonly place: Place;
  /** Whether its provider opens an address itself. */
  readonly opens: (url: URL, media: string) => boolean;
};

// Those whose adapters write a picture into a result. Others would send it as text, or not at all.
const native = [
  /(?:^|\.)anthropic\.messages$/u,
  /^(?:openai|azure)\.responses$/u,
  /^amazon-bedrock$/u,
  /^google\./u,
  /^mistral\.chat$/u,
] as const;

function fits(pattern: string, media: string): boolean {
  return pattern === '*' || pattern === '*/*' || pattern === media
    ? true
    : pattern.endsWith('/*') && media.startsWith(pattern.slice(0, -1));
}

/**
 * Finds out how a model gets files.
 *
 * @param source - The model.
 * @param place - What the user chose, if anything.
 * @returns Where they go, and which addresses its provider opens.
 */
export async function sight(source: LanguageModelV4, place: Place | undefined): Promise<Sight> {
  const urls = Object.entries(await source.supportedUrls);
  const known = native.some((name) => name.test(source.provider));
  const res: Sight = {
    place: place ?? (known ? 'result' : 'message'),
    opens: (url, media) =>
      urls.some(
        ([pattern, all]) => fits(pattern, media) && all.some((rule) => url.href.search(rule) >= 0),
      ),
  };
  return res;
}

const inline = /^data:[^,]*;base64,/u;
const address = /^[a-z][a-z\d+.-]*:/iu;

type Sent = Pick<LanguageModelV4FilePart, 'type' | 'mediaType' | 'filename'> & {
  readonly data: { type: 'data'; data: string } | { type: 'url'; url: URL };
};

const images = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

// A provider can refuse a whole request for one file that it does not know, so
// only the kinds that all of them take are sent.
function sent({ data, media, name }: FileBlock, { place, opens }: Sight): Sent | undefined {
  if (
    place === 'none' ||
    !(images.has(media) || (media === 'application/pdf' && place === 'result'))
  ) {
    return undefined;
  }
  const about = {
    type: 'file',
    mediaType: media,
    ...(name !== undefined && { filename: name }),
  } as const;
  const text = data.replace(inline, '');
  if (!address.test(text)) {
    return { ...about, data: { type: 'data', data: text } };
  }
  const url = URL.parse(text);
  return url && opens(url, media) ? { ...about, data: { type: 'url', url } } : undefined;
}

function line({ data, media }: FileBlock): string {
  const place = /^https?:/iu.test(data) ? ` at ${data}` : '';
  return `[A file of type ${media}${place}, which you cannot see]`;
}

/**
 * Writes a file that no person has sent.
 *
 * @param block - The file.
 * @param to - How the model gets it.
 * @returns The file, or a line that says that there is one.
 */
export function made(block: FileBlock, to: Sight): Sent | { type: 'text'; text: string } {
  return sent(block, to) ?? { type: 'text', text: line(block) };
}

/** A result with files, the way one model gets it. */
export type Written = {
  readonly output: LanguageModelV4ToolResultPart['output'];
  /** What goes into a message after the results. */
  readonly after: readonly (Sent | { type: 'text'; text: string })[];
};

/**
 * Writes a result that has files.
 *
 * @param block - The result.
 * @param files - Its files.
 * @param to - How the model gets them.
 * @returns The result, and what follows it.
 */
export function write(block: ResultBlock, files: readonly FileBlock[], to: Sight): Written {
  const { id, data } = block;
  const parts = files.map((file) => ({ file, part: sent(file, to) }));
  const seen = parts.flatMap(({ part }) => (part ? [part] : []));
  const aside = to.place === 'message' && seen.length > 0;
  const text = [
    typeof data === 'string' ? data : (JSON.stringify(data) ?? 'null'),
    ...parts.flatMap(({ file, part }) => (part ? [] : [line(file)])),
    ...(aside ? [`[Files that you can see in the next message: ${seen.length}]`] : []),
  ].join('\n');
  if (seen.length === 0 || aside) {
    const after = aside ? [{ type: 'text', text: `Files of call ${id}:` } as const, ...seen] : [];
    return { output: { type: 'text', value: text }, after };
  }
  return { output: { type: 'content', value: [{ type: 'text', text }, ...seen] }, after: [] };
}
