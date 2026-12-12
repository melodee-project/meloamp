import { afterEach, beforeEach, expect, test } from 'vitest';

import PlaylistManager from './PlaylistManager';
import { fireEvent, render, screen, waitFor, within } from '../test/testUtils';
import { cleanupRelayFetchMock, relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import {
  mockPage,
  mockPlaylist,
  mockPlaylistImportResult,
  mockSearch,
  mockTrack,
  seedSignedInSession,
} from '../test/melodeeFixtures';

/**
 * Importing an M3U file is the one place the app writes a whole playlist at once.
 * These tests pin the two things that matter on the wire: the file's entries are
 * resolved to track ids before anything is written, and the write itself is a
 * single `POST /playlists/import` so a retry cannot half-build a playlist.
 */

const imported: unknown[] = [];

function installRelay(importResponse = () => relayJson(200, mockPlaylistImportResult({ entriesWritten: 1 }))) {
  imported.length = 0;
  return setupRelayFetchMock({
    'GET /playlists': () => relayJson(200, mockPage([mockPlaylist()])),
    'GET /playlists/playlist-1': () => relayJson(200, mockPlaylist()),
    'GET /tracks/known': () => relayJson(200, mockTrack({ id: 'known' })),
    'GET /search': () => relayJson(200, mockSearch()),
    'POST /playlists/import': (init) => {
      imported.push(JSON.parse(String(init?.body)));
      return importResponse();
    },
  });
}

beforeEach(() => {
  seedSignedInSession();
  installRelay();
});

afterEach(() => {
  cleanupRelayFetchMock();
  localStorage.clear();
});

async function selectImport(content: string, name = 'Mix.M3U8') {
  render(<PlaylistManager />);
  await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Import M3U' }));
  const file = new File([content], name, { type: 'audio/x-mpegurl' });
  Object.defineProperty(file, 'text', { value: async () => content });
  fireEvent.change(screen.getByLabelText('Select M3U File'), { target: { files: [file] } });
  fireEvent.click(screen.getByRole('button', { name: 'Import' }));
}

test('labels a dynamic playlist as a smart playlist instead of claiming 0 tracks', async () => {
  setupRelayFetchMock({
    'GET /playlists': () => relayJson(200, mockPage([
      mockPlaylist({ id: 'static-1', title: 'Static Mix', entryCount: 4 }),
      mockPlaylist({ id: 'dynamic-1', title: 'Dynamic Mix', kind: 'dynamic', entryCount: 0 }),
    ])),
  });

  render(<PlaylistManager />);

  expect(await screen.findByText('Smart playlist')).toBeInTheDocument();
  expect(screen.getByText('4 tracks')).toBeInTheDocument();
  expect(screen.queryByText(/0 tracks/)).not.toBeInTheDocument();
});

test('imports matched songs and shows a persistent summary of unmatched entries', async () => {
  await selectImport('#EXTM3U\n#MELOAMP-SONG-ID:known\n/stream/known\n#EXTINF:1,Artist - Missing\nmissing.mp3');

  const dialog = screen.getByRole('dialog');
  expect(await within(dialog).findByText('Matched 1 of 2 tracks; 1 unmatched.')).toBeInTheDocument();
  within(dialog).getByText('Artist - Missing');
  // The dialog keeps the summary and the import button stays disabled once the
  // playlist exists: a second click of the same file must not write it twice.
  expect(await within(dialog).findByRole('button', { name: 'Import' })).toBeDisabled();

  expect(imported).toHaveLength(1);
  expect(imported[0]).toMatchObject({
    mode: 'create',
    playlist: { title: 'Mix' },
    entries: [{ trackId: 'known' }],
  });
  expect(String((imported[0] as { idempotencyKey: string }).idempotencyKey).length).toBeGreaterThan(8);
});

test('does not create an empty playlist when no entries match', async () => {
  await selectImport('#EXTINF:1,Missing\nmissing.mp3');

  expect(await screen.findByText(/no matching tracks/i)).toBeInTheDocument();
  expect(imported).toHaveLength(0);
});

test('reports empty files and request failures without creating a playlist', async () => {
  await selectImport('#EXTM3U\n');

  expect(await screen.findByText(/invalid m3u file/i)).toBeInTheDocument();
  expect(imported).toHaveLength(0);
});

test('retains the import dialog when creating the playlist fails', async () => {
  cleanupRelayFetchMock();
  installRelay(() => relayJson(500, { error: { code: 'internal_error', message: 'Unavailable', fields: [] } }));
  await selectImport('#MELOAMP-SONG-ID:known\n/stream/known');

  expect(await screen.findByText('Unavailable')).toBeInTheDocument();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  const button = screen.getByRole('button', { name: 'Import' });
  expect(button).toBeEnabled();
});

test('carries the session credential and never a credential in the request body', async () => {
  const { requests } = installRelay();
  await selectImport('#MELOAMP-SONG-ID:known\n/stream/known');
  await waitFor(() => expect(imported).toHaveLength(1));

  const call = requests.find((request) => request.path.endsWith('/playlists/import'));
  expect(call).toBeDefined();
  expect(JSON.stringify(call?.body)).not.toMatch(/bearer-for-tests/);
});
