import { afterEach, describe, expect, it, vi } from 'vitest';

import { melodeeApi } from './api';
import { MOCK_RELEASE_DETAIL, mockTrack, mockTrackDetail } from '../test/melodeeFixtures';
import { songFromCatalog } from './catalogView';
import { songsFromTracks, songsWithReleaseYears, songFromTrackDetail, trackDetailsFor } from './trackDetails';

const membership = (overrides: Record<string, unknown> = {}) => ({
  id: 'membership-1',
  releaseId: 'release-1',
  releaseTitle: 'Test Album',
  releaseKind: 'album',
  discNumber: 1,
  position: 1,
  isAddition: false,
  displayTitle: null,
  ...overrides,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('songFromTrackDetail', () => {
  it('maps the primary Artist, the canonical Release and listener state', () => {
    const detail = mockTrackDetail({
      credits: [
        { artistId: 'producer-1', artistName: 'A Producer', role: 'producer', position: 0, billingText: null },
        { artistId: 'artist-1', artistName: 'Primary Artist', role: 'primary_artist', position: 1, billingText: null },
        { artistId: 'artist-2', artistName: 'Second Primary', role: 'primary_artist', position: 2, billingText: null },
      ],
      memberships: [
        membership({ id: 'addition', releaseId: 'bonus-release', releaseTitle: 'Bonus Edition', isAddition: true }),
        membership({ id: 'canonical', releaseId: 'release-1', releaseTitle: 'Test Album', position: 3 }),
      ],
      favorite: true,
      listenerState: { favorite: true, rating: 5, disliked: false, pinned: false },
    });

    const song = songFromTrackDetail(detail);

    expect(song.artist).toMatchObject({ id: 'artist-1', name: 'Primary Artist' });
    expect(song.album).toMatchObject({ id: 'release-1', name: 'Test Album' });
    expect(song.userStarred).toBe(true);
    expect(song.userRating).toBe(5);
    expect(song.songNumber).toBe(3);
    expect(song.durationMs).toBe(240_000);
  });

  it('accepts the legacy `primary` role used by older imports and fixtures', () => {
    const detail = mockTrackDetail({
      credits: [{ artistId: 'artist-1', artistName: 'Legacy Primary', role: 'primary', position: 1, billingText: null }],
    });
    expect(songFromTrackDetail(detail).artist).toMatchObject({ id: 'artist-1', name: 'Legacy Primary' });
  });

  it('prefers the nested listener state over the list row and maps a dislike to -1', () => {
    const liked = songFromTrackDetail(mockTrackDetail({
      favorite: false,
      listenerState: { favorite: true, rating: 3, disliked: false, pinned: false },
    }));
    expect(liked.userStarred).toBe(true);
    expect(liked.userRating).toBe(3);

    const disliked = songFromTrackDetail(mockTrackDetail({
      favorite: true,
      listenerState: { favorite: false, rating: null, disliked: true, pinned: false },
    }));
    expect(disliked.userStarred).toBe(false);
    expect(disliked.userRating).toBe(-1);
  });

  it('leaves the bare row when the detail publishes no credits or memberships', () => {
    const detail = mockTrackDetail({ credits: [], memberships: [] });
    const song = songFromTrackDetail(detail);
    expect(song.artist.name).toBe('');
    expect(song.album.name).toBe('');
  });
});

describe('songsFromTracks', () => {
  it('resolves details in request order and caches them across calls', async () => {
    const first = mockTrack({ id: 'track-cache-a', title: 'First' });
    const second = mockTrack({ id: 'track-cache-b', title: 'Second' });
    const spy = vi.spyOn(melodeeApi, 'track').mockImplementation(async (id: string) => {
      const track = id === first.id ? first : second;
      return mockTrackDetail({
        ...track,
        credits: [{ artistId: `artist-${id}`, artistName: `Artist ${id}`, role: 'primary_artist', position: 1, billingText: null }],
        memberships: [membership({ releaseId: `release-${id}`, releaseTitle: `Album ${id}` })],
      });
    });
    const controller = new AbortController();

    const songs = await songsFromTracks([first, second], controller.signal, 2);
    expect(songs.map((song) => song.id)).toEqual([first.id, second.id]);
    expect(songs.map((song) => song.artist.name)).toEqual([`Artist ${first.id}`, `Artist ${second.id}`]);
    expect(spy).toHaveBeenCalledTimes(2);

    await songsFromTracks([first, second], controller.signal, 2);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('falls back to the bare row when a detail request fails', async () => {
    const track = mockTrack({ id: 'track-failure', title: 'Still Playable' });
    vi.spyOn(melodeeApi, 'track').mockRejectedValue(new Error('detail unavailable'));

    const songs = await songsFromTracks([track], new AbortController().signal);

    expect(songs[0]).toMatchObject({ id: track.id, title: 'Still Playable', userStarred: false });
    expect(songs[0].artist.name).toBe('');
  });

  it('stops issuing detail requests once the page is aborted', async () => {
    const track = mockTrack({ id: 'track-aborted' });
    const spy = vi.spyOn(melodeeApi, 'track');
    const controller = new AbortController();
    controller.abort();

    const songs = await songsFromTracks([track], controller.signal);

    expect(spy).not.toHaveBeenCalled();
    expect(songs[0].id).toBe(track.id);
  });
});

describe('songsWithReleaseYears', () => {
  const song = (releaseId: string, title: string) => songFromCatalog(
    mockTrack({ id: `track-${releaseId}`, title }),
    { release: { id: releaseId, title: `${title} Album` } },
  );

  it('fills each card Release year through a bounded, cached Release read', async () => {
    const spy = vi.spyOn(melodeeApi, 'release').mockImplementation(async (id: string) => ({
      ...MOCK_RELEASE_DETAIL,
      id,
      originalYear: id === 'year-release-a' ? 1999 : 2005,
    }));

    const songs = await songsWithReleaseYears(
      [song('year-release-a', 'First'), song('year-release-b', 'Second')],
      new AbortController().signal,
      2,
    );

    expect(songs.map((entry) => entry.album.releaseYear)).toEqual([1999, 2005]);
    // The resolved Release context (id, title, link) stays on the row.
    expect(songs.map((entry) => [entry.title, entry.album.id, entry.album.name])).toEqual([
      ['First', 'year-release-a', 'First Album'],
      ['Second', 'year-release-b', 'Second Album'],
    ]);

    await songsWithReleaseYears(
      [song('year-release-a', 'First'), song('year-release-b', 'Second')],
      new AbortController().signal,
      2,
    );
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('leaves the year unknown when the Release read fails', async () => {
    vi.spyOn(melodeeApi, 'release').mockRejectedValue(new Error('release unavailable'));

    const [result] = await songsWithReleaseYears(
      [song('year-release-broken', 'Broken')],
      new AbortController().signal,
    );

    expect(result.album.releaseYear).toBe(0);
    expect(result.album.name).toBe('Broken Album');
  });

  it('issues no requests once the signal is aborted', async () => {
    const spy = vi.spyOn(melodeeApi, 'release');
    const controller = new AbortController();
    controller.abort();

    const songs = await songsWithReleaseYears(
      [song('year-release-aborted', 'Aborted')],
      controller.signal,
    );

    expect(spy).not.toHaveBeenCalled();
    expect(songs[0].album.releaseYear).toBe(0);
  });
});

describe('trackDetailsFor', () => {
  it('bounds concurrent detail reads to six and reuses the session cache', async () => {
    let inFlight = 0;
    let peak = 0;
    const spy = vi.spyOn(melodeeApi, 'track').mockImplementation(async (id: string) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      inFlight -= 1;
      return mockTrackDetail({ ...mockTrack({ id }), durationMs: 90_000 });
    });
    const ids = Array.from({ length: 20 }, (_, index) => `duration-track-${index}`);
    const signal = new AbortController().signal;

    const details = await trackDetailsFor(ids, signal);
    expect(peak).toBeLessThanOrEqual(6);
    expect(details.size).toBe(20);
    expect([...details.values()].every((detail) => detail?.durationMs === 90_000)).toBe(true);

    await trackDetailsFor(ids, signal);
    expect(spy).toHaveBeenCalledTimes(20);
  });

  it('leaves a failed detail unknown instead of failing the release', async () => {
    vi.spyOn(melodeeApi, 'track').mockRejectedValue(new Error('track detail unavailable'));
    const details = await trackDetailsFor(['duration-broken'], new AbortController().signal);
    expect(details.get('duration-broken')).toBeNull();
  });

  it('issues no requests once the signal is aborted', async () => {
    const spy = vi.spyOn(melodeeApi, 'track');
    const controller = new AbortController();
    controller.abort();
    const details = await trackDetailsFor(['duration-aborted'], controller.signal);
    expect(spy).not.toHaveBeenCalled();
    expect(details.size).toBe(0);
  });
});
