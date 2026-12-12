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

/**
 * Release years resolved separately from the Track detail.
 *
 * A Track's membership publishes `{releaseId, releaseTitle}` but no year, and a
 * SongCard labels every row with one. Only the Release detail publishes
 * `originalYear`, so the year is a second, cached lookup keyed by Release id.
 */
const releaseYearCache = new Map<string, number>();

/** Forget cached details when the credential or server changes. */
export function clearTrackDetailCache(): void {
  detailCache.clear();
  releaseYearCache.clear();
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

function readReleaseYear(releaseId: string): number | undefined {
  const year = releaseYearCache.get(releaseId);
  if (year === undefined) return undefined;
  // Same LRU order as the Track details.
  releaseYearCache.delete(releaseId);
  releaseYearCache.set(releaseId, year);
  return year;
}

function writeReleaseYear(releaseId: string, year: number): void {
  if (releaseYearCache.size >= CACHE_LIMIT) {
    const oldest = releaseYearCache.keys().next().value;
    if (oldest !== undefined) releaseYearCache.delete(oldest);
  }
  releaseYearCache.set(releaseId, year);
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
            // The summary membership does not publish a year. A caller that
            // shows it (My Library) fills it from the Release through
            // `songsWithReleaseYears`; everyone else keeps the placeholder.
            year: 0,
          }
        : null,
    }),
    // The Track detail is authoritative for listener state: a list row may
    // carry a stale `favorite`, and a dislike is represented as `-1` on the
    // song-card models.
    userStarred: detail.listenerState?.favorite ?? detail.favorite ?? track.favorite,
    userRating: detail.listenerState?.disliked ? -1 : detail.listenerState?.rating ?? 0,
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
 * Fill each card's Release year from `GET /releases/{id}`.
 *
 * `songsFromTracks` can resolve a Track's Artist and Release membership, but
 * that membership publishes no year, so a SongCard would show `[----]` for
 * every My Library row. The year lives only on the Release detail; reads are
 * bounded and cached for the session, and a failed Release leaves that card's
 * existing unknown-year placeholder instead of failing the list.
 */
export async function songsWithReleaseYears(
  songs: readonly Song[],
  signal: AbortSignal,
  concurrency = 6,
): Promise<Song[]> {
  const releaseIds = [
    ...new Set(
      songs
        .filter((song) => song.album.id !== '' && song.album.releaseYear <= 0)
        .map((song) => song.album.id),
    ),
  ];
  const years = new Map<string, number>();
  let next = 0;

  const worker = async () => {
    for (;;) {
      if (signal.aborted) return;
      const index = next;
      next += 1;
      if (index >= releaseIds.length) return;
      const releaseId = releaseIds[index];
      const cached = readReleaseYear(releaseId);
      if (cached !== undefined) {
        years.set(releaseId, cached);
        continue;
      }
      try {
        const release = await melodeeApi.release(releaseId, signal);
        if (signal.aborted) return;
        writeReleaseYear(releaseId, release.originalYear);
        years.set(releaseId, release.originalYear);
      } catch {
        if (signal.aborted) return;
        // Leave this card's year unknown; the rest of the page still resolves.
      }
    }
  };

  const workers = Math.min(Math.max(1, concurrency), releaseIds.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));

  return songs.map((song) => {
    const year = years.get(song.album.id);
    if (!year || year <= 0 || song.album.releaseYear > 0) return song;
    return { ...song, album: { ...song.album, releaseYear: year } };
  });
}

/**
 * Resolve a set of Track details through the same bounded, cached read that
 * backs `songsFromTracks`.
 *
 * A Release detail publishes memberships as `{id, title}` and no per-Track
 * listener state, so a Release page needs this read for both each row's
 * duration and the caller's favorite/rating/dislike facts. At most
 * `concurrency` requests are in flight; a failed detail maps to `null` so the
 * caller still renders the row, and an abort leaves the remaining ids absent.
 */
export async function trackDetailsFor(
  trackIds: readonly string[],
  signal: AbortSignal,
  concurrency = 6,
): Promise<Map<string, WireTrackDetail | null>> {
  const ids = [...new Set(trackIds)];
  const details = new Map<string, WireTrackDetail | null>();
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
        details.set(trackId, cached);
        continue;
      }
      try {
        const detail = await melodeeApi.track(trackId, signal);
        if (signal.aborted) return;
        writeCached(trackId, detail);
        details.set(trackId, detail);
      } catch {
        if (signal.aborted) return;
        details.set(trackId, null);
      }
    }
  };

  const workers = Math.min(Math.max(1, concurrency), ids.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return details;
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
