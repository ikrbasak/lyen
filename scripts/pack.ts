// Typechecks and runs a project outside the workspace that has installed the packed packages, or
// with a version, such as `0.1.0`, those from npm.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { again } from '#scripts/again';
import { provider, source } from '#scripts/programs';

const root = path.join(import.meta.dirname, '..');
const { positionals } = parseArgs({ allowPositionals: true });
const [version] = positionals;
const dir = mkdtempSync(path.join(tmpdir(), 'lyen-pack-'));
const versions = {
  typescript: '7.1.2',
  zod: '4.6.7',
  '@opentelemetry/api': '1.10.0',
  'playwright-core': '1.66.1',
  '@ai-sdk/openai': '4.0.145',
  '@ai-sdk/anthropic': '4.0.129',
};

const names = [
  'core',
  'ai-sdk',
  'sqlite',
  'postgres',
  'redis',
  'evals',
  'rag',
  'files',
  'sandbox',
  'browser',
  'chat',
  'otel',
  'skills',
  'mcp',
  'a2a',
  'acp',
  'voice',
];

function run(cmd: string, args: string[], cwd: string): void {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd, stdio: 'inherit' });
}

const needed = ['LICENSE', 'README.md', 'dist/index.d.mts', 'dist/index.mjs', 'package.json'];

// Only what users need may be published: no sources, tests or configs.
function inspect(name: string): void {
  const list = execFileSync('tar', ['-tzf', path.join(dir, `${name}.tgz`)], { encoding: 'utf8' });
  const files = list
    .trim()
    .split('\n')
    .map((file) => file.replace(/^package\//u, ''));
  const missing = needed.filter((file) => !files.includes(file));
  const extra = files.filter(
    (file) => !needed.includes(file) && !/^dist\/[^/]+\.(?:mjs|mjs\.map|d\.mts)$/u.test(file),
  );
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(`@lyen/${name} lacks [${missing.join(', ')}] and has [${extra.join(', ')}]`);
  }
}

try {
  for (const name of version === undefined ? names : []) {
    run(
      'pnpm',
      ['--filter', `@lyen/${name}`, 'pack', '--out', path.join(dir, `${name}.tgz`)],
      root,
    );
    inspect(name);
    run('pnpm', ['exec', 'publint', 'run', path.join(dir, `${name}.tgz`), '--strict'], root);
  }
  const deps: Record<string, string> = { ...versions };
  for (const name of names) {
    deps[`@lyen/${name}`] = version ?? `file:./${name}.tgz`;
  }
  writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'consumer', private: true, type: 'module', dependencies: deps }),
  );
  mkdirSync(path.join(dir, 'skills', 'tone'), { recursive: true });
  writeFileSync(
    path.join(dir, 'skills', 'tone', 'SKILL.md'),
    '---\nname: tone\ndescription: How to write\n---\nBe kind.\n',
  );
  writeFileSync(path.join(dir, 'main.ts'), source);
  writeFileSync(path.join(dir, 'provider.ts'), provider);
  // A version that was published a moment ago is not everywhere at once.
  await again('npm install', () => {
    run('npm', ['install', '--no-audit', '--no-fund'], dir);
  });

  const flags = ['--strict', '--target', 'esnext', '--skipLibCheck', 'false', '--types', ''];
  const tsc = ['tsc', ...flags, 'main.ts'];
  run('npx', [...tsc, '--noEmit', '--module', 'preserve', '--moduleResolution', 'bundler'], dir);
  run('npx', [...tsc, '--declaration', '--module', 'nodenext'], dir);
  run('node', ['main.js'], dir);
  const loose = ['tsc', '--strict', '--target', 'esnext', '--skipLibCheck', '--module', 'nodenext'];
  run('npx', [...loose, 'provider.ts'], dir);
  run('node', ['provider.js'], dir);
  console.log('The packages are valid.');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
