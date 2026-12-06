/** Native page smoke coverage; deeper mutation tests live beside each feature. */
import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { act, screen, waitFor } from '@testing-library/react';
import { getMockApi, setupApiMock, cleanupApiMock } from './test/apiMock';
import { createMockSong, render, testI18n } from './test/testUtils';
import { relayJson, setupRelayFetchMock } from './test/relayFetchMock';
import { MOCK_LISTENING_STATS } from './test/melodeeFixtures';
import { RepeatMode, useQueueStore } from './queueStore';
import { DEFAULT_SETTINGS } from './types/settings';
import AdminUsersPage from './pages/AdminUsersPage';
import AnalyticsPage from './pages/AnalyticsPage';
import ArtistLookupPage from './pages/ArtistLookupPage';
import ChartsPage from './pages/ChartsPage';
import FavoritesPage from './pages/FavoritesPage';
import GenresPage from './pages/GenresPage';
import HistoryPage from './pages/HistoryPage';
import LocalThemeGallery from './pages/LocalThemeGallery';
import PlaybackToolsPage from './pages/PlaybackToolsPage';
import PlaylistManager from './pages/PlaylistManager';
import PublicSharePage from './pages/PublicSharePage';
import QueueView from './pages/QueueView';
import RecommendationsPage from './pages/RecommendationsPage';
import RequestsPage from './pages/RequestsPage';
import SearchAdvancedPage from './pages/SearchAdvancedPage';
import SmartPlaylistsPage from './pages/SmartPlaylistsPage';
import ThemesPage from './pages/ThemesPage';
import UserSettingsPage from './pages/UserSettings';

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await waitFor(() => expect(screen.queryAllByRole('progressbar')).toHaveLength(0), { timeout: 3000 });
}
beforeEach(() => {
  localStorage.clear();
  setupApiMock().resetHandlers();
  useQueueStore.setState({
    queue: [],
    current: 0,
    repeatMode: RepeatMode.OFF,
    shuffleEnabled: false,
    originalOrder: null,
    lastAction: null,
  });
});
afterEach(() => {
  expect(getMockApi().history).toHaveLength(0);
  cleanupApiMock();
});

describe('page smoke tests', () => {
  test('AdminUsersPage explains interactive account administration', () => {
    const relay = setupRelayFetchMock();
    render(<AdminUsersPage />);
    expect(screen.getByText('Admin Users')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('web administration');
    expect(relay.requests).toHaveLength(0);
  });
  test('AnalyticsPage renders native statistics', async () => {
    setupRelayFetchMock({
      'GET /stats/listening': () =>
        relayJson(200, { ...MOCK_LISTENING_STATS, totals: { ...MOCK_LISTENING_STATS.totals, plays: 10 } }),
    });
    render(<AnalyticsPage />);
    await settle();
    expect(screen.getByText('Analytics')).toBeInTheDocument();
    expect(screen.getByText(/10 plays/)).toBeInTheDocument();
  });
  test('ArtistLookupPage explains external provider availability', () => {
    render(<ArtistLookupPage />);
    expect(screen.getByText('Artist Lookup')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('external providers');
  });
  test('ChartsPage renders an empty native chart list', async () => {
    render(<ChartsPage />);
    await settle();
    expect(screen.getByText('Charts')).toBeInTheDocument();
  });
  test('FavoritesPage renders the native empty state', async () => {
    setupRelayFetchMock({ 'GET /favorites': () => relayJson(200, { items: [] }) });
    render(<FavoritesPage />);
    await settle();
    expect(screen.getByText('My Library')).toBeInTheDocument();
    expect(screen.getByText(/No liked Tracks/)).toBeInTheDocument();
  });
  test('GenresPage renders an empty native genre registry', async () => {
    setupRelayFetchMock({ 'GET /genres': () => relayJson(200, { items: [], registryVersion: 1 }) });
    render(<GenresPage />);
    await settle();
    expect(screen.getByText('Browse by Genre')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  test('HistoryPage renders an empty native history', async () => {
    render(<HistoryPage />);
    await settle();
    expect(screen.getByRole('heading', { level: 4, name: 'History' })).toBeInTheDocument();
  });
  test('LocalThemeGallery renders registered themes', () => {
    render(<LocalThemeGallery settings={{ ...DEFAULT_SETTINGS }} onChange={vi.fn()} />);
    expect(screen.getByText(testI18n.t('settings.theme'))).toBeInTheDocument();
    expect(screen.getAllByText('Classic').length).toBeGreaterThan(0);
  });
  test('PlaybackToolsPage explains remote playback availability', () => {
    const relay = setupRelayFetchMock();
    render(<PlaybackToolsPage />);
    expect(screen.getByText('Playback Tools')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('this device');
    expect(relay.requests).toHaveLength(0);
  });
  test('PlaylistManager renders the native playlist grid', async () => {
    render(<PlaylistManager />);
    await settle();
    expect(screen.getByText('Playlists')).toBeInTheDocument();
  });
  test('PublicSharePage renders a native shared album', async () => {
    setupRelayFetchMock({
      'GET /public/shares/share-1': () =>
        relayJson(200, {
          title: 'Shared Album',
          kind: 'release',
          expiresAtMillis: 2000000000000,
          playbackExpiresAtMillis: 2000000000000,
          items: [{ title: 'Shared song', trackId: 'track-1', playable: true }],
        }),
    });
    render(
      <Routes>
        <Route path="/shares/public/:shareUniqueId" element={<PublicSharePage />} />
      </Routes>,
      { initialEntries: ['/shares/public/share-1'] },
    );
    expect(await screen.findByText('Shared Album')).toBeInTheDocument();
    expect(screen.getByText('Shared song')).toBeInTheDocument();
  });
  test('QueueView renders queued songs', () => {
    useQueueStore.setState({
      queue: [
        { ...createMockSong({ id: 'q1', title: 'Queue Song One' }), durationMs: 1000 },
        { ...createMockSong({ id: 'q2', title: 'Queue Song Two' }), durationMs: 2000 },
      ],
      current: 0,
    });
    render(<QueueView />);
    expect(screen.getByText('Queue Song One')).toBeInTheDocument();
  });
  test('RecommendationsPage renders empty native recommendations', async () => {
    render(<RecommendationsPage />);
    await settle();
    expect(screen.getByText('Recommendations')).toBeInTheDocument();
  });
  test('RequestsPage explains request workflow availability', () => {
    render(<RequestsPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('not supported');
  });
  test('SearchAdvancedPage renders its native query form', () => {
    render(<SearchAdvancedPage />);
    expect(screen.getByText('Advanced Search')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Validate query' })).toBeInTheDocument();
  });
  test('SmartPlaylistsPage renders the empty native list', async () => {
    render(<SmartPlaylistsPage />);
    await settle();
    expect(screen.getByRole('heading', { name: 'Smart Playlists' })).toBeInTheDocument();
    expect(screen.getByText(testI18n.t('smartPlaylists.empty'))).toBeInTheDocument();
  });
  test('ThemesPage renders the local theme registry', async () => {
    const relay = setupRelayFetchMock();
    render(<ThemesPage settings={{ ...DEFAULT_SETTINGS }} onChange={vi.fn()} />);
    await settle();
    expect(screen.getByRole('heading', { level: 4, name: testI18n.t('settings.theme') })).toBeInTheDocument();
    expect(screen.getAllByText('Classic').length).toBeGreaterThan(0);
    expect(relay.requests).toHaveLength(0);
  });
  test('UserSettings renders persisted settings', () => {
    render(<UserSettingsPage settings={{ ...DEFAULT_SETTINGS }} onChange={vi.fn()} />);
    expect(screen.getByText(testI18n.t('settings.title'))).toBeInTheDocument();
  });
  test('native API failures show an error state and allow retry', async () => {
    setupRelayFetchMock({
      'GET /stats/listening': () => relayJson(500, { error: { code: 'server_error', message: 'boom' } }),
    });
    render(<AnalyticsPage />);
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('boom');
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeInTheDocument();
  });
});
