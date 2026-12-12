/**
 * Resolve Release/Artist facts for lists that publish only ids.
 *
 * The native API has no release-favorites or dislike list: the portable
 * listener document (`GET /user-state/export`) carries the ids, while the
 * Release and Artist detail endpoints carry the titles and names. These helpers
 * turn an id page into cards with a small cache and bounded concurrency, so the
 * My Library Albums/Artists tabs do not have to guess or show raw ids.
 */

import type { Album, Artist } from '../apiModels';
import { melodeeApi } from './api';
import { albumFromCatalog, artistFromCatalog } from './catalogView';
import type { WireArtistDetail, WireReleaseDetail } from './wire';

const CACHE_LIMIT = 300;
const releaseCache = new Map<string, WireReleaseDetail>();
const artistCache = new Map<string, WireArtistDetail>();

/** Forget cached details when the credential or server changes. */
export function clearLibraryDetailCache(): void {
  releaseCache.clear();
  artistCache.clear();
}

function readCached<T>(cache: Map<string, T>, id: string): T | undefined {
  const cached = cache.get(id);
  if (!cached) return undefined;
  cache.delete(id);
  cache.set(id, cached);
  return cached;
}

function writeCached<T>(cache: Map<string, T>, id: string, value: T): void {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(id, value);
}

/**
 * Run `mapper` over every item with at most `concurrency` requests in flight.
 * A mapper that throws yields `null` for that item, so one missing Release does
 * not blank the whole page. An aborted page leaves the remaining slots `null`.
 */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  signal: AbortSignal,
  mapper: (item: T) => Promise<R>,
  concurrency = 6,
): Promise<(R | null)[]> {
  const results: (R | null)[] = new Array<R | null>(items.length).fill(null);
  let next = 0;
  const worker = async () => {
    for (;;) {
      if (signal.aborted) return;
      const index = next;
      next += 1;
      if (index >= items.length) return;
      try {
        results[index] = await mapper(items[index]);
      } catch {
        results[index] = null;
      }
    }
  };
  const workers = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return results;
}

/**
 * A Release detail nests the caller's rating in `listenerState`, but publishes
 * no summary Track totals; `albumFromCatalog` derives the count from the
 * memberships and leaves the duration hidden until each Track is resolved.
 */
function withListenerState(album: Album, detail: WireReleaseDetail): Album {
  return {
    ...album,
    userRating: detail.listenerState?.rating ?? album.userRating,
  };
}

/** Resolve Release ids into cards, preserving the input order. */
export async function albumsFromReleaseIds(ids: readonly string[], signal: AbortSignal): Promise<Album[]> {
  const unique = [...new Set(ids)];
  const albums = await mapWithConcurrency(unique, signal, async (id) => {
    const cached = readCached(releaseCache, id);
    if (cached) return withListenerState(albumFromCatalog(cached), cached);
    const detail = await melodeeApi.release(id, signal);
    if (signal.aborted) return null;
    writeCached(releaseCache, id, detail);
    return withListenerState(albumFromCatalog(detail), detail);
  });
  return albums.filter((album): album is Album => album !== null);
}

/** Resolve Artist ids into cards, preserving the input order. */
export async function artistsFromArtistIds(ids: readonly string[], signal: AbortSignal): Promise<Artist[]> {
  const unique = [...new Set(ids)];
  const artists = await mapWithConcurrency(unique, signal, async (id) => {
    const cached = readCached(artistCache, id);
    if (cached) return artistFromCatalog(cached);
    const detail = await melodeeApi.artist(id, { limit: 1 }, signal);
    if (signal.aborted) return null;
    writeCached(artistCache, id, detail);
    return artistFromCatalog(detail);
  });
  return artists.filter((artist): artist is Artist => artist !== null);
}
