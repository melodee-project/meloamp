import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import RandomPlayButton from './RandomPlayButton';
import { cleanupRelayFetchMock, relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { fireEvent, render, screen, waitFor } from '../test/testUtils';
import { useQueueStore } from '../queueStore';

const PAGE = {
  items: [
    { id: 'track-1', title: 'Song One', durationMs: 180_000, favorite: false },
    { id: 'track-2', title: 'Song Two', durationMs: 200_000, favorite: false },
  ],
  nextCursor: null,
};

describe('RandomPlayButton', () => {
  beforeEach(() => {
    localStorage.clear();
    useQueueStore.getState().clearQueue();
  });

  afterEach(() => {
    cleanupRelayFetchMock();
    useQueueStore.getState().clearQueue();
    localStorage.clear();
  });

  it('queues the returned Tracks and reports the count', async () => {
    const relay = setupRelayFetchMock({ 'GET /tracks/random': () => relayJson(200, PAGE) });
    render(<RandomPlayButton variant="button" />);

    fireEvent.click(screen.getByRole('button', { name: /play random tracks/i }));

    await waitFor(() => {
      expect(useQueueStore.getState().queue.map((song) => song.id)).toEqual(['track-1', 'track-2']);
    });
    expect(useQueueStore.getState().current).toBe(0);
    expect(relay.requests.some((request) => request.path.startsWith('/relay/api/v1/tracks/random'))).toBe(true);
    expect(await screen.findByText('Playing 2 random tracks')).toBeInTheDocument();
  });

  it('reports an empty eligible catalog without starting playback', async () => {
    setupRelayFetchMock({ 'GET /tracks/random': () => relayJson(200, { items: [], nextCursor: null }) });
    render(<RandomPlayButton variant="button" />);

    fireEvent.click(screen.getByRole('button', { name: /play random tracks/i }));

    expect(await screen.findByText('No playable tracks in your library.')).toBeInTheDocument();
    expect(useQueueStore.getState().queue).toHaveLength(0);
  });

  it('reports a failed request', async () => {
    setupRelayFetchMock({
      'GET /tracks/random': () =>
        relayJson(500, { error: { code: 'random_failed', message: 'Random selection failed' } }),
    });
    render(<RandomPlayButton variant="button" />);

    fireEvent.click(screen.getByRole('button', { name: /play random tracks/i }));

    expect(await screen.findByText('Random selection failed')).toBeInTheDocument();
    expect(useQueueStore.getState().queue).toHaveLength(0);
  });
});
