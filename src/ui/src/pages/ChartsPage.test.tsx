/**
 * Curated charts read the native chart endpoints.
 *
 * The old page asked `/charts` on the legacy API and received 403 because the
 * Rust API had no chart surface at all.
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import ChartsPage from './ChartsPage';
import { cleanupRelayFetchMock, relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { fireEvent, render, screen } from '../test/testUtils';

const SUMMARY = {
  id: 'best-of-2026',
  slug: 'best-of-2026',
  title: 'Best of 2026',
  itemCount: 2,
  tags: ['pop'],
  isGeneratedPlaylistEnabled: false,
  sourceName: 'Example Chart',
  year: 2026,
  description: 'The year in releases.',
};

const DETAIL = {
  ...SUMMARY,
  items: [
    {
      rank: 1,
      artistName: 'Artist One',
      albumTitle: 'Album One',
      releaseYear: 2024,
      releaseId: 'release-1',
      releaseTitle: 'Album One',
      artworkUrl: '/api/v1/artworks/release/release-1',
    },
    {
      rank: 2,
      artistName: 'Printed Artist',
      albumTitle: 'Imported Release',
      releaseYear: 2025,
      releaseId: null,
      releaseTitle: null,
      artworkUrl: null,
    },
  ],
};

describe('ChartsPage', () => {
  afterEach(() => cleanupRelayFetchMock());

  it('lists charts and opens a chart with its ranked releases', async () => {
    const relay = setupRelayFetchMock({
      'GET /charts': () => relayJson(200, { items: [SUMMARY], nextCursor: null }),
      'GET /charts/best-of-2026': () => relayJson(200, DETAIL),
    });
    render(<ChartsPage />);

    expect(await screen.findByText('Best of 2026')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Best of 2026'));

    expect(await screen.findByText('#1 Album One')).toBeInTheDocument();
    expect(screen.getByText('#2 Imported Release')).toBeInTheDocument();
    expect(screen.getByText(/printed artist/i)).toBeInTheDocument();
    expect(relay.requests.some((request) => request.path.startsWith('/relay/api/v1/charts'))).toBe(true);
  });
});
