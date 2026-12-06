import React from 'react';
import Dashboard from './Dashboard';
import { setupApiMock, cleanupApiMock } from '../test/apiMock';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import * as testUtils from '../test/testUtils';
import { updateUserSettings } from '../settings';

function renderDashboard() {
  // `testUtils.render` already supplies i18n, the MUI theme, and a router.
  return testUtils.render(<Dashboard />);
}

describe('Dashboard', () => {
  beforeEach(() => {
    setupApiMock();
  });

  afterEach(() => {
    cleanupApiMock();
  });

  test('renders the catalog sections from the native API', async () => {
    renderDashboard();

    expect(await testUtils.screen.findByText('Recent Artists')).toBeInTheDocument();
    expect((await testUtils.screen.findAllByText('Artist One')).length).toBeGreaterThan(0);
    expect(testUtils.screen.queryByText('Something went wrong')).toBeNull();
  });

  test('shows instance-wide catalog and play totals in the stat cards', async () => {
    const artists = Array.from({ length: 7 }, (_, index) => ({ id: `artist-${index}`, name: `Artist ${index}` }));
    const releases = Array.from({ length: 4 }, (_, index) => ({
      id: `release-${index}`,
      title: `Album ${index}`,
      kind: 'album',
      classification: 'album',
      originalYear: 2024,
      revision: 1,
      mainArtist: { id: 'artist-0', name: 'Artist 0' },
    }));
    setupRelayFetchMock({
      'GET /artists': () => relayJson(200, { items: artists, nextCursor: null }),
      'GET /releases': () => relayJson(200, { items: releases, nextCursor: null }),
      'GET /stats/catalog': () =>
        relayJson(200, {
          plays: 42,
          artists: 7,
          releases: 4,
          tracks: 3,
          totalDurationMs: 7_400_000,
        }),
    });

    renderDashboard();

    expect(await testUtils.screen.findByText('Recent Artists')).toBeInTheDocument();
    expect(testUtils.screen.getByText('42')).toBeInTheDocument(); // Plays
    expect(testUtils.screen.getByText('2.1')).toBeInTheDocument(); // 7.4M ms in the catalog
    expect(testUtils.screen.getByText('7')).toBeInTheDocument(); // Artists
    expect(testUtils.screen.getByText('4')).toBeInTheDocument(); // Albums
    expect(testUtils.screen.getByText('3')).toBeInTheDocument(); // Songs
  });

  test('surfaces catalog failures instead of rendering an empty page', async () => {
    setupRelayFetchMock({
      'GET /artists': () => relayJson(500, { error: { code: 'internal', message: 'Server Error' } }),
    });

    renderDashboard();

    expect(await testUtils.screen.findByRole('alert')).toBeInTheDocument();
  });


  test('shows pinned Artists and Releases directly under the stats', async () => {
    renderDashboard();

    const heading = await testUtils.screen.findByText('Pinned');
    const section = heading.nextElementSibling as HTMLElement;
    expect(testUtils.within(section).getAllByText('Artist One').length).toBeGreaterThan(0);
    expect(testUtils.within(section).getAllByText('Artist Two').length).toBeGreaterThan(0);
    expect(testUtils.within(section).getByText('Album Two')).toBeInTheDocument();
  });

  test('hides the instance catalog cards when the listener turns them off', async () => {
    updateUserSettings({ showCatalogStats: false });
    const relay = setupRelayFetchMock({
      'GET /stats/catalog': () =>
        relayJson(200, { plays: 42, artists: 7, releases: 4, tracks: 3, totalDurationMs: 7_400_000 }),
    });

    renderDashboard();

    expect(await testUtils.screen.findByText('Recent Artists')).toBeInTheDocument();
    expect(testUtils.screen.queryByText('Plays')).not.toBeInTheDocument();
    expect(relay.requests.some((request) => request.path.includes('/stats/catalog'))).toBe(false);
  });

});
