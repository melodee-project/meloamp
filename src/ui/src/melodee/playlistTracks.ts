import { melodeeApi } from './api';
import { songFromCatalog } from './catalogView';
import { MelodeeApiError } from './http';
import type { WirePlaylist, WirePlaylistDetail } from './wire';
import type { Song } from '../apiModels';

/** Static entries include duplicates; dynamic playlists page their evaluation. */
export async function readPlaylistTracks(
  id: string,
  signal?: AbortSignal,
): Promise<{ detail: WirePlaylistDetail; songs: Song[] }> {
  const detail = await melodeeApi.playlist(id, { limit: 100 }, signal);
  if (detail.kind !== 'dynamic')
    return {
      detail,
      songs: detail.entries
        .filter((entry) => entry.available)
        .map((entry) => songFromCatalog({ id: entry.trackId, title: entry.title, favorite: false })),
    };
  const tracks = [...(detail.evaluated?.items ?? [])];
  let cursor = detail.evaluated?.nextCursor;
  const seen = new Set<string>();
  while (cursor) {
    if (seen.has(cursor)) throw new MelodeeApiError('invalid_cursor', 'invalid_cursor', 502);
    seen.add(cursor);
    const next = await melodeeApi.playlist(id, { limit: 100, cursor }, signal);
    if (next.revision !== detail.revision)
      throw new MelodeeApiError('revision_conflict', 'revision_conflict', 409);
    tracks.push(...(next.evaluated?.items ?? []));
    cursor = next.evaluated?.nextCursor;
  }
  return { detail, songs: tracks.map((track) => songFromCatalog(track)) };
}

/** The inventory must follow cursors before filtering out dynamic playlists. */
export async function readPlaylists(signal?: AbortSignal): Promise<WirePlaylist[]> {
  const items: WirePlaylist[] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const page = await melodeeApi.playlists({ limit: 100, cursor }, signal);
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
    if (cursor && seen.has(cursor)) throw new MelodeeApiError('invalid_cursor', 'invalid_cursor', 502);
    if (cursor) seen.add(cursor);
  } while (cursor);
  return items;
}
