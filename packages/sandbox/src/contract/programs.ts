import { odd, why, whys } from '#src/contract/case';
import type { ContractCase } from '#src/contract/case';
import type { Sandbox } from '#src/sandbox';

const cfg = { max: 1000, short: 400, long: 20_000, unknown: 127 } as const;

const fakes = ['no-such-program', 'eval', '-x', 'A=1'] as const;

export const programs: readonly ContractCase<Sandbox>[] = [
  {
    name: 'run gives the code and both outputs, and a program uses the files',
    run: async (box): Promise<unknown> => {
      await box.write('a', 'hi');
      return [
        await box.run(['cat', 'a']),
        await box.run(['sh', '-c', 'echo out; echo err >&2; exit 7']),
      ];
    },
    expected: [
      { code: 0, out: 'hi', err: '' },
      { code: 7, out: 'out\n', err: 'err\n' },
    ],
  },
  {
    name: 'arguments stay as they are',
    run: async (box): Promise<unknown> => {
      const { out } = await box.run(['printf', '%s|', '', ...odd]);
      return out;
    },
    expected: ['', ...odd, ''].join('|'),
  },
  {
    name: 'only programs run, and no commands of a shell',
    run: async (box): Promise<unknown> => {
      const codes: number[] = [];
      for (const command of fakes) {
        const { code } = await box.run([command, 'echo hi']);
        codes.push(code);
      }
      return codes;
    },
    expected: fakes.map(() => cfg.unknown),
  },
  {
    name: 'a program has no input to wait for',
    run: async (box): Promise<unknown> => box.run(['cat']),
    expected: { code: 0, out: '', err: '' },
  },
  {
    name: 'output comes while the program runs',
    run: async (box): Promise<unknown> => {
      const pieces: string[] = [];
      const seen = Promise.withResolvers<string>();
      const work = box.run(['sh', '-c', 'echo first; while [ ! -e go ]; do sleep 0.1; done'], {
        output: ({ from, text: piece }) => {
          pieces.push(from, piece);
          seen.resolve(piece);
        },
      });
      await seen.promise;
      await box.write('go', '');
      const { code } = await work;
      return [pieces, code];
    },
    expected: [['out', 'first\n'], 0],
  },
  {
    name: 'a program that ignores signals is stopped at its time, with all it started',
    run: async (box): Promise<unknown> => {
      const loop = 'trap "" TERM INT HUP; echo begun; (while :; do date > alive; sleep 0.1; done)';
      const { out, stopped } = await box.run(['sh', '-c', loop], { timeout: cfg.short });
      await box.delete('alive');
      await box.run(['sleep', '0.5']);
      return { out, stopped, after: await why(box.read('alive')) };
    },
    expected: { out: 'begun\n', stopped: 'time', after: 'missing' },
  },
  {
    name: 'endless output is cut and stopped',
    run: async (box): Promise<unknown> => {
      const { out, stopped } = await box.run(['yes'], { max: cfg.max, timeout: cfg.long });
      return [out.length, stopped];
    },
    expected: [cfg.max, 'output'],
  },
  {
    name: 'a signal stops a program, also before it began',
    run: async (box): Promise<unknown> => {
      const early = AbortSignal.abort(new Error('early'));
      const late = new AbortController();
      const reason = new Error('late');
      const command = ['sh', '-c', 'echo begun; sleep 0.8; echo > alive'] as const;
      const work = box.run(command, {
        signal: late.signal,
        output: () => {
          late.abort(reason);
        },
      });
      const res = await whys(box.run(command, { signal: early }), work);
      await box.run(['sleep', '1']);
      return [...res.map(String), await why(box.read('alive'))];
    },
    expected: ['Error: early', 'Error: late', 'missing'],
  },
  {
    name: 'what a program leaves running ends with it',
    run: async (box): Promise<unknown> => {
      const { code } = await box.run(['sh', '-c', '(sleep 0.8; echo > alive) & exit 0']);
      await box.run(['sleep', '1']);
      return [code, await why(box.read('alive'))];
    },
    expected: [0, 'missing'],
  },
  {
    name: 'several programs run at the same time, and stopping one leaves the others',
    run: async (box): Promise<unknown> => {
      const [short, long] = await Promise.all([
        box.run(['sleep', '5'], { timeout: cfg.short }),
        box.run(['sh', '-c', 'sleep 1; echo done']),
      ]);
      return [short.stopped, long];
    },
    expected: ['time', { code: 0, out: 'done\n', err: '' }],
  },
];
