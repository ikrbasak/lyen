// Runs in a thread of its own, so that no file can block or stop the app.
import { parentPort } from 'node:worker_threads';
import { clean } from '#src/clean';
import { FileError } from '#src/error';
import { layout } from '#src/layout';
import { document } from '#src/office/document';
import { open } from '#src/office/pack';
import { sheets } from '#src/office/sheets';
import { slides } from '#src/office/slides';
import type { Found, Order, Page, Reply } from '#src/reply';
import { load } from '#src/unpdf';

async function pdf({ data, password }: Order): Promise<Found> {
  const kit = await load('unpdf');
  const file = await kit.getDocumentProxy(data, {
    verbosity: 0,
    ...(password === undefined ? {} : { password }),
  });
  const { info } = await kit.getMeta(file);
  const pages: Page[] = [];
  for (let page = 1; page <= file.numPages; page += 1) {
    const { items } = await kit.extractTextItems(file, { pages: [page] });
    pages.push({ page, text: layout(items.flat()) });
  }
  return { title: clean(info.Title ?? '').trim(), pages };
}

const office = { docx: document, pptx: slides, xlsx: sheets } as const;

async function read(order: Order): Promise<Found> {
  if (order.kind === 'pdf') {
    return pdf(order);
  }
  const pack = await open(order.data);
  return { title: await pack.title(), pages: await office[order.kind](pack) };
}

// What is said after the name of the file.
function problem(error: unknown, password: string | undefined): Reply {
  if (error instanceof FileError) {
    return { reason: error.reason, message: error.message };
  }
  if (error instanceof Error && error.name === 'PasswordException') {
    const message = password === undefined ? 'needs a password' : 'needs another password';
    return { reason: 'locked', message };
  }
  const text = error instanceof Error ? error.message : String(error);
  // A text that is longer than a text can be.
  return error instanceof RangeError
    ? { reason: 'limit', message: `is too large: ${text}` }
    : { reason: 'damaged', message: `cannot be read: ${text}` };
}

async function reply(order: Order): Promise<Reply> {
  try {
    return await read(order);
  } catch (error) {
    return problem(error, order.password);
  }
}

function isorder(value: unknown): value is Order {
  return typeof value === 'object' && value !== null && 'data' in value;
}

async function answer(order: unknown): Promise<void> {
  if (isorder(order)) {
    // The list is of what is moved instead of copied.
    parentPort?.postMessage(await reply(order), []);
  }
}

parentPort?.once('message', (order: unknown) => {
  void answer(order);
});
