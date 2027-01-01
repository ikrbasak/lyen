import { PassThrough, Writable } from 'node:stream';
import { mockModel } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { boot, held } from '#test/app';
import { recorder } from '#test/log';
import { open, say, wire } from '#test/raw';

const work = [{ name: 'work', input: 'a' }];

describe('editors that go away', () => {
  test('stops the work when the editor closes its side', async () => {
    const { hook, begun, ended } = held();
    const site = boot({ model: mockModel([work]), hook });
    site.work();
    const peer = wire(site);
    peer.send(1, 'session/prompt', say(await open(peer), 'a'));
    await begun;
    peer.input.end();
    await peer.served;

    await expect(ended).resolves.toBe('stopped');
  });

  test('stops when the app says so, also if the editor is silent', async () => {
    const { hook, begun, ended } = held();
    const site = boot({ model: mockModel([work]), hook });
    site.work();
    const over = new AbortController();
    const peer = wire(site, { signal: over.signal });
    peer.send(1, 'session/prompt', say(await open(peer), 'a'));
    await begun;
    over.abort();
    await peer.served;

    await expect(ended).resolves.toBe('stopped');
  });

  test.for([new Error('EPIPE'), undefined])('survives an output that broke: %s', async (cause) => {
    const { hook, begun, ended } = held();
    const { log, lines } = recorder();
    const site = boot({ model: mockModel([work]), hook, log });
    site.work();
    const peer = wire(site);
    peer.send(1, 'session/prompt', say(await open(peer), 'a'));
    await begun;
    peer.output.destroy(cause);
    await peer.served;

    await expect(ended).resolves.toBe('stopped');
    expect(lines.join('')).toContain('The editor does not read any more');
  });

  test('waits for an editor that reads slowly', async () => {
    const site = boot({ model: mockModel([]) });
    const input = new PassThrough();
    const got: string[] = [];
    const kept: number[] = [];
    const output = new Writable({
      highWaterMark: 1,
      write: (chunk, _encoding, done): void => {
        got.push(String(chunk));
        kept.push(output.writableLength);
        setImmediate(done);
      },
    });
    const served = site.server.serve({ input, output });
    for (let id = 0; id < 20; id += 1) {
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'initialize' })}\n`);
    }
    input.end();
    await served;

    expect(got).toHaveLength(20);
    // The output never has to keep more than one message.
    expect(Math.max(...kept)).toBeLessThan(2 * String(got[0]).length);
  });

  test('ends although the editor never reads', async () => {
    const site = boot({ model: mockModel([]) });
    const over = new AbortController();
    const wrote = Promise.withResolvers<boolean>();
    const output = new Writable({
      highWaterMark: 1,
      write: (): void => {
        wrote.resolve(true);
      },
    });
    const input = new PassThrough();
    const served = site.server.serve({ input, output, signal: over.signal });
    input.write('{"jsonrpc":"2.0","id":1,"method":"initialize"}\n');
    await wrote.promise;
    over.abort();

    await expect(served).resolves.toBeUndefined();
  });
});
