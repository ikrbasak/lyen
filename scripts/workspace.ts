import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export const root = path.join(import.meta.dirname, '..');

export type Released = {
  readonly name: string;
  readonly version: string;
  readonly folder: string;
};

export function field(data: unknown, name: string): unknown {
  return typeof data === 'object' && data !== null
    ? new Map(Object.entries(data)).get(name)
    : undefined;
}

export function run(cmd: string, ...args: readonly string[]): void {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd: root, stdio: 'inherit' });
}

export function read(cmd: string, ...args: readonly string[]): string {
  return execFileSync(cmd, args, { cwd: root, encoding: 'utf8' });
}

export function released(): readonly Released[] {
  return readdirSync(path.join(root, 'packages')).flatMap((folder) => {
    const text = readFileSync(path.join(root, 'packages', folder, 'package.json'), 'utf8');
    const file: unknown = JSON.parse(text);
    const [name, version] = [String(field(file, 'name')), String(field(file, 'version'))];
    return field(file, 'private') === true ? [] : [{ name, version, folder }];
  });
}

export function lines(cmd: string, ...args: readonly string[]): readonly string[] {
  return read(cmd, ...args)
    .split('\n')
    .filter((line) => line !== '');
}
