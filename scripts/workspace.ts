import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';

export const root = path.join(import.meta.dirname, '..');

/** The published packages. Each is named after its folder. */
export const packages = readdirSync(path.join(root, 'packages'));

export function run(cmd: string, ...args: readonly string[]): void {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd: root, stdio: 'inherit' });
}

export function lines(cmd: string, ...args: readonly string[]): readonly string[] {
  const text = execFileSync(cmd, args, { cwd: root, encoding: 'utf8' });
  return text.split('\n').filter((line) => line !== '');
}
