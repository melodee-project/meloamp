import { afterEach, describe, expect, it, vi } from 'vitest';

import { melodeeApi } from './api';
import { mockTrack, mockTrackDetail } from '../test/melodeeFixtures';
import { songsFromTracks, songFromTrackDetail, trackDurationsFor } from './trackDetails';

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

describe('trackDurationsFor', () => {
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

    const durations = await trackDurationsFor(ids, signal);
    expect(peak).toBeLessThanOrEqual(6);
    expect(durations.size).toBe(20);
    expect([...durations.values()].every((value) => value === 90_000)).toBe(true);

    await trackDurationsFor(ids, signal);
    expect(spy).toHaveBeenCalledTimes(20);
  });

  it('leaves a failed detail unknown instead of failing the release', async () => {
    vi.spyOn(melodeeApi, 'track').mockRejectedValue(new Error('track detail unavailable'));
    const durations = await trackDurationsFor(['duration-broken'], new AbortController().signal);
    expect(durations.get('duration-broken')).toBeNull();
  });

  it('issues no requests once the signal is aborted', async () => {
    const spy = vi.spyOn(melodeeApi, 'track');
    const controller = new AbortController();
    controller.abort();
    const durations = await trackDurationsFor(['duration-aborted'], controller.signal);
    expect(spy).not.toHaveBeenCalled();
    expect(durations.size).toBe(0);
  });
});
