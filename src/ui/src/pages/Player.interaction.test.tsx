/**
 * The now-playing bar's listener actions.
 *
 * Rating and favorite belong to the Track and must go through the native
 * listener-state endpoints; the legacy `/songs/starred` and `/songs/setrating`
 * paths answer 403 against the CMA server and made the controls look inert.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Link, Route, Routes } from 'react-router-dom';

import { cleanupApiMock, setupApiMock } from '../test/apiMock';
import { MOCK_TRACK_DETAIL } from '../test/melodeeFixtures';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { fireEvent, render, screen, waitFor, within } from '../test/testUtils';
import { useQueueStore } from '../queueStore';
import Player from './Player';
import FavoritesPage from './FavoritesPage';

function seedQueue(rating = 0, favorite = false) {
  const song = {
    id: 'track-1',
    title: 'Song One',
    artist: { id: 'artist-1', name: 'Artist One' },
    album: { id: 'release-1', name: 'Album One', releaseYear: 2024 },
    durationMs: 180_000,
    userRating: rating,
    userStarred: favorite,
    url: '/relay/api/v1/tracks/track-1/stream',
  };
  useQueueStore.getState().playNow([song as never]);
}

describe('Player listener actions', () => {
  beforeEach(() => {
    localStorage.clear();
    setupApiMock();
    useQueueStore.getState().clearQueue();
    Object.defineProperty(HTMLMediaElement.prototype, 'play', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() });
    // jsdom has no Web Audio graph; the player builds one for the equalizer.
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      value: class {
        state = 'running';
        destination = {};
        resume = vi.fn().mockResolvedValue(undefined);
        createMediaElementSource = () => ({ connect: vi.fn(), disconnect: vi.fn() });
        createBiquadFilter = () => ({
          type: 'peaking',
          frequency: { value: 0 },
          gain: { value: 0 },
          Q: { value: 0 },
          connect: vi.fn(),
          disconnect: vi.fn(),
        });
      },
    });
  });

  afterEach(() => {
    cleanupApiMock();
    useQueueStore.getState().clearQueue();
  });

  it('favorites the current track through the native API', async () => {
    const relay = setupRelayFetchMock();
    seedQueue();
    render(<Player />);

    const favorite = await screen.findByRole('button', { name: /add to favorites/i });
    fireEvent.click(favorite);

    await waitFor(() => {
      expect(
        relay.requests.some(
          (request) => request.method === 'PUT' && request.path === '/relay/api/v1/tracks/track-1/favorite',
        ),
      ).toBe(true);
    });
    expect(await screen.findByRole('button', { name: /remove from favorites/i })).toBeInTheDocument();
  });

  it('shows a track hearted in the player under My Library -> Tracks -> Liked', async () => {
    let favorite = false;
    const relay = setupRelayFetchMock({
      'GET /tracks/track-1/listener-state': () => relayJson(200, { favorite, rating: null, disliked: false, pinned: false }),
      'PUT /tracks/track-1/favorite': () => {
        favorite = true;
        return relayJson(200, { trackId: 'track-1', favorite });
      },
      'GET /favorites': () => relayJson(200, {
        items: favorite ? [{ id: 'track-1', title: 'Song One', durationMs: 180_000, favorite }] : [],
      }),
      // My Library enriches the row from the Track detail; keep the mocked
      // account state consistent with the favorite the player just set.
      'GET /tracks/track-1': () => relayJson(200, {
        ...MOCK_TRACK_DETAIL,
        favorite,
        listenerState: { favorite, rating: null, disliked: false, pinned: false },
      }),
    });
    seedQueue();
    render(
      <>
        <Link to="/favorites">My Library</Link>
        <Routes>
          <Route path="/" element={<Player />} />
          <Route path="/favorites" element={<FavoritesPage />} />
        </Routes>
      </>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /add to favorites/i }));
    expect(await screen.findByRole('button', { name: /remove from favorites/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'My Library' }));

    expect(await screen.findByRole('button', { name: /unfavorite/i })).toBeInTheDocument();
    expect(screen.getByText('Song One')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tracks' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('tab', { name: 'Liked' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(relay.requests.some((request) => request.path === '/relay/api/v1/favorites?limit=20')).toBe(true);
  });

  it('rates the current track through the native API', async () => {
    const relay = setupRelayFetchMock();
    seedQueue();
    render(<Player />);

    fireEvent.click(await screen.findByRole('button', { name: /fullscreen player/i }));
    const dialog = await screen.findByRole('dialog');
    const stars = within(dialog).getAllByRole('radio');
    fireEvent.click(stars[1]!);

    await waitFor(() => {
      const rating = relay.requests.find(
        (request) => request.method === 'PUT' && request.path === '/relay/api/v1/tracks/track-1/rating',
      );
      expect(rating?.body).toEqual({ rating: 2 });
    });
  });
});
