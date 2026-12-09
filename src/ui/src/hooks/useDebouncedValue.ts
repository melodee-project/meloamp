import { useEffect, useState } from 'react';

/**
 * Delay a rapidly changing value until it has been stable for `delayMs`.
 *
 * The timer is cleared whenever the value changes or the component unmounts, so
 * a superseded value can never be delivered late. A non-positive delay returns
 * the value immediately, which keeps tests and "search as you type is disabled"
 * settings free of a timer.
 *
 * This is deliberately just the value: callers decide what a settled value
 * means (a request, a URL update, both). Keeping the debounce here means a page
 * does not have to repeat its dependency list in a `setTimeout` callback.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    if (delayMs <= 0) {
      setDebounced(value);
      return;
    }
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

/** The one search debounce the UI uses; the top bar and the search page share it. */
export const SEARCH_DEBOUNCE_MS = 300;
