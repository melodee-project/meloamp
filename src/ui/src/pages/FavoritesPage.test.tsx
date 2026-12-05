import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import FavoritesPage from './FavoritesPage';
import { cleanupApiMock, getMockApi, setupApiMock } from '../test/apiMock';
import { mockTrack } from '../test/melodeeFixtures';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { fireEvent, render, screen, waitFor } from '../test/testUtils';
import { useQueueStore } from '../queueStore';

describe('FavoritesPage Songs -> Liked', () => {
  beforeEach(() => {
    const legacyApi = setupApiMock();
    legacyApi.resetHandlers();
    legacyApi.onGet('/user/songs/liked').reply(403);
    useQueueStore.getState().clearQueue();
  });

  afterEach(() => {
    cleanupApiMock();
    useQueueStore.getState().clearQueue();
  });

  it('renders native favorites as liked, playable songs without calling the legacy route', async () => {
    const relay = setupRelayFetchMock({
      'GET /favorites': () => relayJson(200, {
        items: [mockTrack({ title: 'My Liked Track', favorite: true })],
      }),
    });
    render(<FavoritesPage />);

    expect(await screen.findByText('My Liked Track')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /unfavorite/i })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(getMockApi().history.get).toHaveLength(0);
    expect(relay.requests[0]?.path).toBe('/relay/api/v1/favorites?limit=20');

    fireEvent.click(screen.getByRole('img', { name: 'My Liked Track' }));
    await waitFor(() => expect(useQueueStore.getState().queue[0]?.id).toBe('track-1'));
    expect(useQueueStore.getState().queue[0]?.userStarred).toBe(true);
  });

  it('appends cursor pages and stops offering more when the cursor is omitted', async () => {
    let page = 0;
    const relay = setupRelayFetchMock({
      'GET /favorites': () => relayJson(200, ++page === 1 ? {
        items: [mockTrack({ title: 'First Liked Track', favorite: true })],
        nextCursor: 'after-first',
      } : {
        items: [mockTrack({ id: 'track-2', title: 'Second Liked Track', favorite: true })],
      }),
    });
    render(<FavoritesPage />, { initialEntries: ['/favorites?type=songs&filter=liked'] });

    expect(await screen.findByText('First Liked Track')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /load more/i }));

    expect(await screen.findByText('Second Liked Track')).toBeInTheDocument();
    expect(screen.getByText('First Liked Track')).toBeInTheDocument();
    expect(screen.getByText('2 loaded')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument();
    expect(relay.requests.map((request) => request.path)).toEqual([
      '/relay/api/v1/favorites?limit=20',
      '/relay/api/v1/favorites?limit=20&cursor=after-first',
    ]);
  });

  it('shows the empty state for an empty favorites list', async () => {
    setupRelayFetchMock({ 'GET /favorites': () => relayJson(200, { items: [], nextCursor: null }) });
    render(<FavoritesPage />);

    expect(await screen.findByText(/no liked songs yet/i)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument();
  });

  it('reloads likes when returning from another filter and clears that filter\'s error', async () => {
    let visit = 0;
    const relay = setupRelayFetchMock({
      'POST /mql/execute': () => relayJson(403, { error: { code: 'forbidden', message: '403: listener access denied' } }),
      'GET /favorites': () => relayJson(200, {
        items: [mockTrack({ title: ++visit === 1 ? 'Original Like' : 'New Like', favorite: true })],
      }),
    });
    render(<FavoritesPage />);

    expect(await screen.findByText('Original Like')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Disliked' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('403');
    fireEvent.click(screen.getByRole('tab', { name: 'Liked' }));

    expect(await screen.findByText('New Like')).toBeInTheDocument();
    expect(screen.queryByText('Original Like')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(relay.requests.map((request) => request.path)).toEqual([
      '/relay/api/v1/favorites?limit=20',
      '/relay/api/v1/mql/execute',
      '/relay/api/v1/favorites?limit=20',
    ]);
  });

  it.each([403, 404, 500])('reports a %s instead of showing an empty library and allows retry', async (status) => {
    let attempt = 0;
    setupRelayFetchMock({
      'GET /favorites': () => ++attempt === 1
        ? relayJson(status, { error: { code: 'load_failed', message: 'Favorites could not be loaded' } })
        : relayJson(200, { items: [mockTrack({ title: 'Recovered Liked Track', favorite: true })] }),
    });
    render(<FavoritesPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Favorites could not be loaded');
    expect(screen.queryByText(/no liked songs yet/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('Recovered Liked Track')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
