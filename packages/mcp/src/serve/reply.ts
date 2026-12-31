import { isattached } from '@lyen/core';
import type { FileBlock } from '@lyen/core';
import type { CallToolResult, ContentBlock } from '@modelcontextprotocol/server';
import { isbag } from '#src/serve/desk';

function written(data: unknown): string {
  return typeof data === 'string' ? data : (JSON.stringify(data) ?? '');
}

/**
 * Writes what a tool showed as a text, without its files.
 *
 * @param seen - What its `show` returned, or its result.
 * @returns The text.
 */
export function textof(seen: unknown): string {
  return written(isattached(seen) ? (seen.data ?? 'Done') : seen);
}

function piece({ data, media: mimeType, name = 'file' }: FileBlock, at: number): ContentBlock {
  // Base64 has no colon.
  if (data.includes(':')) {
    return { type: 'resource_link', uri: data, name, mimeType };
  }
  const [kind] = mimeType.split('/');
  if (kind === 'image' || kind === 'audio') {
    return { type: kind, data, mimeType };
  }
  const uri = `attachment:${at}/${encodeURIComponent(name)}`;
  return { type: 'resource', resource: { uri, blob: data, mimeType } };
}

/**
 * Writes what a tool showed as the result of a call.
 *
 * @param seen - What its `show` returned, or its result.
 * @returns The result for the client.
 */
export function reply(seen: unknown): CallToolResult {
  const { data, files } = isattached(seen) ? seen : { data: seen, files: [] };
  return {
    content: [{ type: 'text', text: textof(seen) }, ...files.map((file, at) => piece(file, at))],
    ...(isbag(data) && { structuredContent: { ...data } }),
  };
}
