/**
 * What went wrong in a sandbox:
 *
 * - `missing`: there is no such file or folder.
 * - `outside`: the path, or a link on the way, leaves the folder.
 * - `type`: it is a folder where a file is needed, the other way round, or no text.
 * - `denied`: the file or folder does not allow it.
 * - `large`: it is more than fits in one piece.
 * - `full`: there is no room for more files or programs.
 * - `match`: the text to replace is not there, or is there more than once.
 * - `lost`: the sandbox has ended, and its files are gone. Open it again for a new one.
 * - `down`: no sandbox can be started. `cause` has the details.
 */
export type Reason =
  | 'missing'
  | 'outside'
  | 'type'
  | 'denied'
  | 'large'
  | 'full'
  | 'match'
  | 'lost'
  | 'down';

/**
 * Thrown when a sandbox cannot do what it was asked. A program that fails is
 * not an error: it has an exit code.
 *
 * @example
 * ```ts
 * if (error instanceof SandboxError && error.reason === "lost") await begin();
 * ```
 */
export class SandboxError extends Error {
  override readonly name = 'SandboxError';
  readonly reason: Reason;

  constructor(reason: Reason, message: string, options?: ErrorOptions) {
    super(message, options);
    this.reason = reason;
  }
}

export function large(size: number): SandboxError {
  return new SandboxError('large', `The file has ${size} bytes, which is too much at once`);
}
