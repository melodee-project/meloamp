/**
 * Recommendations come from the history-seeded autoplay policy.
 *
 * The old page asked `/recommendations`, which the CMA server answers with 403;
 * the native equivalent is `GET /api/v1/playback/autoplay` without a seed.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import RecommendationsPage from './RecommendationsPage';
import { cleanupRelayFetchMock, relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { render, screen, waitFor } from '../test/testUtils';
import { useQueueStore } from '../queueStore';

const PAGE = {
  items: [
    { id: 'track-1', title: 'Song One', durationMs: 180_000, favorite: false },
    { id: 'track-2', title: 'Song Two', durationMs: 200_000, favorite: false },
  ],
  policy: { enabled: true, affectsExplicitPlayback: false, excludesDisliked: true, excludedGenres: 0 },
};

describe('RecommendationsPage', () => {
  beforeEach(() => {
    localStorage.clear();
    useQueueStore.getState().clearQueue();
  });

  afterEach(() => {
    cleanupRelayFetchMock();
    useQueueStore.getState().clearQueue();
  });

  it('reads autoplay without a seed and can play the recommendations', async () => {
    const relay = setupRelayFetchMock({ 'GET /playback/autoplay': () => relayJson(200, PAGE) });
    render(<RecommendationsPage />);

    expect(await screen.findByText('Song One')).toBeInTheDocument();
    expect(screen.getByText('Song Two')).toBeInTheDocument();
    expect(relay.requests.some((request) => request.path.startsWith('/relay/api/v1/playback/autoplay'))).toBe(true);

    screen.getByRole('button', { name: /play all/i }).click();
    await waitFor(() => {
      expect(useQueueStore.getState().queue.map((song) => song.id)).toEqual(['track-1', 'track-2']);
    });
  });
});
