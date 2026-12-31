import path from 'node:path';
import type { Turn } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { call, create, play } from '#test/play';

describe('sandbox tools for files', () => {
  test('an agent writes, runs, reads, changes, lists and finds', async () => {
    await using own = await create();
    const res = await play(
      own,
      call('write', { path: 'src/a.sh', text: 'echo one\necho two\n' }),
      call('run', { program: 'sh', args: ['src/a.sh'] }),
      call('edit', { path: 'src/a.sh', old: 'two', new: '$& $1' }),
      call('read', { path: 'src/a.sh' }),
      call('list', { deep: true }),
      call('search', { text: String.raw`ONE|\$&`, regex: true }),
      call('search', { name: '*.sh', path: 'src' }),
    );

    expect(res).toStrictEqual([
      [{ path: 'src/a.sh' }],
      ['[Exit code 0.]\none\ntwo\n'],
      [{ path: 'src/a.sh', count: 1 }],
      ['[Lines 1 to 2 of 2.]\necho one\necho $& $1\n'],
      ['src/\nsrc/a.sh'],
      [{ hits: [{ path: 'src/a.sh', line: 2, text: 'echo $& $1' }], more: false }],
      [{ hits: [{ path: 'src/a.sh' }], more: false }],
    ]);
  });

  test('a line that is too long can be read to its end', async () => {
    await using own = await create({ limits: { show: 10 } });
    await own.box.write('a', `short\n${'0123456789'.repeat(2)}abc\nend`);
    const res = await play(
      own,
      call('read', { path: 'a' }),
      call('read', { path: 'a', line: 2 }),
      call('read', { path: 'a', line: 2, column: 11 }),
      call('read', { path: 'a', line: 2, column: 21 }),
      call('read', { path: 'a', line: 9 }),
    );

    expect(res.flat()).toStrictEqual([
      '[Lines 1 to 1 of 3. Go on with line 2.]\nshort\n',
      '[Lines 2 to 2 of 3. Go on with line 2 and column 11.]\n0123456789',
      '[Lines 2 to 2 of 3. Go on with line 2 and column 21.]\n0123456789',
      '[Lines 2 to 3 of 3.]\nabc\nend',
      'The file has only 3 lines',
    ]);
  });

  test('changes that come at once all happen', async () => {
    await using own = await create();
    await own.box.write('a', 'one two three');
    await play(own, [
      { name: 'edit', input: { path: 'a', old: 'one', new: '1' } },
      { name: 'edit', input: { path: './a', old: 'two', new: '2' } },
      { name: 'edit', input: { path: 'a', old: 'three', new: '3' } },
    ]);
    const { data } = await own.box.read('a');

    expect(new TextDecoder().decode(data)).toBe('1 2 3');
  });

  test('an edit needs exactly one place, unless all are meant', async () => {
    await using own = await create();
    await own.box.write('a', 'x x');
    await own.box.write('b', Uint8Array.from([255, 0]));
    const res = await play(
      own,
      call('edit', { path: 'a', old: 'y', new: 'z' }),
      call('edit', { path: 'a', old: '', new: 'z' }),
      call('edit', { path: 'a', old: 'x', new: 'z' }),
      call('edit', { path: 'a', old: 'x', new: 'z', all: true }),
      call('edit', { path: 'b', old: 'x', new: 'z' }),
    );

    expect(res.flat()).toStrictEqual([
      expect.stringContaining('does not have this text'),
      expect.stringContaining('does not have this text'),
      expect.stringContaining('2 times'),
      { path: 'a', count: 2 },
      'This file has no text: b',
    ]);
  });

  test('no tool for files leaves the folder', async () => {
    await using own = await create();
    await own.box.run(['ln', '-s', '/etc', 'link']);
    const paths = ['../x', '/etc/hosts', 'link/hosts'];
    const res = await play(
      own,
      ...paths.map((one): Turn => [
        { name: 'read', input: { path: one } },
        { name: 'write', input: { path: one, text: 'x' } },
        { name: 'edit', input: { path: one, old: 'a', new: 'b' } },
        { name: 'list', input: { path: path.dirname(one) } },
        { name: 'search', input: { path: path.dirname(one), text: 'localhost' } },
      ]),
      call('search', { text: 'localhost' }),
    );

    expect(res.slice(0, -1).flat()).toStrictEqual(
      Array.from({ length: 15 }, (): unknown => expect.stringContaining('leaves the work folder')),
    );
    expect(res.at(-1)).toStrictEqual([{ hits: [], more: false }]);
  });

  test('a search takes flags as text, skips folders, and says what is wrong', async () => {
    await using own = await create();
    await own.box.write('node_modules/a', '-rf');
    await own.box.write('b', '-rf');
    await own.box.write('many', '-x\n'.repeat(150));
    const res = await play(
      own,
      call('search', { text: '-rf' }),
      call('search', { text: '-rf', path: 'node_modules' }),
      call('search', { text: '-x' }),
      call('search', { text: '(', regex: true }),
      call('search', {}),
      call('list', { deep: true }),
      call('list', {}),
    );

    expect(res.flat()).toMatchObject([
      { hits: [{ path: 'b', line: 1, text: '-rf' }], more: false },
      { hits: [{ path: 'node_modules/a' }] },
      { more: true },
      expect.stringContaining('The search failed'),
      'Expected `text`, `name` or both',
      'b\nmany',
      'b\nmany\nnode_modules/',
    ]);
  });

  test.each([
    ['run', { args: [] }],
    ['run', { program: 'ls', args: '-l' }],
    ['read', { path: 'a', line: 0 }],
    ['write', { path: 'a' }],
    ['edit', { path: 'a', old: 1, new: 'b' }],
    ['list', { deep: 'yes' }],
    ['search', 'text'],
  ] as const)('%s refuses input of another shape', async (name, input) => {
    await using own = await create();
    const res = await own.tools[name].input['~standard'].validate(input);

    expect(res.issues?.length).toBeGreaterThan(0);
  });
});
