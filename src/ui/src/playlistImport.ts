/**
 * M3U / playlist-file import.
 *
 * A file names recordings in text; the library identifies them by id. Each entry
 * is resolved against the Melodee catalog and only imported when it identifies
 * exactly one track: ambiguous metadata must never silently import the wrong
 * recording, so more than one match is an unmatched entry, not a coin flip.
 *
 * A base `Track` carries only `id`, `title`, `durationMs` and `favorite`, so
 * artist and album are confirmed on the track's detail (its credits and
 * memberships) rather than guessed from the search row.
 */

import { melodeeApi } from './melodee/api';
import { MelodeeApiError } from './melodee/http';
import type { WireTrack, WireTrackDetail } from './melodee/wire';
import { M3uEntry } from './utils/m3u';

const PAGE_SIZE = 100;

const normalize = (value: string | undefined | null): string =>
  (value ?? '').normalize('NFKC').trim().replace(/\s+/s, ' ').toLowerCase();

/** The credit names that describe a track, for matching against file metadata. */
function trackNames(track: WireTrack | WireTrackDetail): { artists: string[]; albums: string[] } {
  const detail = track as WireTrackDetail;
  const artists = (detail.credits ?? []).map((credit) => credit.artistName);
  const albums = (detail.memberships ?? []).map((membership) => membership.releaseTitle);
  return { artists, albums };
}

/** Whether a candidate really is the recording the file entry describes. */
function entryMatches(entry: M3uEntry, track: WireTrack): boolean {
  if (normalize(track.title) !== normalize(entry.title)) return false;
  if (!entry.artist && !entry.album) return true;
  const names = trackNames(track);
  if (entry.artist && !names.artists.some((name) => normalize(name) === normalize(entry.artist))) return false;
  if (entry.album && !names.albums.some((name) => normalize(name) === normalize(entry.album))) return false;
  return true;
}

/** Look up a track by the id the file claims, rejecting an id that is not in the library. */
async function resolveById(songId: string): Promise<string | null> {
  try {
    const track = await melodeeApi.track(songId);
    return track.id === songId ? track.id : null;
  } catch (error) {
    if (error instanceof MelodeeApiError && (error.status === 404 || error.status === 400)) return null;
    throw error;
  }
}

/**
 * Find the one track a file entry describes.
 *
 * Search narrows by title; each candidate is then confirmed on its detail, so an
 * entry naming an artist or album cannot match a same-typed recording. Browsing
 * stops as soon as a second match appears.
 */
async function resolveByMetadata(entry: M3uEntry): Promise<string | null> {
  if (!entry.title) return null;
  let cursor: string | null = null;
  const found: string[] = [];

  for (;;) {
    const results = await melodeeApi.search(entry.title, 'tracks', { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) });
    const candidates = results.tracks ?? [];
    for (const candidate of candidates) {
      const detailed = entry.artist || entry.album ? await melodeeApi.track(candidate.id) : candidate;
      if (entryMatches(entry, detailed)) {
        found.push(detailed.id);
        // Ambiguous metadata must not silently import the wrong recording.
        if (found.length > 1) return null;
      }
    }
    if (found.length || candidates.length === 0) break;
    cursor = results.nextCursors?.tracks ?? null;
    if (!cursor) break;
  }

  return found.length === 1 ? found[0] : null;
}

async function resolveEntry(entry: M3uEntry): Promise<string | null> {
  if (entry.songId) {
    const byId = await resolveById(entry.songId);
    if (byId) return byId;
  }
  return resolveByMetadata(entry);
}

/** Resolve track ids in file order, preserving repeated playlist entries. */
export async function matchPlaylistEntries(
  entries: M3uEntry[],
): Promise<{ trackIds: string[]; unmatched: M3uEntry[] }> {
  const trackIds: string[] = [];
  const unmatched: M3uEntry[] = [];
  const cache = new Map<string, string | null>();

  for (const entry of entries) {
    const key = JSON.stringify([entry.songId, entry.artist, entry.title, entry.album]);
    if (!cache.has(key)) cache.set(key, await resolveEntry(entry));
    const id = cache.get(key);
    if (id) trackIds.push(id);
    else unmatched.push(entry);
  }

  return { trackIds, unmatched };
}
