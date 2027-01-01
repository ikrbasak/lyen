import {
  InsufficientScopeError,
  OAuthClientFlowError,
  OAuthError,
  ProtocolError,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  UnauthorizedError,
} from '@modelcontextprotocol/client';
import { ConnectionError, RemoteError } from '#src/error';
import type { Reason } from '#src/error';

const cfg = { http: { locked: 401, forbidden: 403, gone: 404, broken: 500 } } as const;

const codes: Readonly<Partial<Record<SdkErrorCode, Reason>>> = {
  [SdkErrorCode.RequestTimeout]: 'timeout',
  [SdkErrorCode.ConnectionClosed]: 'offline',
  [SdkErrorCode.NotConnected]: 'offline',
  [SdkErrorCode.SendFailed]: 'offline',
  [SdkErrorCode.ClientHttpFailedToOpenStream]: 'offline',
};

function refused(error: unknown): boolean {
  return (
    error instanceof UnauthorizedError ||
    error instanceof InsufficientScopeError ||
    error instanceof OAuthError ||
    error instanceof OAuthClientFlowError
  );
}

function why(error: unknown): Reason {
  if (refused(error)) {
    return 'unauthorized';
  }
  if (error instanceof SdkHttpError) {
    if (error.status === cfg.http.locked || error.status === cfg.http.forbidden) {
      return 'unauthorized';
    }
    return (error.status ?? 0) >= cfg.http.broken ? 'offline' : 'invalid';
  }
  if (error instanceof SdkError) {
    if (error.code === SdkErrorCode.EraNegotiationFailed && error.cause !== undefined) {
      return why(error.cause);
    }
    return codes[error.code] ?? 'invalid';
  }
  return error instanceof RangeError || error instanceof SyntaxError ? 'invalid' : 'offline';
}

// Whether the server has forgotten the session. It has not read the request then.
export function forgotten(error: unknown): boolean {
  return error instanceof SdkHttpError && error.status === cfg.http.gone;
}

// Turns an error of the SDK into one of this package.
export function translate(server: string, cause: unknown): ConnectionError | RemoteError {
  if (cause instanceof ConnectionError || cause instanceof RemoteError) {
    return cause;
  }
  if (cause instanceof ProtocolError) {
    return new RemoteError(server, cause.message, { cause });
  }
  return new ConnectionError(server, why(cause), { cause });
}
