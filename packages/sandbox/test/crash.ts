import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { execPath } from 'node:process';
import { image, limits } from '#test/boxes';

const program = `
import { docker, unsandboxed } from '#src/index';
const { folder, opts } = JSON.parse(process.argv.at(-1));
const box = folder ? unsandboxed({ folder }) : await docker(opts).open('a');
await box.write('kept', '');
await box.run(['sh', '-c', 'echo begun; while :; do date > alive; sleep 0.1; done'], {
  output: ({ text }) => process.stdout.write(text),
});
`;

// Runs a program in a process that crashes while the program goes on.
export async function crash(
  where: { readonly folder: string } | { readonly prefix: string },
): Promise<void> {
  const data = JSON.stringify({ ...where, opts: { ...where, image, limits } });
  const child = spawn(execPath, ['--input-type=module', '--eval', program, data], {
    cwd: path.join(import.meta.dirname, '..'),
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const ended = once(child, 'close');
  await Promise.race([once(child.stdout, 'data'), ended]);
  child.kill('SIGKILL');
  await ended;
}
