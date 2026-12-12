import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen, waitFor, within } from '../test/testUtils';
import { cleanupApiMock, getMockApi, setupApiMock } from '../test/apiMock';
import { relayJson, relayNoContent, setupRelayFetchMock } from '../test/relayFetchMock';
import { mockDynamicPlaylistDefinition, mockPlaylist, mockTrack, mockTrackDetail, MOCK_LISTENING_STATS } from '../test/melodeeFixtures';
import { DEFAULT_SETTINGS } from '../types/settings';
import { readUserSettings, updateUserSettings } from '../settings';
import { useEqualizer } from '../hooks/useEqualizer';
import { useQueueStore } from '../queueStore';
import { songFromCatalog } from '../melodee/catalogView';
import { toQueueSong } from '../components/toQueueSong';
import FavoritesPage from './FavoritesPage';
import GenresPage from './GenresPage';
import SearchAdvancedPage from './SearchAdvancedPage';
import AnalyticsPage from './AnalyticsPage';
import SmartPlaylistsPage from './SmartPlaylistsPage';
import SharesPage from './SharesPage';
import PublicSharePage from './PublicSharePage';
import EqualizerPage from './EqualizerPage';
import ThemesPage from './ThemesPage';
import QueueView from './QueueView';
import RequestsPage from './RequestsPage';
import PlaybackToolsPage from './PlaybackToolsPage';
import ArtistLookupPage from './ArtistLookupPage';
import AdminUsersPage from './AdminUsersPage';
import PlaylistDetailView from '../detailViews/PlaylistDetailView';

beforeEach(() => {
  setupApiMock();
  getMockApi().resetHandlers();
  useQueueStore.getState().clearQueue();
});
afterEach(() => {
  expect(getMockApi().history).toHaveLength(0);
  cleanupApiMock();
  useQueueStore.getState().clearQueue();
});

// No screen may fall through to the compatibility axios transport, even if a
// route happens to have the same name as a native endpoint.
it('loads the Disliked library filter through account-scoped MQL', async () => {
  const relay = setupRelayFetchMock({
    'GET /favorites': () => relayJson(200, { items: [] }),
    'POST /mql/execute': () =>
      relayJson(200, { version: 'mql/1', items: [mockTrack({ title: 'Filtered track' })] }),
  });
  render(<FavoritesPage />);
  await screen.findByText(/no liked tracks/i);
  fireEvent.click(screen.getByRole('tab', { name: 'Disliked' }));
  expect(await screen.findByText('Filtered track')).toBeInTheDocument();
  expect(relay.requests.find((request) => request.method === 'POST')?.body).toEqual({
    query: 'preference.disliked',
    limit: 20,
  });
});

it.each([
  ['Top Rated', '4'],
  ['Rated', null],
])('loads the %s library filter through native Track ratings', async (label, minRating) => {
  const relay = setupRelayFetchMock({
    'GET /favorites': () => relayJson(200, { items: [] }),
    'GET /ratings/tracks': () =>
      relayJson(200, {
        items: [{ id: 'filtered-track', title: 'Filtered track', rating: 4, ratedAtMillis: 1 }],
      }),
    'GET /tracks/filtered-track': () =>
      relayJson(200, mockTrackDetail({ id: 'filtered-track', title: 'Filtered track' })),
  });
  render(<FavoritesPage />);
  await screen.findByText(/no liked tracks/i);
  fireEvent.click(screen.getByRole('tab', { name: label }));
  expect(await screen.findByText('Filtered track')).toBeInTheDocument();
  const path = relay.requests.find((request) => request.path.includes('/ratings/tracks'))!.path;
  expect(new URL(path, 'http://localhost').searchParams.get('minRating')).toBe(minRating);
  expect(relay.requests.some((request) => request.method === 'POST')).toBe(false);
});


it('reads the native genre registry and pages tracks using the canonical genre name', async () => {
  const relay = setupRelayFetchMock({
    'GET /genres': () =>
      relayJson(200, {
        registryVersion: 1,
        items: [{ id: 'rock', name: 'Rock & Roll', extension: false, id3Index: 17 }],
      }),
    'GET /tracks': () => relayJson(200, { items: [mockTrack({ title: 'Rock song' })] }),
  });
  render(
    <Routes>
      <Route path="/genres/:genreId" element={<GenresPage />} />
    </Routes>,
    { initialEntries: ['/genres/rock'] },
  );
  expect(await screen.findByText('Rock song')).toBeInTheDocument();
  const path = relay.requests.find((request) => request.path.includes('/tracks?'))!.path;
  expect(new URL(path, 'http://localhost').searchParams.get('genre')).toBe('Rock & Roll');
});

it('validates and executes advanced queries through MQL', async () => {
  const relay = setupRelayFetchMock({
    'POST /mql/validate': () =>
      relayJson(200, {
        valid: false,
        version: 'mql/1',
        errors: [{ message: 'Unknown field', code: 'unknown', start: 0, end: 3 }],
      }),
    'POST /mql/execute': () =>
      relayJson(200, { version: 'mql/1', items: [mockTrack({ title: 'MQL match' })] }),
  });
  render(<SearchAdvancedPage />);
  fireEvent.change(screen.getByLabelText('Query'), { target: { value: 'preference.favorite' } });
  fireEvent.click(screen.getByRole('button', { name: 'Validate query' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Unknown field');
  fireEvent.click(screen.getByRole('button', { name: /run advanced search/i }));
  expect(await screen.findByText('MQL match')).toBeInTheDocument();
  expect(relay.requests.find((request) => request.path.endsWith('/mql/execute'))?.body).toEqual({
    query: 'preference.favorite',
    limit: 50,
  });
});

it('uses timestamp ranges and native statistics units for analytics', async () => {
  const relay = setupRelayFetchMock({
    'GET /stats/listening': () =>
      relayJson(200, {
        ...MOCK_LISTENING_STATS,
        topTracks: [{ trackId: 'track-1', title: 'Popular track', plays: 7, playedMillis: 9000 }],
      }),
  });
  render(<AnalyticsPage />);
  expect(await screen.findByText('Popular track')).toBeInTheDocument();
  expect(screen.getByText('42 plays · 10 different tracks · 120 minutes')).toBeInTheDocument();
  const params = new URL(relay.requests[0]!.path, 'http://localhost').searchParams;
  expect(Number(params.get('toMillis')) - Number(params.get('fromMillis'))).toBe(7 * 86400000);
  expect(screen.getByText('7 plays')).toBeInTheDocument();
});

it('lists and creates bounded smart playlist definitions with an idempotency key', async () => {
  const relay = setupRelayFetchMock({
    'GET /playlists/definitions': () =>
      relayJson(200, {
        items: [mockDynamicPlaylistDefinition({ id: 'definition-1', title: 'Smart mix' })],
        nextCursor: null,
      }),
    'POST /playlists/definitions': () =>
      relayJson(201, { playlistId: 'definition-2', revision: 1, replayed: false }),
  });
  render(<SmartPlaylistsPage />);
  expect(await screen.findByText('Smart mix')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Playlist Name'), { target: { value: 'My query' } });
  fireEvent.change(within(dialog).getByLabelText('Query'), { target: { value: 'preference.rating >= 4' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const post = relay.requests.find((request) => request.method === 'POST');
  expect(post?.path).toContain('/playlists/definitions');
  expect(post?.body).toEqual({
    title: 'My query',
    mqlQuery: 'preference.rating >= 4',
    resultPolicy: { order: 'title_asc', maxTracks: 100 },
    visibility: 'private',
    isActive: true,
  });
  expect(post?.headers['Idempotency-Key']).toBeTruthy();
});

it('removes duplicate tracks by entry identity and carries the returned revision into reordering', async () => {
  const detail = {
    ...mockPlaylist({ title: 'Duplicates', revision: 5, entryCount: 3 }),
    entries: [
      { id: 'entry-a', trackId: 'track-1', title: 'Repeated track', position: 1, available: true },
      { id: 'entry-b', trackId: 'track-1', title: 'Repeated track', position: 2, available: true },
      { id: 'entry-c', trackId: 'track-2', title: 'Last track', position: 3, available: false },
    ],
  };
  const relay = setupRelayFetchMock({
    'GET /playlists/playlist-1': () => relayJson(200, detail),
    'DELETE /playlists/playlist-1/entries/entry-b': () => relayJson(200, { revision: 6 }),
    'PUT /playlists/playlist-1/order': () => relayJson(200, { revision: 7 }),
  });
  render(
    <Routes>
      <Route path="/playlists/:id" element={<PlaylistDetailView />} />
    </Routes>,
    { initialEntries: ['/playlists/playlist-1'] },
  );
  await screen.findByText('Duplicates');
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove Repeated track from playlist' })[1]!);
  await waitFor(() => expect(screen.getAllByText('Repeated track')).toHaveLength(1));
  fireEvent.click(screen.getByRole('button', { name: 'Move Repeated track down' }));
  await waitFor(() => expect(relay.requests.filter((request) => request.method === 'PUT')).toHaveLength(1));
  expect(relay.requests.find((request) => request.method === 'DELETE')?.path).toBe(
    '/relay/api/v1/playlists/playlist-1/entries/entry-b?revision=5',
  );
  expect(relay.requests.find((request) => request.method === 'PUT')?.body).toEqual({
    revision: 6,
    entryIds: ['entry-c', 'entry-a'],
  });
});

it('does not expose playlist mutations to a non-owner', async () => {
  setupRelayFetchMock({
    'GET /playlists/playlist-1': () =>
      relayJson(200, { ...mockPlaylist({ title: 'Public mix', owned: false }), entries: [] }),
  });
  render(
    <Routes>
      <Route path="/playlists/:id" element={<PlaylistDetailView />} />
    </Routes>,
    { initialEntries: ['/playlists/playlist-1'] },
  );
  await screen.findByText('Public mix');
  expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
});

it('creates and revokes shares using native fields without offering unsupported edits', async () => {
  localStorage.setItem('melodee.serverUrl', 'https://music.example.test');
  const relay = setupRelayFetchMock({
    'GET /shares': () =>
      relayJson(200, {
        items: [
          {
            id: 'share-1',
            title: 'Shared album',
            targetId: 'release-1',
            targetKind: 'release',
            expiresAtMillis: 2000000000000,
            createdAtMillis: 1,
            useCount: 2,
            revoked: false,
          },
        ],
      }),
    'POST /shares': () =>
      relayJson(201, {
        id: 'share-1',
        token: 'once-only-token',
        sharePath: '/api/v1/public/shares/once-only-token',
        expiresAtMillis: 2000000000000,
      }),
    'DELETE /shares/share-1': () => relayNoContent(),
  });
  render(<SharesPage />);
  await screen.findByText('Shared album');
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Catalog ID'), { target: { value: 'release-1' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
  expect(await screen.findByLabelText('Share link')).toHaveValue(
    'https://music.example.test/api/v1/public/shares/once-only-token',
  );
  expect(relay.requests.find((request) => request.method === 'POST')?.body).toEqual({
    targetKind: 'release',
    targetId: 'release-1',
    expiresInDays: 30,
  });
  expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
  await waitFor(() => expect(screen.queryByLabelText('Share link')).not.toBeInTheDocument());
  expect(relay.requests.some((request) => request.method === 'DELETE')).toBe(true);
});

it('plays public shares through their scoped media route without an account credential', async () => {
  localStorage.setItem('melodee.deviceToken', 'private-token');
  localStorage.setItem('melodee.tokenExpiresAtMillis', String(Date.now() + 60000));
  const relay = setupRelayFetchMock({
    'GET /public/shares/guest-token': () =>
      relayJson(200, {
        kind: 'track',
        title: 'Guest track',
        expiresAtMillis: 2000000000000,
        playbackExpiresAtMillis: 2000000000000,
        items: [{ trackId: 'track-1', title: 'Shared track', playable: true }],
      }),
  });
  render(
    <Routes>
      <Route path="/shares/public/:shareUniqueId" element={<PublicSharePage />} />
    </Routes>,
    { initialEntries: ['/shares/public/guest-token'] },
  );
  await screen.findByText('Shared track');
  fireEvent.click(screen.getByRole('button', { name: 'Play loaded tracks' }));
  await waitFor(() =>
    expect(document.querySelector('audio')).toHaveAttribute(
      'src',
      '/relay/api/v1/public/shares/guest-token/tracks/track-1/stream',
    ),
  );
  expect(new Headers(relay.fetch.mock.calls[0]?.[1]?.headers).has('authorization')).toBe(false);
  expect(useQueueStore.getState().queue).toHaveLength(0);
});

function EqualizerProbe() {
  const { eqGains } = useEqualizer({ audioRef: { current: null }, src: undefined });
  return <output aria-label="Playback gains">{JSON.stringify(eqGains)}</output>;
}
it('applies local equalizer changes to playback while preserving unrelated settings', async () => {
  updateUserSettings({ theme: 'classic', language: 'de' });
  const relay = setupRelayFetchMock();
  render(
    <>
      <EqualizerPage />
      <EqualizerProbe />
    </>,
  );
  fireEvent.change(screen.getByRole('slider', { name: '60 Hz' }), { target: { value: '5' } });
  await waitFor(() => expect(screen.getByLabelText('Playback gains')).toHaveTextContent('[5,0,0,0,0,0]'));
  expect(readUserSettings()).toMatchObject({
    theme: 'classic',
    language: 'de',
    equalizerGains: [5, 0, 0, 0, 0, 0],
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save as Preset' }));
  fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: 'My bass' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(JSON.parse(localStorage.getItem('meloamp.equalizerPresets')!)[0]).toMatchObject({
    name: 'My bass',
    gains: [5, 0, 0, 0, 0, 0],
  });
  expect(relay.requests).toHaveLength(0);
});

it('saves a queue as native playlist entries in one request', async () => {
  useQueueStore.getState().playNow([toQueueSong(songFromCatalog(mockTrack()))]);
  const relay = setupRelayFetchMock({
    'POST /playlists/import': () =>
      relayJson(200, { playlistId: 'new-playlist', revision: 1, entriesWritten: 1, replayed: false }),
  });
  render(<QueueView />);
  fireEvent.click(screen.getByRole('button', { name: /save.*playlist/i }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'From queue' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(relay.requests[0]?.body).toMatchObject({
    mode: 'create',
    playlist: { title: 'From queue', kind: 'static', visibility: 'private' },
    entries: [{ trackId: 'track-1' }],
  });
});

it.each([RequestsPage, PlaybackToolsPage, ArtistLookupPage, AdminUsersPage])(
  'unsupported tools provide information without calling retired routes',
  (Page) => {
    const relay = setupRelayFetchMock();
    render(<Page />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(
      relay.requests.filter(
        (request) => !request.path.includes('/stats/listening') && !request.path.includes('/user-state/export'),
      ),
    ).toHaveLength(0);
  },
);

it('offers themes from the local registry without server requests', async () => {
  const onChange = vi.fn();
  const relay = setupRelayFetchMock();
  render(<ThemesPage settings={{ ...DEFAULT_SETTINGS }} onChange={onChange} />);
  fireEvent.click(screen.getAllByRole('button')[0]!);
  await waitFor(() => expect(onChange).toHaveBeenCalled());
  expect(relay.requests).toHaveLength(0);
});
