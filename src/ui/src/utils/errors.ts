/**
 * Helpers for turning unknown thrown values into user-presentable strings.
 *
 * The transport (`src/melodee/http.ts`) throws `MelodeeApiError` (an
 * `Error` subclass that carries the server's message) or a fetch abort.
 * Call sites therefore read `.message` off an `Error` when one is available,
 * and use `isAbortError` to tell an abort from a real failure.
 */

/** True when the thrown value is a fetch abort (a DOMException named AbortError). */
export function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

/** Extract an API error message, falling back to the default. */
export function getErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}
