import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { ThemeProvider, createTheme } from '@mui/material';
import AlbumDetailView from './AlbumDetailView';
import { setupApiMock, cleanupApiMock } from '../test/apiMock';
import { MOCK_RELEASE_DETAIL, MOCK_TRACK_DETAIL } from '../test/melodeeFixtures';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { testI18n } from '../test/testUtils';
import { clearTrackDetailCache } from '../melodee/trackDetails';

const theme = createTheme({ palette: { mode: 'light' } });

const renderWithProviders = (ui: React.ReactElement, { route = '/' } = {}) => render(
  <I18nextProvider i18n={testI18n}>
    <ThemeProvider theme={theme}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/albums/:id" element={ui} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>
  </I18nextProvider>
);

describe('AlbumDetailView', () => {
  beforeEach(() => {
    // The detail cache is session-wide on purpose; a test that overrides a
    // Track fixture would otherwise observe the previous test's duration.
    clearTrackDetailCache();
    setupApiMock();
  });

  afterEach(() => {
    cleanupApiMock();
  });

  test('shows loading state initially', async () => {
    renderWithProviders(<AlbumDetailView />, { route: '/albums/release-1' });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    await screen.findAllByText('Album One');
  });

  test('initializes each Track row from its own listener state', async () => {
    setupRelayFetchMock({
      'GET /releases/release-1': () => relayJson(200, MOCK_RELEASE_DETAIL),
      'GET /tracks/track-1': () =>
        relayJson(200, {
          ...MOCK_TRACK_DETAIL,
          id: 'track-1',
          title: 'Song One',
          durationMs: 180_000,
          listenerState: { favorite: true, rating: 4, disliked: false, pinned: false },
        }),
      'GET /tracks/track-2': () =>
        relayJson(200, {
          ...MOCK_TRACK_DETAIL,
          id: 'track-2',
          title: 'Song Two',
          durationMs: 200_000,
          listenerState: { favorite: false, rating: null, disliked: true, pinned: false },
        }),
    });

    renderWithProviders(<AlbumDetailView />, { route: '/albums/release-1' });

    const liked = await screen.findByTitle('Song One');
    expect(within(liked).getByRole('button', { name: 'Unfavorite' })).toBeInTheDocument();
    expect(within(liked).getByRole('radio', { name: '4 Stars' })).toBeChecked();

    const disliked = screen.getByTitle('Song Two');
    expect(within(disliked).getByRole('button', { name: 'Favorite' })).toBeInTheDocument();
    expect(within(disliked).getByRole('button', { name: 'Unhate' })).toBeInTheDocument();
    expect(within(disliked).queryAllByRole('radio', { checked: true })).toHaveLength(0);
  });

  test('shows album name after loading', async () => {
    renderWithProviders(<AlbumDetailView />, { route: '/albums/release-1' });
    expect((await screen.findAllByText('Album One')).length).toBeGreaterThan(0);
  });

  test('displays tracks section with real track durations', async () => {
    setupRelayFetchMock({
      'GET /releases/release-1': () => relayJson(200, MOCK_RELEASE_DETAIL),
      'GET /tracks/track-1': () =>
        relayJson(200, { ...MOCK_TRACK_DETAIL, id: 'track-1', title: 'Song One', durationMs: 180_000 }),
      'GET /tracks/track-2': () =>
        relayJson(200, { ...MOCK_TRACK_DETAIL, id: 'track-2', title: 'Song Two', durationMs: 200_000 }),
    });
    renderWithProviders(<AlbumDetailView />, { route: '/albums/release-1' });
    await waitFor(() => {
      expect(screen.getByText('Tracks')).toBeInTheDocument();
    });
    expect(await screen.findByText('3:00')).toBeInTheDocument();
    expect(screen.getByText('3:20')).toBeInTheDocument();
    expect(screen.queryByText('--:--')).not.toBeInTheDocument();
  });

  test('resolves missing Track durations from each Track detail', async () => {
    const release = {
      ...MOCK_RELEASE_DETAIL,
      tracks: MOCK_RELEASE_DETAIL.tracks.map((membership) => ({
        ...membership,
        track: { id: membership.track.id, title: membership.track.title },
      })),
    };
    setupRelayFetchMock({
      'GET /releases/release-1': () => relayJson(200, release),
      'GET /tracks/track-1': () =>
        relayJson(200, { ...MOCK_TRACK_DETAIL, id: 'track-1', title: 'Song One', durationMs: 180_000 }),
      'GET /tracks/track-2': () =>
        relayJson(200, { ...MOCK_TRACK_DETAIL, id: 'track-2', title: 'Song Two', durationMs: 200_000 }),
    });

    renderWithProviders(<AlbumDetailView />, { route: '/albums/release-1' });

    expect(await screen.findByText('3:00')).toBeInTheDocument();
    expect(screen.getByText('3:20')).toBeInTheDocument();
    expect(screen.queryByText('--:--')).not.toBeInTheDocument();
  });

  test('initializes the controls from the nested listenerState without a state request', async () => {
    const relay = setupRelayFetchMock({
      'GET /releases/release-1': () =>
        relayJson(200, {
          ...MOCK_RELEASE_DETAIL,
          listenerState: { favorite: true, rating: 4, disliked: true, pinned: true },
        }),
    });

    renderWithProviders(<AlbumDetailView />, { route: '/albums/release-1' });

    await screen.findAllByText('Album One');
    const controls = screen.getByRole('group', { name: 'Listener controls' });
    expect(within(controls).getByRole('button', { name: 'Unfavorite' })).toBeInTheDocument();
    expect(within(controls).getByRole('button', { name: 'Remove Dislike' })).toBeInTheDocument();
    expect(within(controls).getByRole('button', { name: 'Unpin' })).toBeInTheDocument();
    expect(within(controls).getByRole('radio', { name: '4 Stars' })).toBeChecked();
    expect(relay.requests.filter((request) => request.path.includes('/listener-state'))).toEqual([]);
  });

  test('mutations call the release listener routes', async () => {
    const relay = setupRelayFetchMock({
      'GET /releases/release-1': () =>
        relayJson(200, {
          ...MOCK_RELEASE_DETAIL,
          listenerState: { favorite: true, rating: 4, disliked: true, pinned: true },
        }),
    });

    renderWithProviders(<AlbumDetailView />, { route: '/albums/release-1' });
    await screen.findAllByText('Album One');
    const controls = screen.getByRole('group', { name: 'Listener controls' });

    fireEvent.click(within(controls).getByRole('button', { name: 'Unfavorite' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Favorite' })).toBeInTheDocument());
    fireEvent.click(within(controls).getByRole('button', { name: 'Favorite' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Unfavorite' })).toBeInTheDocument());

    fireEvent.click(within(controls).getByRole('button', { name: 'Remove Dislike' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Dislike' })).toBeInTheDocument());
    fireEvent.click(within(controls).getByRole('button', { name: 'Dislike' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Remove Dislike' })).toBeInTheDocument());

    fireEvent.click(within(controls).getByRole('button', { name: 'Unpin' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Pin' })).toBeInTheDocument());
    fireEvent.click(within(controls).getByRole('button', { name: 'Pin' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Unpin' })).toBeInTheDocument());

    fireEvent.click(within(controls).getByRole('radio', { name: '1 Star' }));
    await waitFor(() => expect(within(controls).getByRole('radio', { name: '1 Star' })).toBeChecked());

    expect(relay.requests).toEqual(expect.arrayContaining([
      expect.objectContaining({ method: 'DELETE', path: expect.stringMatching(/\/releases\/release-1\/favorite$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/releases\/release-1\/favorite$/) }),
      expect.objectContaining({ method: 'DELETE', path: expect.stringMatching(/\/releases\/release-1\/dislike$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/releases\/release-1\/dislike$/) }),
      expect.objectContaining({ method: 'DELETE', path: expect.stringMatching(/\/releases\/release-1\/pin$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/releases\/release-1\/pin$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/releases\/release-1\/rating$/), body: { rating: 1 } }),
    ]));
  });
});
