// Installs the packed @lyen/core in a project outside the workspace, then
// typechecks and runs it with the official compiler, as a user of it would.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const dir = mkdtempSync(path.join(tmpdir(), 'lyen-pack-'));
const versions = { typescript: '7.1.2', zod: '4.6.7' };

const source = `
import { createKit, ValidationError } from "@lyen/core";
import type { App, Kit, Logger, Tool } from "@lyen/core";
import { z } from "zod";

type Deps = { db: { find(id: number): string }; redis: { get(key: string): string } };
const skip = (): void => {};
const log: Logger = { debug: skip, info: skip, warn: skip, error: skip, child: () => log };
const kit: Kit<Deps> = createKit<Deps>();

export const user = kit.tool({
  id: "get-user", name: "Get user", description: "Get user",
  input: z.object({ id: z.string().transform(Number) }),
  needs: ["db"],
  run: async ({ input, deps }) => {
    // @ts-expect-error redis is not in needs
    void (() => deps.redis);
    return deps.db.find(input.id);
  },
});
export const app: App<{ user: typeof user }> = kit.start({
  tools: { user },
  deps: { db: { find: (id) => \`user \${id}\` } },
  log,
});
// @ts-expect-error db is missing
kit.start({ tools: { user }, deps: {}, log });
export type Any = Tool<Deps, "db", typeof user.input, string>;

const res: string = await app.run("user", { id: "7" });
if (res !== "user 7") throw new Error(\`Unexpected result: \${res}\`);
// @ts-expect-error id must be a string
const err: unknown = await app.run("user", { id: 7 }).catch((error: unknown) => error);
if (!(err instanceof ValidationError)) throw new Error("Expected a ValidationError");
`;

function run(cmd: string, args: string[], cwd: string): void {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd, stdio: 'inherit' });
}

try {
  run('pnpm', ['--filter', '@lyen/core', 'pack', '--out', path.join(dir, 'core.tgz')], root);
  const deps = { '@lyen/core': 'file:./core.tgz', ...versions };
  writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'consumer', private: true, type: 'module', dependencies: deps }),
  );
  writeFileSync(path.join(dir, 'main.ts'), source);
  run('npm', ['install', '--no-audit', '--no-fund'], dir);

  const flags = ['--strict', '--target', 'esnext', '--skipLibCheck', 'false', '--types', ''];
  const tsc = ['tsc', ...flags, 'main.ts'];
  run('npx', [...tsc, '--noEmit', '--module', 'preserve', '--moduleResolution', 'bundler'], dir);
  run('npx', [...tsc, '--declaration', '--module', 'nodenext'], dir);
  run('node', ['main.js'], dir);
  console.log('The packed tarball is valid.');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
