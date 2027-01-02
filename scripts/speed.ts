// Compares the speed of the packages with the newest stable version on npm, on the same machine, and
// fails if something got much slower. So it needs no numbers of an earlier day or another machine.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { again } from '#scripts/again';
import { cases } from '#scripts/cases';
import { run } from '#scripts/workspace';

const cfg = {
  // A case that looks slower is measured more often, because another program can slow one round down.
  rounds: { least: 3, most: 12 },
  // How many times as long something may take.
  limit: 1.5,
  // Differences below this many milliseconds are noise.
  noise: 0.02,
  packages: ['core', 'sqlite'],
  zod: '4.6.7',
  digits: { time: 3, change: 2 },
} as const;

type Times = ReadonlyMap<string, number>;

const dir = mkdtempSync(path.join(tmpdir(), 'lyen-speed-'));

async function install(side: string, from: (name: string) => string): Promise<string> {
  const cwd = path.join(dir, side);
  mkdirSync(cwd);
  const own = cfg.packages.map((name) => [`@lyen/${name}`, from(name)] as const);
  const dependencies = { ...Object.fromEntries(own), zod: cfg.zod };
  const about = { name: side, private: true, type: 'module', dependencies };
  writeFileSync(path.join(cwd, 'package.json'), JSON.stringify(about));
  writeFileSync(path.join(cwd, 'cases.js'), cases);
  await again('npm install', () => {
    execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd, stdio: 'inherit' });
  });
  return cwd;
}

// Each round is a process of its own, so that neither side is faster because of the other one.
function measure(cwd: string): Times {
  const text = execFileSync('node', ['cases.js'], { cwd, encoding: 'utf8' });
  const all: unknown = JSON.parse(text);
  return new Map(Object.entries(all ?? {}).map(([name, time]) => [name, Number(time)]));
}

// The fastest round is the one that other programs have disturbed least.
function best(one: Times, two: Times): Times {
  return new Map([...two].map(([name, time]) => [name, Math.min(time, one.get(name) ?? time)]));
}

function slower(before: Times, now: Times): readonly string[] {
  return [...now].flatMap(([name, time]) => {
    const old = before.get(name) ?? time;
    return time > old * cfg.limit && time - old > cfg.noise ? [name] : [];
  });
}

function compare(old: string, fresh: string): void {
  let before: Times = new Map();
  let now: Times = new Map();
  let bad: readonly string[] = [];
  for (let round = 1; round <= cfg.rounds.most; round += 1) {
    before = best(before, measure(old));
    now = best(now, measure(fresh));
    bad = slower(before, now);
    if (round >= cfg.rounds.least && bad.length === 0) {
      break;
    }
  }
  console.table(
    [...now].map(([name, time]) => {
      const past = before.get(name) ?? time;
      const change = `${(time / past).toFixed(cfg.digits.change)}x`;
      return {
        name,
        latest: past.toFixed(cfg.digits.time),
        now: time.toFixed(cfg.digits.time),
        change,
      };
    }),
  );
  if (bad.length > 0) {
    throw new Error(
      `More than ${cfg.limit} times as slow as the latest version: ${bad.join('; ')}`,
    );
  }
}

// After a breaking change, the newest stable version cannot run the cases until the next one is out.
function runs(cwd: string): boolean {
  try {
    measure(cwd);
    return true;
  } catch (error) {
    console.warn(`::warning::The latest version cannot run the cases: ${String(error)}`);
    return false;
  }
}

try {
  for (const name of cfg.packages) {
    run('pnpm', '--filter', `@lyen/${name}`, 'pack', '--out', path.join(dir, `${name}.tgz`));
  }
  const [old, fresh] = await Promise.all([
    install('latest', () => 'latest'),
    install('now', (name) => `file:../${name}.tgz`),
  ]);
  measure(fresh);
  if (runs(old)) {
    compare(old, fresh);
    console.log('Nothing got much slower.');
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
