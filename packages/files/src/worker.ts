// Runs in a thread of its own, so that no file can block or stop the app.
import { parentPort } from 'node:worker_threads';
import { clean } from '#src/clean';
import { layout } from '#src/layout';
import type { Order, Page, Reply } from '#src/reply';
import { load } from '#src/unpdf';

async function read({ data, password }: Order): Promise<Reply> {
  const kit = await load('unpdf');
  const pdf = await kit.getDocumentProxy(data, {
    verbosity: 0,
    ...(password === undefined ? {} : { password }),
  });
  const { info } = await kit.getMeta(pdf);
  const pages: Page[] = [];
  for (let page = 1; page <= pdf.numPages; page += 1) {
    const { items } = await kit.extractTextItems(pdf, { pages: [page] });
    pages.push({ page, text: layout(items.flat()) });
  }
  return { title: clean(info.Title ?? '').trim(), pages };
}

function problem(error: unknown, password: string | undefined): Reply {
  if (error instanceof Error && error.name === 'PasswordException') {
    const message = password === undefined ? 'The PDF needs a password' : 'The password is wrong';
    return { reason: 'locked', message };
  }
  const text = error instanceof Error ? error.message : String(error);
  return { reason: 'damaged', message: `The PDF cannot be read: ${text}` };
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
