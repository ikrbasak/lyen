import path from 'node:path';
import { SandboxError } from '#src/error';

export function outside(name: string): SandboxError {
  return new SandboxError('outside', `This path leaves the work folder: ${name}`);
}

// Where a path is from the work folder on. Programs print whole paths, so those work too. This
// looks at the text only, so links have to be checked where the files are.
export function place(root: string, name: string): string {
  const res = path.posix.relative(root, path.posix.resolve(root, name));
  if (name.includes('\0') || res === '..' || res.startsWith('../')) {
    throw outside(name);
  }
  return res === '' ? '.' : res;
}

// The work folder itself cannot be removed or written.
export function entry(root: string, name: string): string {
  const res = place(root, name);
  if (res === '.') {
    throw new SandboxError('type', 'This is the work folder itself');
  }
  return res;
}
