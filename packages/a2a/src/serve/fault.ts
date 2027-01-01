import type { Data } from '#src/data';
import { codes } from '#src/wire';

const kinds = 'type.googleapis.com/google.rpc.';

type Kind = keyof typeof codes;

/** What the protocol calls its own errors. */
const reasons: Readonly<Partial<Record<Kind, string>>> = {
  missing: 'TASK_NOT_FOUND',
  final: 'TASK_NOT_CANCELABLE',
  push: 'PUSH_NOTIFICATION_NOT_SUPPORTED',
  unsupported: 'UNSUPPORTED_OPERATION',
  media: 'CONTENT_TYPE_NOT_SUPPORTED',
  version: 'VERSION_NOT_SUPPORTED',
};

/** An error that the caller is told about. Its message is meant for strangers. */
export class FaultError extends Error {
  override readonly name = 'FaultError';
  readonly kind: Kind;
  /** The parameter that is wrong. */
  readonly field: string | undefined;

  constructor(kind: Kind, message: string, field?: string) {
    super(message);
    this.kind = kind;
    this.field = field;
  }
}

export function invalid(field: string, message: string): FaultError {
  return new FaultError('params', message, field);
}

// Writes an error as the protocol wants it.
export function errorof({ kind, field, message }: FaultError): Data {
  const reason = reasons[kind];
  const info = reason !== undefined && {
    '@type': `${kinds}ErrorInfo`,
    reason,
    domain: 'a2a-protocol.org',
  };
  const bad = field !== undefined && {
    '@type': `${kinds}BadRequest`,
    fieldViolations: [{ field, description: message }],
  };
  const data = [info, bad].filter((item) => item !== false);
  return { code: codes[kind], message, ...(data.length > 0 && { data }) };
}
