/**
 * Cursor-paged lists over the CMA API.
 *
 * The native catalog pages (`/artists`, `/releases`, `/tracks`, `/playlists`)
 * return `{ items, nextCursor }` and no total, so a numbered pager cannot be
 * built from them honestly. The UI therefore accumulates pages behind a
 * "Load more" control. `reload` restarts from the first page (used by the
 * error state and by a sort/filter change).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { getErrorMessage } from '../utils/errors';

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface CursorLoaderParams {
  limit: number;
  cursor?: string;
}

export interface CursorListOptions<T> {
  /** Fetch one page; must forward `signal` so a stale page cannot land. */
  load: (params: CursorLoaderParams, signal: AbortSignal) => Promise<CursorPage<T>>;
  /** Identity of the query (sort, filter, …): changing it starts again at page 1. */
  deps?: readonly unknown[];
  pageSize?: number;
  enabled?: boolean;
}

export interface CursorListState<T> {
  items: T[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  reload: () => void;
  loadMore: () => void;
}

export function useMelodeeCursorList<T>({
  load,
  deps = [],
  pageSize = 50,
  enabled = true,
}: CursorListOptions<T>): CursorListState<T> {
  const { t } = useTranslation();
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const cursorRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const loadMoreController = useRef<AbortController | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  const depsKey = JSON.stringify(deps);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    busyRef.current = true;
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    setItems([]);
    setNextCursor(null);
    cursorRef.current = null;

    void (async () => {
      try {
        const page = await loadRef.current({ limit: pageSize }, controller.signal);
        if (controller.signal.aborted) return;
        setItems(page.items);
        setNextCursor(page.nextCursor);
        cursorRef.current = page.nextCursor;
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(getErrorMessage(cause, t('error.generic', 'Something went wrong')));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          busyRef.current = false;
        }
      }
    })();

    return () => {
      controller.abort();
      loadMoreController.current?.abort();
      loadMoreController.current = null;
      busyRef.current = false;
    };
    // `depsKey` stands in for the caller's dependency array.
  }, [depsKey, pageSize, enabled, reloadToken, t]);

  const loadMore = useCallback(() => {
    const cursor = cursorRef.current;
    if (!cursor || busyRef.current || !enabled) return;
    const controller = new AbortController();
    loadMoreController.current = controller;
    busyRef.current = true;
    setLoadingMore(true);
    setError(null);

    void (async () => {
      try {
        const page = await loadRef.current({ limit: pageSize, cursor }, controller.signal);
        if (controller.signal.aborted) return;
        setItems((current) => [...current, ...page.items]);
        setNextCursor(page.nextCursor);
        cursorRef.current = page.nextCursor;
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(getErrorMessage(cause, t('error.generic', 'Something went wrong')));
      } finally {
        if (!controller.signal.aborted) {
          setLoadingMore(false);
          busyRef.current = false;
          loadMoreController.current = null;
        }
      }
    })();
  }, [enabled, pageSize, t]);

  const reload = useCallback(() => setReloadToken((token) => token + 1), []);

  return {
    items,
    loading,
    loadingMore,
    error,
    hasMore: nextCursor !== null,
    reload,
    loadMore,
  };
}
