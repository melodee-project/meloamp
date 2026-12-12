/**
 * Resolve the Artist/Release context a bare Track row does not carry.
 *
 * The native list endpoints (`/favorites`, `/mql/execute`, `/tracks`, `/search`)
 * publish a `Track` summary: id, title, duration and favorite state, with no
 * Artist or Release. The detail endpoint is the only read that publishes the
 * primary Artist credit and the Track's Release memberships, so list screens
 * that show a full song card resolve those facts here.
 *
 * Requests are bounded (six at a time by default) and successful details are
 * cached for the rest of the session, so switching filters or paging back over
 * the same rows does not re-fetch them. A detail that fails leaves the bare row
 * in place rather than failing the whole page.
 */

import type { Song } from '../apiModels';
import { melodeeApi } from './api';
import { songFromCatalog } from './catalogView';
import { primaryMembership } from './view';
import type { WireRatedTrack, WireTrack, WireTrackDetail } from './wire';

/** Enough to hold several pages of My Library without unbounded growth. */
const CACHE_LIMIT = 500;
const detailCache = new Map<string, WireTrackDetail>();

/** Forget cached details when the credential or server changes. */
export function clearTrackDetailCache(): void {
  detailCache.clear();
}

function readCached(trackId: string): WireTrackDetail | undefined {
  const cached = detailCache.get(trackId);
  if (!cached) return undefined;
  // Refresh insertion order so the oldest *used* entry is evicted first.
  detailCache.delete(trackId);
  detailCache.set(trackId, cached);
  return cached;
}

function writeCached(trackId: string, detail: WireTrackDetail): void {
  if (detailCache.size >= CACHE_LIMIT) {
    const oldest = detailCache.keys().next().value;
    if (oldest !== undefined) detailCache.delete(oldest);
  }
  detailCache.set(trackId, detail);
}

/**
 * The Track's main Artist: the earliest `primary_artist` credit. `primary` is
 * accepted too because older fixtures and imports used the shorter role name.
 */
function primaryArtist(detail: WireTrackDetail): { id: string; name: string } | null {
  const primary = detail.credits.filter((entry) => entry.role === 'primary_artist');
  const legacy = detail.credits.filter((entry) => entry.role === 'primary');
  const credit = [...(primary.length ? primary : legacy)].sort(
    (left, right) => left.position - right.position,
  )[0];
  if (!credit) return null;
  return { id: credit.artistId, name: credit.artistName };
}

/**
 * Combine a list row with the context only its detail publishes.
 *
 * The row stays the source of the visible title, duration and id: the list the
 * user is looking at must not change its text because a detail request answered
 * with a slightly different display value. The detail supplies the Artist,
 * Release and listener state.
 */
export function songWithTrackDetail(track: WireTrack, detail: WireTrackDetail): Song {
  const artist = primaryArtist(detail);
  const membership = primaryMembership(detail.memberships);
  return {
    ...songFromCatalog(track, {
      artist,
      release: membership
        ? {
            id: membership.releaseId,
            title: membership.releaseTitle,
            artist,
            // The summary membership does not publish a year; the card shows its
            // existing unknown-year placeholder rather than inventing one.
            year: 0,
          }
        : null,
    }),
    userRating: detail.listenerState?.rating ?? 0,
    // Position comes from the canonical membership; a bare Track summary has
    // none and must not render a made-up `#0`.
    songNumber: membership?.position ?? 0,
  };
}

/** Convert a Track detail into the card model, including listener state. */
export function songFromTrackDetail(detail: WireTrackDetail): Song {
  return songWithTrackDetail(detail, detail);
}

/**
 * Convert rated Track rows, preserving each rating on the card model.
 *
 * `/ratings/tracks` publishes only `{id, title, rating, ratedAtMillis}`, so the
 * Artist/Release context still comes from the same bounded detail lookup as
 * every other bare Track list; the rating is overlaid afterwards.
 */
export async function songsFromRatedTracks(
  rated: readonly WireRatedTrack[],
  signal: AbortSignal,
): Promise<Song[]> {
  const ratings = new Map(rated.map((entry) => [entry.id, entry.rating]));
  const songs = await songsFromTracks(
    rated.map((entry) => ({ id: entry.id, title: entry.title, favorite: false })),
    signal,
  );
  return songs.map((song) => ({
    ...song,
    userRating: ratings.get(song.id) ?? song.userRating,
  }));
}

/**
 * Resolve a set of Track durations through the same bounded, cached detail
 * read that backs `songsFromTracks`.
 *
 * Release memberships publish only `{id, title}` in Melodee 1.7.0, so a Release
 * page that wants to show each row's time asks here. At most `concurrency`
 * requests are in flight and a failed or aborted detail leaves that id mapping
 * to `null`; the caller still renders the row, just without a duration.
 */
export async function trackDurationsFor(
  trackIds: readonly string[],
  signal: AbortSignal,
  concurrency = 6,
): Promise<Map<string, number | null>> {
  const ids = [...new Set(trackIds)];
  const durations = new Map<string, number | null>();
  let next = 0;

  const worker = async () => {
    for (;;) {
      if (signal.aborted) return;
      const index = next;
      next += 1;
      if (index >= ids.length) return;
      const trackId = ids[index];
      const cached = readCached(trackId);
      if (cached) {
        durations.set(trackId, cached.durationMs ?? null);
        continue;
      }
      try {
        const detail = await melodeeApi.track(trackId, signal);
        if (signal.aborted) return;
        writeCached(trackId, detail);
        durations.set(trackId, detail.durationMs ?? null);
      } catch {
        if (signal.aborted) return;
        durations.set(trackId, null);
      }
    }
  };

  const workers = Math.min(Math.max(1, concurrency), ids.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return durations;
}

/**
 * Convert bare Track rows, fetching the details needed for Artist/Release.
 *
 * The returned array is in the same order as `tracks`. A failed or aborted
 * request falls back to the bare row, which still plays and keeps the list
 * usable.
 */
export async function songsFromTracks(
  tracks: readonly WireTrack[],
  signal: AbortSignal,
  concurrency = 6,
): Promise<Song[]> {
  const songs: Song[] = new Array<Song>(tracks.length);
  let next = 0;

  const worker = async () => {
    for (;;) {
      if (signal.aborted) return;
      const index = next;
      next += 1;
      if (index >= tracks.length) return;
      const track = tracks[index];
      const cached = readCached(track.id);
      if (cached) {
        songs[index] = songWithTrackDetail(track, cached);
        continue;
      }
      try {
        const detail = await melodeeApi.track(track.id, signal);
        if (signal.aborted) return;
        writeCached(track.id, detail);
        songs[index] = songWithTrackDetail(track, detail);
      } catch {
        if (signal.aborted) return;
        songs[index] = songFromCatalog(track);
      }
    }
  };

  const workers = Math.min(Math.max(1, concurrency), tracks.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));

  // Fill any slot an abort left empty so the array never has holes. `songs` is
  // sparse when a worker returned early; Array.from visits every index, unlike
  // `map`, which skips holes.
  return Array.from({ length: tracks.length }, (_, index) => songs[index] ?? songFromCatalog(tracks[index]));
}
