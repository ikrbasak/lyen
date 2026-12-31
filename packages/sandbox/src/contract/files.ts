import { odd, text, why, whys } from '#src/contract/case';
import type { ContractCase } from '#src/contract/case';
import type { Sandbox } from '#src/sandbox';

const cfg = { part: 4, late: 8, beyond: 100, big: 300_000, few: 2, high: 255 } as const;

const digits = '0123456789';
const binary = [...new TextEncoder().encode('\0é\r\n\0'), cfg.high];
const away = ['..', '../x', '/etc/passwd', 'a/../../x', '/', 'x\0'] as const;

export const files: readonly ContractCase<Sandbox>[] = [
  {
    name: 'write and read, with new folders, any bytes and any name',
    run: async (box): Promise<unknown> => {
      await box.write('a/b/c.bin', Uint8Array.from(binary));
      await box.write('empty', '');
      const { data, size } = await box.read('a/b/c.bin');
      const names: unknown[] = [];
      for (const name of odd) {
        await box.write(`odd/${name}`, name);
        names.push(await text(box, `odd/${name}`));
      }
      const { items } = await box.list('odd');
      const found = new Set(items.map(({ path }) => path));
      const lost = odd.filter((name) => !found.has(`odd/${name}`));
      return { data: [...data], size, empty: await box.read('empty'), names, lost };
    },
    expected: {
      data: binary,
      size: binary.length,
      empty: { data: new Uint8Array(), size: 0 },
      names: odd,
      lost: [],
    },
  },
  {
    name: 'read a part of a file',
    run: async (box): Promise<unknown> => {
      await box.write('a', digits);
      const parts = [];
      for (const from of [0, cfg.late, cfg.beyond]) {
        const { data, size } = await box.read('a', { from, size: cfg.part });
        parts.push([new TextDecoder().decode(data), size]);
      }
      return parts;
    },
    expected: [
      ['0123', digits.length],
      ['89', digits.length],
      ['', digits.length],
    ],
  },
  {
    name: 'write replaces a file, and keeps that it can be run',
    run: async (box): Promise<unknown> => {
      await box.write('a.sh', '#!/bin/sh\necho a much longer first text');
      await box.run(['chmod', '755', 'a.sh']);
      await box.write('./a.sh', '#!/bin/sh\necho two');
      const { code, out } = await box.run(['./a.sh']);
      const { items } = await box.list('.');
      return { code, out, items };
    },
    expected: { code: 0, out: 'two\n', items: [{ path: 'a.sh', type: 'file' }] },
  },
  {
    name: 'a large file comes back whole',
    run: async (box): Promise<unknown> => {
      await box.write('big', 'é'.repeat(cfg.big));
      const res = await text(box, 'big');
      return [res.length, res.replaceAll('é', '')];
    },
    expected: [cfg.big, ''],
  },
  {
    name: 'list one folder or all below, sorted, without following links',
    run: async (box): Promise<unknown> => {
      await box.write('b/c/d', '');
      await box.write('b/skip/e', '');
      await box.write('a', '');
      await box.run(['ln', '-s', 'b', 'link']);
      const all = await box.list('.', { deep: true, skip: ['skip'] });
      const few = await box.list('.', { deep: true, max: cfg.few });
      return {
        one: await box.list('.'),
        all: all.items.map(({ path }) => path),
        linked: await box.list('link/c'),
        few: [few.items.length, few.more],
      };
    },
    expected: {
      one: {
        path: '.',
        items: [
          { path: 'a', type: 'file' },
          { path: 'b', type: 'folder' },
          { path: 'link', type: 'link' },
        ],
        more: false,
      },
      all: ['a', 'b', 'b/c', 'b/c/d', 'link'],
      linked: { path: 'b/c', items: [{ path: 'b/c/d', type: 'file' }], more: false },
      few: [cfg.few, true],
    },
  },
  {
    name: 'delete files, folders and links, but not what a link leads to',
    run: async (box): Promise<unknown> => {
      await box.write('a/b/c', '');
      await box.write('d', '');
      await box.write('e', 'kept');
      await box.run(['ln', '-s', 'e', 'link']);
      for (const path of ['a', 'd', 'link', 'missing', 'missing/too']) {
        await box.delete(path);
      }
      const { items } = await box.list('.');
      return [items, await text(box, 'e'), await why(box.delete('.'))];
    },
    expected: [[{ path: 'e', type: 'file' }], 'kept', 'type'],
  },
  {
    name: 'say why a file cannot be used',
    run: async (box): Promise<unknown> => {
      await box.write('dir/file', '');
      await box.run(['mkfifo', 'pipe']);
      return whys(
        box.read('nothing'),
        box.read('dir/file/more'),
        box.list('nothing'),
        box.read('dir'),
        box.read('pipe'),
        box.list('dir/file'),
        box.write('dir', ''),
        box.write('dir/file/more', ''),
      );
    },
    expected: ['missing', 'missing', 'missing', 'type', 'type', 'type', 'type', 'type'],
  },
  {
    name: 'a path cannot leave the folder',
    run: async (box): Promise<unknown> =>
      Promise.all(
        away.map(async (path) =>
          whys(box.read(path), box.write(path, 'x'), box.list(path), box.delete(path)),
        ),
      ),
    expected: away.map(() => ['outside', 'outside', 'outside', 'outside']),
  },
  {
    name: 'a link cannot lead out of the folder',
    run: async (box): Promise<unknown> => {
      await box.run(['ln', '-s', '/etc', 'dir']);
      await box.run(['ln', '-s', '/etc/passwd', 'file']);
      await box.run(['ln', '-s', 'dir/passwd', 'twice']);
      await box.run(['ln', '-s', '../new', 'new']);
      await box.run(['ln', '-s', 'loop', 'loop']);
      return [
        ...(await whys(box.read('dir/passwd'), box.read('file'), box.read('twice'))),
        ...(await whys(box.write('dir/x', ''), box.write('file', ''), box.write('dir/x/y', ''))),
        ...(await whys(box.list('dir'), box.delete('dir/passwd'))),
        ...(await whys(box.write('new', ''), box.read('loop'))),
      ];
    },
    expected: [
      'outside',
      'outside',
      'outside',
      'outside',
      'outside',
      'outside',
      'outside',
      'outside',
      'missing',
      'missing',
    ],
  },
  {
    name: 'a link inside the folder works',
    run: async (box): Promise<unknown> => {
      await box.write('dir/a', 'one');
      await box.run(['ln', '-s', 'dir', 'near']);
      await box.run(['ln', '-s', '../dir/a', 'dir/file']);
      await box.write('near/file', 'two');
      const { items } = await box.list('dir');
      return [await text(box, 'near/a'), items];
    },
    expected: [
      'two',
      [
        { path: 'dir/a', type: 'file' },
        { path: 'dir/file', type: 'link' },
      ],
    ],
  },
];
