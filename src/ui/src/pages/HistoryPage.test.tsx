/**
 * History reads the native listening-history page.
 *
 * The old page asked `/user/last-played`, which the CMA server answers with 403;
 * a played track now comes from `GET /api/v1/history`.
 */
import React from 'react';
import { beforeEach, afterEach, describe, expect, it } from 'vitest';

import HistoryPage from './HistoryPage';
import { cleanupRelayFetchMock, relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { act, render, screen, waitFor } from '../test/testUtils';
import { useQueueStore } from '../queueStore';
import { PLAY_REPORTED_EVENT } from '../hooks/usePlayReporting';

const EVENTS = [
  {
    id: 'event-1',
    trackId: 'track-1',
    title: 'Song One',
    occurredAtMillis: Date.now() - 60 * 60 * 1000,
    playedMillis: 180_000,
    source: 'api',
  },
  {
    id: 'event-2',
    trackId: 'track-2',
    title: 'Song Two',
    occurredAtMillis: Date.now() - 2 * 24 * 60 * 60 * 1000,
    playedMillis: 200_000,
    source: 'api',
  },
];

describe('HistoryPage', () => {
  beforeEach(() => {
    localStorage.clear();
    useQueueStore.getState().clearQueue();
  });

  afterEach(() => {
    cleanupRelayFetchMock();
    useQueueStore.getState().clearQueue();
  });

  it('lists played tracks from /history and queues one again', async () => {
    const relay = setupRelayFetchMock({
      'GET /history': () => relayJson(200, { items: EVENTS, nextCursor: null }),
    });
    render(<HistoryPage />);

    expect(await screen.findByText('Song One')).toBeInTheDocument();
    expect(screen.getByText('Song Two')).toBeInTheDocument();
    expect(relay.requests.some((request) => request.path.startsWith('/relay/api/v1/history'))).toBe(true);

    const playAgain = screen.getAllByRole('button', { name: /play again/i })[0]!;
    playAgain.click();

    await waitFor(() => {
      expect(useQueueStore.getState().queue.some((song) => song.id === 'track-1')).toBe(true);
    });
  });

  it('shows a just-completed play without a manual refresh', async () => {
    let calls = 0;
    setupRelayFetchMock({
      'GET /history': () =>
        relayJson(200, { items: ++calls === 1 ? [] : EVENTS, nextCursor: null }),
    });
    render(<HistoryPage />);

    expect(await screen.findByText(/no play history yet/i)).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new Event(PLAY_REPORTED_EVENT));
    });

    expect(await screen.findByText('Song One')).toBeInTheDocument();
  });
});
