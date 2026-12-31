/**
 * Why a file has no text to give:
 *
 * - `damaged`: it is not a file of this kind, or it is broken.
 * - `locked`: it needs a password, or another one.
 * - `empty`: it has no text at all, as when it is a scan. Read it with OCR.
 * - `limit`: it is too large, too deeply nested, or takes too long.
 */
export type Reason = 'damaged' | 'locked' | 'empty' | 'limit';

/**
 * Thrown when a file cannot be turned into text. `reason` says why, so that you
 * can skip the file, ask for a password or send it to OCR.
 *
 * @example
 * ```ts
 * if (error instanceof FileError && error.reason === "empty") await ocr(file);
 * ```
 */
export class FileError extends Error {
  override readonly name = 'FileError';
  readonly reason: Reason;

  constructor(reason: Reason, message: string, options?: ErrorOptions) {
    super(message, options);
    this.reason = reason;
  }
}
