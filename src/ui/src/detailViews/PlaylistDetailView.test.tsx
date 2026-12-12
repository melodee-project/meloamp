import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { ThemeProvider, createTheme } from '@mui/material';
import { afterEach, expect, vi } from 'vitest';
import PlaylistDetailView from './PlaylistDetailView';
import { setupApiMock, cleanupApiMock } from '../test/apiMock';
import { mockDynamicPlaylistDefinitionDocument, mockPlaylist, mockTrackDetail } from '../test/melodeeFixtures';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { testI18n } from '../test/testUtils';

const theme = createTheme({ palette: { mode: 'light' } });

const renderWithProviders = (ui: React.ReactElement, { route = '/' } = {}) => render(
  <I18nextProvider i18n={testI18n}>
    <ThemeProvider theme={theme}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/playlists/:id" element={ui} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>
  </I18nextProvider>
);

const evaluation = (evaluationId: string, overrides: Record<string, unknown> = {}) => ({
  evaluationId,
  evaluatedAtMillis: 1,
  expiresAtMillis: 2,
  mode: 'explicit',
  appliedPolicy: { order: 'random', maxTracks: 50 },
  resultCount: 1,
  hasMoreMatches: false,
  knownDurationMillis: 0,
  unknownDurationCount: 0,
  items: [
    { occurrenceId: 'occ-1', ordinal: 1, trackId: 't1', title: 'Dynamic track', available: true },
  ],
  nextCursor: null,
  sourcePlaylistId: 'playlist-1',
  revision: 1,
  draftDigest: null,
  ...overrides,
});

const dynamicDetail = (overrides: Record<string, unknown> = {}) => ({
  ...mockPlaylist({ id: 'playlist-1', kind: 'dynamic', title: 'Dynamic Mix' }),
  entries: [],
  ...overrides,
});

describe('PlaylistDetailView', () => {
  beforeEach(() => {
    setupApiMock();
  });

  afterEach(() => {
    cleanupApiMock();
    vi.restoreAllMocks();
  });

  test('shows loading state initially', () => {
    renderWithProviders(<PlaylistDetailView />, { route: '/playlists/playlist-1' });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  test('shows playlist name after loading', async () => {
    renderWithProviders(<PlaylistDetailView />, { route: '/playlists/playlist-1' });
    await waitFor(() => {
      expect(screen.getByText('My Favorites')).toBeInTheDocument();
    });
  });

  test('displays songs section after loading', async () => {
    renderWithProviders(<PlaylistDetailView />, { route: '/playlists/playlist-1' });
    await waitFor(() => {
      expect(screen.getByText('Tracks')).toBeInTheDocument();
    });
  });

  test('evaluates a policy-backed dynamic playlist and offers re-evaluation, cancel and snapshot', async () => {
    setupRelayFetchMock({
      'GET /playlists/playlist-1': () => relayJson(200, dynamicDetail()),
      'GET /playlists/playlist-1/definition': () =>
        relayJson(200, mockDynamicPlaylistDefinitionDocument()),
      'POST /playlists/playlist-1/evaluations': () => relayJson(201, evaluation('eval-1')),
    });

    renderWithProviders(<PlaylistDetailView />, { route: '/playlists/playlist-1' });

    expect(await screen.findByText('Dynamic track')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Re-evaluate' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel evaluation' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export snapshot' })).toBeInTheDocument();
  });

  test('shows the Release cover and context for each dynamic row', async () => {
    setupRelayFetchMock({
      'GET /playlists/playlist-1': () => relayJson(200, dynamicDetail()),
      'GET /playlists/playlist-1/definition': () =>
        relayJson(200, mockDynamicPlaylistDefinitionDocument()),
      'POST /playlists/playlist-1/evaluations': () => relayJson(201, evaluation('eval-1', {
        nextCursor: null,
        items: [{ occurrenceId: 'occ-art', ordinal: 1, trackId: 't-art', title: 'Dynamic track', available: true }],
      })),
      'GET /tracks/t-art': () => relayJson(200, mockTrackDetail({ id: 't-art', title: 'Dynamic track' })),
    });

    renderWithProviders(<PlaylistDetailView />, { route: '/playlists/playlist-1' });

    const cover = await screen.findByRole('img', { name: 'Dynamic track' });
    expect(cover).toHaveAttribute('src', '/relay/api/v1/artworks/release/release-1');
    expect(screen.getByText('Test Artist · Test Album')).toBeInTheDocument();
  });

  test('shows the Release cover for a static entry', async () => {
    renderWithProviders(<PlaylistDetailView />, { route: '/playlists/playlist-1' });

    const cover = await screen.findByRole('img', { name: 'Song One' });
    expect(cover).toHaveAttribute('src', '/relay/api/v1/artworks/release/release-1');
  });

  test('re-evaluates with a fresh session and cancels the previous one', async () => {
    let created = 0;
    const relay = setupRelayFetchMock({
      'GET /playlists/playlist-1': () => relayJson(200, dynamicDetail()),
      'GET /playlists/playlist-1/definition': () =>
        relayJson(200, mockDynamicPlaylistDefinitionDocument()),
      'POST /playlists/playlist-1/evaluations': () => {
        created += 1;
        return relayJson(
          201,
          evaluation(`eval-${created}`, {
            items: [{
              occurrenceId: `occ-${created}`,
              ordinal: 1,
              trackId: `t${created}`,
              title: `Evaluation ${created}`,
              available: true,
            }],
          }),
        );
      },
      'DELETE /playlist-evaluations/eval-1': () => relayJson(204, null),
    });

    renderWithProviders(<PlaylistDetailView />, { route: '/playlists/playlist-1' });
    expect(await screen.findByText('Evaluation 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Re-evaluate' }));

    expect(await screen.findByText('Evaluation 2')).toBeInTheDocument();
    expect(relay.requests.some(
      (request) => request.method === 'DELETE' && request.path.endsWith('/playlist-evaluations/eval-1'),
    )).toBe(true);
    expect(created).toBe(2);
  });

  test('cancels the evaluation and clears the transient track list', async () => {
    const relay = setupRelayFetchMock({
      'GET /playlists/playlist-1': () => relayJson(200, dynamicDetail()),
      'GET /playlists/playlist-1/definition': () =>
        relayJson(200, mockDynamicPlaylistDefinitionDocument()),
      'POST /playlists/playlist-1/evaluations': () => relayJson(201, evaluation('eval-1')),
      'DELETE /playlist-evaluations/eval-1': () => relayJson(204, null),
    });

    renderWithProviders(<PlaylistDetailView />, { route: '/playlists/playlist-1' });
    expect(await screen.findByText('Dynamic track')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel evaluation' }));

    expect(await screen.findByText('The evaluation was cancelled.')).toBeInTheDocument();
    expect(screen.queryByText('Dynamic track')).not.toBeInTheDocument();
    expect(relay.requests.some(
      (request) => request.method === 'DELETE' && request.path.endsWith('/playlist-evaluations/eval-1'),
    )).toBe(true);
  });

  test('exports the frozen evaluation snapshot', async () => {
    const createObjectURL = vi.fn(() => 'blob:snapshot');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });

    const relay = setupRelayFetchMock({
      'GET /playlists/playlist-1': () => relayJson(200, dynamicDetail()),
      'GET /playlists/playlist-1/definition': () =>
        relayJson(200, mockDynamicPlaylistDefinitionDocument()),
      'POST /playlists/playlist-1/evaluations': () => relayJson(201, evaluation('eval-1')),
      'GET /playlist-evaluations/eval-1/snapshot': () =>
        relayJson(200, { schema: 'melodee-playlist-snapshot/1', entries: [] }),
    });

    renderWithProviders(<PlaylistDetailView />, { route: '/playlists/playlist-1' });
    expect(await screen.findByText('Dynamic track')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export snapshot' }));

    await waitFor(() => expect(createObjectURL).toHaveBeenCalled());
    expect(relay.requests.some(
      (request) => request.method === 'GET' && request.path.endsWith('/playlist-evaluations/eval-1/snapshot'),
    )).toBe(true);
  });

  test('opens a legacy null-policy playlist with a pointer to add a policy', async () => {
    setupRelayFetchMock({
      'GET /playlists/playlist-1': () =>
        relayJson(200, dynamicDetail({
          evaluated: {
            items: [{ id: 't1', title: 'Legacy track', favorite: false }],
            nextCursor: null,
          },
        })),
      'GET /playlists/playlist-1/definition': () =>
        relayJson(409, {
          error: { code: 'result_policy_required', message: 'This playlist needs a result policy.' },
        }),
    });

    renderWithProviders(<PlaylistDetailView />, { route: '/playlists/playlist-1' });

    expect(await screen.findByText('Legacy track')).toBeInTheDocument();
    expect(screen.getByText(/no result policy/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Manage smart playlists' })).toHaveAttribute(
      'href',
      '/smart-playlists',
    );
  });
});
