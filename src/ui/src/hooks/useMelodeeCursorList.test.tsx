import React from 'react';
import { I18nextProvider } from 'react-i18next';
import { act, renderHook, testI18n, waitFor } from '../test/testUtils';
import { useMelodeeCursorList } from './useMelodeeCursorList';

it('cancels pending continuation pages and resets their busy state when the query changes', async () => {
  let finishOld!: (page: { items: string[]; nextCursor: null }) => void;
  let oldSignal: AbortSignal | undefined;
  const { result, rerender } = renderHook(
    ({ query }) =>
      useMelodeeCursorList({
        deps: [query],
        load: async (params, signal) => {
          if (params.cursor) {
            oldSignal = signal;
            return new Promise<{ items: string[]; nextCursor: null }>((resolve) => {
              finishOld = resolve;
            });
          }
          return { items: [query], nextCursor: 'more' };
        },
      }),
    {
      initialProps: { query: 'old' },
      wrapper: ({ children }) => <I18nextProvider i18n={testI18n}>{children}</I18nextProvider>,
    },
  );
  await waitFor(() => expect(result.current.items).toEqual(['old']));
  act(() => result.current.loadMore());
  expect(result.current.loadingMore).toBe(true);
  rerender({ query: 'new' });
  await waitFor(() => expect(result.current.items).toEqual(['new']));
  expect(oldSignal?.aborted).toBe(true);
  expect(result.current.loadingMore).toBe(false);
  await act(async () => finishOld({ items: ['stale'], nextCursor: null }));
  expect(result.current.items).toEqual(['new']);
});
