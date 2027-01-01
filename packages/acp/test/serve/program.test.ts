import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { PROTOCOL_VERSION, client, methods, ndJsonStream } from '@agentclientprotocol/sdk';
import { describe, expect, onTestFinished, test } from 'vitest';

describe('a program that an editor starts', () => {
  test('talks over its input and output, and ends when the editor does', async () => {
    const code = "import { main } from '#test/program'; await main();";
    const args = ['--input-type=module', '--eval', code];
    const child = spawn(process.execPath, args, {
      cwd: path.join(import.meta.dirname, '../..'),
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    onTestFinished(() => {
      child.kill();
    });
    const ended = once(child, 'exit');
    const said: unknown[] = [];
    const { agent } = client({ name: 'editor' })
      .onNotification(methods.client.session.update, ({ params }) => {
        said.push(params.update);
      })
      .connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));
    await agent.request(methods.agent.initialize, { protocolVersion: PROTOCOL_VERSION });
    const { sessionId } = await agent.request(methods.agent.session.new, {
      cwd: import.meta.dirname,
      mcpServers: [],
    });
    await agent.request(methods.agent.session.prompt, {
      sessionId,
      prompt: [{ type: 'text', text: 'Hi' }],
    });
    child.stdin.end();

    await ended;

    expect(child.exitCode).toBe(0);
    expect(JSON.stringify(said)).toContain('program');
  });
});
