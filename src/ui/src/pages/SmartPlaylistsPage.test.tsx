import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import SmartPlaylistsPage from './SmartPlaylistsPage';
import { cleanupApiMock, setupApiMock } from '../test/apiMock';
import { mockDynamicPlaylistDefinition, mockPlaylist } from '../test/melodeeFixtures';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { fireEvent, render, screen, waitFor, within } from '../test/testUtils';

const evaluationPage = (overrides: Record<string, unknown> = {}) => ({
  evaluationId: 'eval-preview',
  evaluatedAtMillis: 1,
  expiresAtMillis: 2,
  mode: 'explicit',
  appliedPolicy: { order: 'title_asc', maxTracks: 100 },
  resultCount: 2,
  hasMoreMatches: true,
  knownDurationMillis: 0,
  unknownDurationCount: 0,
  items: [
    { occurrenceId: 'occ-1', ordinal: 1, trackId: 't1', title: 'Preview One', available: true },
    { occurrenceId: 'occ-2', ordinal: 2, trackId: 't2', title: 'Preview Two', available: true },
  ],
  nextCursor: null,
  sourcePlaylistId: null,
  revision: null,
  draftDigest: 'digest',
  ...overrides,
});

const sharing = (overrides: Record<string, unknown> = {}) => ({
  shareRatingsWithCommunity: false,
  revision: 3,
  updatedAtMillis: 1,
  ...overrides,
});

describe('SmartPlaylistsPage', () => {
  beforeEach(() => {
    setupApiMock();
  });

  afterEach(() => {
    cleanupApiMock();
  });

  it('lists bounded definitions with their result policy and active state', async () => {
    setupRelayFetchMock({
      'GET /playlists/definitions': () => relayJson(200, {
        items: [
          mockDynamicPlaylistDefinition({ id: 'def-active', title: 'Active mix' }),
          mockDynamicPlaylistDefinition({
            id: 'def-legacy',
            title: 'Legacy mix',
            isActive: false,
            resultPolicy: null,
          }),
        ],
        nextCursor: null,
      }),
    });

    render(<SmartPlaylistsPage />);

    expect(await screen.findByText('Active mix')).toBeInTheDocument();
    expect(screen.getByText('Legacy mix')).toBeInTheDocument();
    expect(screen.getByText(/Title \(A–Z\) · up to 50 tracks/)).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Retired')).toBeInTheDocument();
    expect(screen.getByText('No result policy')).toBeInTheDocument();
  });

  it('previews an unsaved draft through /playlists/preview', async () => {
    const relay = setupRelayFetchMock({
      'GET /playlists/definitions': () => relayJson(200, { items: [], nextCursor: null }),
      'POST /playlists/preview': () => relayJson(200, evaluationPage()),
    });

    render(<SmartPlaylistsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Playlist Name'), { target: { value: 'Draft mix' } });
    fireEvent.change(within(dialog).getByLabelText('Query'), { target: { value: 'preference.rating >= 4' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Preview' }));

    expect(await within(dialog).findByText('2 matching tracks')).toBeInTheDocument();
    expect(within(dialog).getByText('Preview One')).toBeInTheDocument();
    expect(within(dialog).getByText('More matches exist than this preview shows.')).toBeInTheDocument();

    const preview = relay.requests.find((request) => request.path.endsWith('/playlists/preview'));
    expect(preview?.body).toMatchObject({
      title: 'Draft mix',
      mqlQuery: 'preference.rating >= 4',
      resultPolicy: { order: 'title_asc', maxTracks: 100 },
      mode: 'explicit',
    });
    expect(relay.requests.some((request) => request.method === 'POST' && request.path.endsWith('/playlists/definitions'))).toBe(false);
  });

  it('refuses a maxTracks above the advertised capability', async () => {
    setupRelayFetchMock({
      'GET /playlists/definitions': () => relayJson(200, { items: [], nextCursor: null }),
    });

    render(<SmartPlaylistsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Playlist Name'), { target: { value: 'Too large' } });
    fireEvent.change(within(dialog).getByLabelText('Query'), { target: { value: 'preference.favorite' } });
    fireEvent.change(within(dialog).getByLabelText('Maximum tracks'), { target: { value: '999' } });

    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(within(dialog).getByText('Between 1 and 200')).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText('Maximum tracks'), { target: { value: '10' } });
    expect(within(dialog).getByRole('button', { name: 'Save' })).not.toBeDisabled();
  });

  it('adds a result policy to a legacy definition with a revision guard', async () => {
    const legacy = mockDynamicPlaylistDefinition({
      id: 'def-legacy',
      title: 'Legacy mix',
      revision: 4,
      resultPolicy: null,
    });
    const relay = setupRelayFetchMock({
      'GET /playlists/definitions': () => relayJson(200, { items: [legacy], nextCursor: null }),
      'PUT /playlists/def-legacy': () => relayJson(200, mockPlaylist({ id: 'def-legacy' })),
    });

    render(<SmartPlaylistsPage />);
    expect(await screen.findByText('Legacy mix')).toBeInTheDocument();
    const item = screen.getByText('Legacy mix').closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Set result policy' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByDisplayValue('Legacy mix')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const put = relay.requests.find((request) => request.method === 'PUT');
    expect(put?.path).toContain('/playlists/def-legacy');
    expect(put?.body).toMatchObject({
      revision: 4,
      title: 'Legacy mix',
      mqlQuery: 'preference.favorite',
      resultPolicy: { order: 'title_asc', maxTracks: 100 },
      description: null,
      visibility: 'private',
    });
  });

  it('guides the user to add a policy when evaluation answers 409 result_policy_required', async () => {
    const legacy = mockDynamicPlaylistDefinition({
      id: 'def-legacy',
      title: 'Legacy mix',
      resultPolicy: null,
    });
    setupRelayFetchMock({
      'GET /playlists/definitions': () => relayJson(200, { items: [legacy], nextCursor: null }),
      'GET /playlists/def-legacy': () =>
        relayJson(200, { ...legacy, kind: 'dynamic', entryCount: 0, entries: [] }),
      'GET /playlists/def-legacy/definition': () => relayJson(200, legacy),
      'POST /playlists/def-legacy/evaluations': () =>
        relayJson(409, {
          error: { code: 'result_policy_required', message: 'This playlist needs a result policy.' },
        }),
    });

    render(<SmartPlaylistsPage />);
    expect(await screen.findByText('Legacy mix')).toBeInTheDocument();
    const item = screen.getByText('Legacy mix').closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Play' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This dynamic playlist has no result policy');
    expect(within(screen.getByRole('alert')).getByRole('button', { name: 'Set result policy' })).toBeInTheDocument();
  });

  it('activates and retires an owned definition through /active', async () => {
    const definition = mockDynamicPlaylistDefinition({ id: 'def-1', title: 'Active mix', isActive: true });
    const relay = setupRelayFetchMock({
      'GET /playlists/definitions': () => relayJson(200, { items: [definition], nextCursor: null }),
      'PUT /playlists/def-1/active': () => relayJson(200, { revision: 2 }),
    });

    render(<SmartPlaylistsPage />);
    expect(await screen.findByText('Active mix')).toBeInTheDocument();
    const item = screen.getByText('Active mix').closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Retire' }));

    await waitFor(() => expect(relay.requests.some((request) => request.method === 'PUT')).toBe(true));
    const put = relay.requests.find((request) => request.method === 'PUT');
    expect(put?.path).toContain('/playlists/def-1/active');
    expect(put?.body).toEqual({ revision: 1, isActive: false });
  });

  it('toggles community rating sharing with the server revision', async () => {
    const relay = setupRelayFetchMock({
      'GET /playlists/definitions': () => relayJson(200, { items: [], nextCursor: null }),
      'GET /listener/community-sharing': () => relayJson(200, sharing()),
      'PUT /listener/community-sharing': () =>
        relayJson(200, sharing({ shareRatingsWithCommunity: true, revision: 4 })),
    });

    render(<SmartPlaylistsPage />);
    const toggle = await screen.findByRole('switch', {
      name: 'Share my ratings with community aggregates',
    });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);

    await waitFor(() => expect(toggle).toBeChecked());
    const put = relay.requests.find(
      (request) => request.method === 'PUT' && request.path.endsWith('/listener/community-sharing'),
    );
    expect(put?.body).toEqual({ shareRatingsWithCommunity: true, revision: 3 });
  });
});
