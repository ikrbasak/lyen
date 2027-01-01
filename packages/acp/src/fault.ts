import type { Data } from '#src/data';

/** The error codes of the protocol. */
export const codes = {
  json: -32_700,
  request: -32_600,
  method: -32_601,
  params: -32_602,
  internal: -32_603,
  missing: -32_002,
} as const;

/** An error that the editor is told about. Its message is meant for people. */
export class FaultError extends Error {
  override readonly name = 'FaultError';
  readonly kind: keyof typeof codes;
  readonly data: Data | undefined;

  constructor(kind: keyof typeof codes, message: string, data?: Data) {
    super(message);
    this.kind = kind;
    this.data = data;
  }
}

export function errorof({ kind, message, data }: FaultError): Data {
  return { code: codes[kind], message, ...(data && { data }) };
}
