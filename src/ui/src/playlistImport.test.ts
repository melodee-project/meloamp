import { beforeEach, describe, expect, it, vi } from 'vitest';

import { melodeeApi } from './melodee/api';
import { MelodeeApiError } from './melodee/http';
import { matchPlaylistEntries } from './playlistImport';
import { M3uEntry } from './utils/m3u';

vi.mock('./melodee/api', () => ({
  melodeeApi: { track: vi.fn(), search: vi.fn() },
}));

const track = (id: string, title: string) => ({ id, title, favorite: false });

const detail = (id: string, title: string, artists: string[], albums: string[]) => ({
  ...track(id, title),
  credits: artists.map((artistName, position) => ({ artistId: `artist-${position}`, artistName, role: 'performer', position })),
  memberships: albums.map((releaseTitle, position) => ({
    id: `membership-${position}`,
    releaseId: `release-${position}`,
    releaseTitle,
    releaseKind: 'album',
    discNumber: 1,
    position: position + 1,
    isAddition: false,
  })),
  membershipTotal: albums.length,
  membershipsTruncated: false,
  revision: 1,
  genres: [],
});

const searchResult = (tracks: ReturnType<typeof track>[], nextCursor: string | null = null) => ({
  artists: [],
  releases: [],
  tracks,
  nextCursors: { artists: null, releases: null, tracks: nextCursor },
});

const entry = (partial: Partial<M3uEntry>): M3uEntry => ({ reference: partial.reference ?? 'ref', ...partial });

const notFound = () => new MelodeeApiError('not_found', 'Not found', 404);

const mockedTrack = vi.mocked(melodeeApi.track);
const mockedSearch = vi.mocked(melodeeApi.search);

beforeEach(() => {
  vi.clearAllMocks();
  mockedSearch.mockResolvedValue(searchResult([]));
  mockedTrack.mockRejectedValue(notFound());
});

describe('matchPlaylistEntries', () => {
  it('accepts an id the library still has', async () => {
    mockedTrack.mockResolvedValue(detail('t1', 'Anthem', ['Singer'], ['Album']) as never);
    await expect(matchPlaylistEntries([entry({ songId: 't1', title: 'Anthem' })])).resolves.toEqual({
      trackIds: ['t1'],
      unmatched: [],
    });
    expect(mockedSearch).not.toHaveBeenCalled();
  });

  it('falls back to metadata when the id is stale', async () => {
    mockedSearch.mockResolvedValue(searchResult([track('t2', 'Anthem')]));
    await expect(matchPlaylistEntries([entry({ songId: 'gone', title: 'Anthem' })])).resolves.toEqual({
      trackIds: ['t2'],
      unmatched: [],
    });
  });

  it('confirms the artist on the track detail instead of trusting the search row', async () => {
    mockedSearch.mockResolvedValue(searchResult([track('t1', 'Anthem')]));
    mockedTrack.mockResolvedValue(detail('t1', 'Anthem', ['Someone Else'], ['Album']) as never);
    await expect(matchPlaylistEntries([entry({ title: 'Anthem', artist: 'Our Artist' })])).resolves.toEqual({
      trackIds: [],
      unmatched: [entry({ title: 'Anthem', artist: 'Our Artist' })],
    });
    expect(mockedTrack).toHaveBeenCalledWith('t1');
  });

  it('matches an artist case- and whitespace-insensitively', async () => {
    mockedSearch.mockResolvedValue(searchResult([track('t1', 'Anthem')]));
    mockedTrack.mockResolvedValue(detail('t1', 'Anthem', ['Our   Artist'], ['Our Album']) as never);
    await expect(matchPlaylistEntries([entry({ title: 'anthem', artist: 'OUR artist', album: ' our  album ' })])).resolves.toEqual({
      trackIds: ['t1'],
      unmatched: [],
    });
  });

  it('rejects ambiguous metadata rather than guessing', async () => {
    mockedSearch.mockResolvedValue(searchResult([track('t1', 'Anthem'), track('t2', 'Anthem')]));
    mockedTrack.mockImplementation(async (id: string) => detail(id, 'Anthem', ['Our Artist'], ['Our Album']) as never);
    await expect(matchPlaylistEntries([entry({ title: 'Anthem' })])).resolves.toEqual({
      trackIds: [],
      unmatched: [entry({ title: 'Anthem' })],
    });
  });

  it('follows the track cursor before giving up', async () => {
    mockedSearch
      .mockResolvedValueOnce(searchResult([track('other', 'Other')], 'cursor-2'))
      .mockResolvedValueOnce(searchResult([track('t9', 'Anthem')]));
    await expect(matchPlaylistEntries([entry({ title: 'Anthem' })])).resolves.toEqual({
      trackIds: ['t9'],
      unmatched: [],
    });
    expect(mockedSearch).toHaveBeenNthCalledWith(2, 'Anthem', 'tracks', { limit: 100, cursor: 'cursor-2' });
  });

  it('keeps file order and repeated entries, and reports what it could not match', async () => {
    mockedTrack.mockResolvedValue(detail('t1', 'Anthem', ['A'], ['B']) as never);
    mockedSearch.mockResolvedValue(searchResult([track('t2', 'Other Title')]));
    const entries = [
      entry({ songId: 't1', title: 'Anthem' }),
      entry({ title: 'Missing' }),
      entry({ songId: 't1', title: 'Anthem' }),
    ];
    const result = await matchPlaylistEntries(entries);
    expect(result.trackIds).toEqual(['t1', 't1']);
    expect(result.unmatched).toEqual([entry({ title: 'Missing' })]);
  });

  it('propagates a server failure instead of silently skipping the entry', async () => {
    mockedSearch.mockRejectedValue(new MelodeeApiError('internal_error', 'Server error', 500));
    await expect(matchPlaylistEntries([entry({ title: 'Anthem' })])).rejects.toMatchObject({ status: 500 });
  });
});
