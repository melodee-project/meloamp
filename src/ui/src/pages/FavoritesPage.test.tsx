import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import FavoritesPage from './FavoritesPage';
import { cleanupApiMock, getMockApi, setupApiMock } from '../test/apiMock';
import { mockTrack } from '../test/melodeeFixtures';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { fireEvent, render, screen, waitFor } from '../test/testUtils';
import { useQueueStore } from '../queueStore';

/** Requests that belong to the library list, excluding the stats payloads. */
const libraryRequests = (relay: { requests: { path: string }[] }) =>
  relay.requests.map((request) => request.path).filter(
    (path) => path.includes('/favorites') || path.includes('/mql/execute'),
  );

describe('FavoritesPage Tracks -> Liked', () => {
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
    expect(libraryRequests(relay)[0]).toBe('/relay/api/v1/favorites?limit=20');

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
    expect(libraryRequests(relay)).toEqual([
      '/relay/api/v1/favorites?limit=20',
      '/relay/api/v1/favorites?limit=20&cursor=after-first',
    ]);
  });

  it('shows the empty state for an empty favorites list', async () => {
    setupRelayFetchMock({ 'GET /favorites': () => relayJson(200, { items: [], nextCursor: null }) });
    render(<FavoritesPage />);

    expect(await screen.findByText(/no liked tracks yet/i)).toBeInTheDocument();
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
    expect(libraryRequests(relay)).toEqual([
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
    expect(screen.queryByText(/no liked tracks yet/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('Recovered Liked Track')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });


/** Build the portable listener document with a distinct count per section. */
function listenerState(counts: {
  likedArtists: number;
  likedReleases: number;
  likedTracks: number;
  dislikedArtists: number;
  dislikedReleases: number;
  dislikedTracks: number;
  pinnedArtists: number;
  pinnedReleases: number;
  ratedArtists: number;
  ratedReleases: number;
  ratedTracks: number;
  playlists: number;
}) {
  const artists = (n: number) => Array.from({ length: n }, (_, i) => ({ artist: { artistId: `artist-${i}`, name: `Artist ${i}` } }));
  const releases = (n: number) => Array.from({ length: n }, (_, i) => ({ release: { releaseId: `release-${i}`, title: `Release ${i}` } }));
  const tracks = (n: number) => Array.from({ length: n }, (_, i) => ({ track: { trackId: `track-${i}`, title: `Track ${i}` } }));
  return {
    digest: 'a'.repeat(64),
    document: {
      schema: 'melodee-user-state/1',
      source: { namespace: 'melodee', instance: 'test' },
      favorites: tracks(counts.likedTracks),
      ratings: tracks(counts.ratedTracks).map((entry) => ({ ...entry, rating: 4 })),
      dislikes: tracks(counts.dislikedTracks),
      artistFavorites: artists(counts.likedArtists),
      artistRatings: artists(counts.ratedArtists).map((entry) => ({ ...entry, rating: 4 })),
      artistDislikes: artists(counts.dislikedArtists),
      releaseFavorites: releases(counts.likedReleases),
      releaseRatings: releases(counts.ratedReleases).map((entry) => ({ ...entry, rating: 4 })),
      releaseDislikes: releases(counts.dislikedReleases),
      artistPins: artists(counts.pinnedArtists),
      releasePins: releases(counts.pinnedReleases),
      trackPins: [],
      history: { events: [], summaries: [] },
      playlists: Array.from({ length: counts.playlists }, (_, i) => ({ id: `playlist-${i}`, title: `Playlist ${i}`, kind: 'static' })),
    },
  };
}

const LISTENER_COUNTS = {
  likedArtists: 11,
  likedReleases: 12,
  likedTracks: 13,
  dislikedArtists: 14,
  dislikedReleases: 15,
  dislikedTracks: 16,
  pinnedArtists: 17,
  pinnedReleases: 18,
  ratedArtists: 19,
  ratedReleases: 20,
  ratedTracks: 21,
  playlists: 22,
};

const LISTENING_STATS = {
  fromMillis: 1,
  toMillis: 2,
  timezone: 'UTC',
  days: [],
  totals: { plays: 101, playedMillis: 9_000_000, distinctTracks: 5, distinctArtists: 31, distinctReleases: 32 },
  topArtists: [{ artistId: 'top-artist', name: 'Top Artist', plays: 9, playedMillis: 1_000 }],
  topReleases: [{ releaseId: 'top-release', title: 'Top Release', plays: 8, playedMillis: 1_000 }],
  topTracks: [],
};

function statisticsRelay() {
  return setupRelayFetchMock({
    'GET /favorites': () => relayJson(200, { items: [], nextCursor: null }),
    'GET /stats/listening': () => relayJson(200, LISTENING_STATS),
    'GET /user-state/export': () => relayJson(200, listenerState(LISTENER_COUNTS)),
  });
}

it('renders the user Play Statistics and My Statistics cards', async () => {
  statisticsRelay();
  render(<FavoritesPage />, { initialEntries: ['/favorites'] });

  expect(await screen.findByText('Play Statistics')).toBeInTheDocument();
  expect(screen.getByText('My Statistics')).toBeInTheDocument();
  expect(screen.getByText('101')).toBeInTheDocument();
  expect(screen.getByText('2.5')).toBeInTheDocument();
  expect(screen.getByText('31')).toBeInTheDocument();
  expect(screen.getByText('32')).toBeInTheDocument();

  for (const value of [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]) {
    expect(screen.getByText(String(value))).toBeInTheDocument();
  }
  expect(screen.getByText('Top Artist')).toBeInTheDocument();
  expect(screen.getByText('Top Release')).toBeInTheDocument();
});

it('opens Artist detail from Most Played Artist', async () => {
  statisticsRelay();
  render(
    <Routes>
      <Route path="/favorites" element={<FavoritesPage />} />
      <Route path="/artists/:id" element={<div>artist detail route</div>} />
    </Routes>,
    { initialEntries: ['/favorites'] },
  );

  const card = await screen.findByRole('button', { name: /Top Artist/ });
  fireEvent.click(card);
  expect(await screen.findByText('artist detail route')).toBeInTheDocument();
});

it('opens Release detail from Most Played Release', async () => {
  statisticsRelay();
  render(
    <Routes>
      <Route path="/favorites" element={<FavoritesPage />} />
      <Route path="/albums/:id" element={<div>release detail route</div>} />
    </Routes>,
    { initialEntries: ['/favorites'] },
  );

  const card = await screen.findByRole('button', { name: /Top Release/ });
  fireEvent.click(card);
  expect(await screen.findByText('release detail route')).toBeInTheDocument();
});

});
