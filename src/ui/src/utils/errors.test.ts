import { getErrorMessage, isAbortError } from './errors';

describe('error helpers', () => {
  test('getErrorMessage returns the message of an Error', () => {
    expect(getErrorMessage(new Error('boom'))).toBe('boom');
  });

  test('getErrorMessage falls back for values without a usable message', () => {
    expect(getErrorMessage(null, 'fallback')).toBe('fallback');
    expect(getErrorMessage('nope', 'fallback')).toBe('fallback');
    expect(getErrorMessage({ code: 'ERR_CANCELED' })).toBe('Something went wrong');
    expect(getErrorMessage({ message: '   ' })).toBe('Something went wrong');
  });

  test('isAbortError recognises fetch abort errors', () => {
    expect(isAbortError({ name: 'AbortError' })).toBe(true);
    expect(isAbortError(new DOMException('The operation was aborted', 'AbortError'))).toBe(true);
    expect(isAbortError(new Error('nope'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
    expect(isAbortError(undefined)).toBe(false);
  });
});
