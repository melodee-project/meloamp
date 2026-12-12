import { melodeeApi } from './api';
import { MelodeeApiError } from './http';
import { songsFromTracks } from './trackDetails';
import type {
  WireDynamicPlaylistDefinition,
  WireDynamicPlaylistDefinitionDocument,
  WirePlaylist,
  WirePlaylistDetail,
  WirePlaylistEntry,
  WirePlaylistEvaluationPage,
  WireTrack,
} from './wire';
import type { Song } from '../apiModels';

/** The contract's largest evaluation page, used to keep a session bounded. */
const EVALUATION_PAGE_SIZE = 100;

export interface PlaylistPlayback {
  detail: WirePlaylistDetail;
  /** Present for a dynamic playlist when the server publishes its definition. */
  definition: WireDynamicPlaylistDefinitionDocument | null;
  /** The bounded evaluation session the tracks were read from, when there is one. */
  evaluation: WirePlaylistEvaluationPage | null;
  songs: Song[];
  /**
   * True when a legacy dynamic playlist has no `resultPolicy` and cannot be
   * evaluated until the caller adds one (`409 result_policy_required`).
   */
  resultPolicyRequired: boolean;
}

function isAbort(error: unknown): boolean {
  return (error as Error | undefined)?.name === 'AbortError';
}

function isResultPolicyRequired(error: unknown): boolean {
  return error instanceof MelodeeApiError && error.code === 'result_policy_required';
}

/** Follow a saved evaluation's opaque cursors into one bounded item list. */
async function readEvaluation(
  first: WirePlaylistEvaluationPage,
  signal?: AbortSignal,
): Promise<WirePlaylistEvaluationPage> {
  const items = [...first.items];
  let last = first;
  let cursor = first.nextCursor ?? undefined;
  const seen = new Set<string>();
  while (cursor) {
    if (seen.has(cursor)) throw new MelodeeApiError('invalid_cursor', 'invalid_cursor', 502);
    seen.add(cursor);
    last = await melodeeApi.playlistEvaluation(
      first.evaluationId,
      { pageSize: EVALUATION_PAGE_SIZE, cursor },
      signal,
    );
    if (last.evaluationId !== first.evaluationId) {
      throw new MelodeeApiError('revision_conflict', 'revision_conflict', 409);
    }
    items.push(...last.items);
    cursor = last.nextCursor ?? undefined;
  }
  return { ...last, items };
}

/** Follow the legacy embedded evaluation cursors on `GET /playlists/{id}`. */
async function readLegacyTracks(
  detail: WirePlaylistDetail,
  signal?: AbortSignal,
): Promise<WireTrack[] | null> {
  const embedded = detail.evaluated;
  if (!embedded) return null;
  const items = [...embedded.items];
  let cursor = embedded.nextCursor ?? undefined;
  const seen = new Set<string>();
  while (cursor) {
    if (seen.has(cursor)) throw new MelodeeApiError('invalid_cursor', 'invalid_cursor', 502);
    seen.add(cursor);
    const next = await melodeeApi.playlist(detail.id, { limit: 100, cursor }, signal);
    if (next.revision !== detail.revision) {
      throw new MelodeeApiError('revision_conflict', 'revision_conflict', 409);
    }
    items.push(...(next.evaluated?.items ?? []));
    cursor = next.evaluated?.nextCursor ?? undefined;
  }
  return items;
}

/**
 * The bare Track rows a playlist evaluation publishes.
 *
 * An evaluation item is `{trackId, title, duration, available}`: it carries no
 * Artist or Release, so the shared detail read resolves those (and the Release
 * cover) for the card model.
 */
function tracksFromEvaluation(evaluation: WirePlaylistEvaluationPage | null): WireTrack[] {
  return (evaluation?.items ?? [])
    .filter((item) => item.available)
    .map((item) => ({
      id: item.trackId,
      title: item.title,
      favorite: false,
      durationMs: item.durationMillis ?? null,
    }));
}

/** The playable Track rows behind a static or concert playlist's entries. */
function tracksFromEntries(entries: readonly WirePlaylistEntry[]): WireTrack[] {
  return entries
    .filter((entry) => entry.available)
    .map((entry) => ({ id: entry.trackId, title: entry.title, favorite: false }));
}

/**
 * Resolve a playlist's playable rows.
 *
 * Static playlists keep their explicit, possibly repeated, entries. A dynamic
 * playlist with a `resultPolicy` starts a fresh bounded evaluation
 * (`POST /playlists/{id}/evaluations`) and follows its pages; a legacy
 * null-policy definition falls back to the embedded evaluation and reports
 * `resultPolicyRequired` instead of failing the page.
 *
 * Melodee registers cover art on the Release, while playlist and evaluation
 * rows publish only a Track summary. Pointing a card at
 * `/artworks/track/{id}` therefore lands on the built-in "Not Found"
 * placeholder for essentially every song. Every row is resolved through
 * `songsFromTracks`, which reads the Track's canonical membership (bounded to
 * six concurrent, cached for the session) so the card can address the Release
 * artwork and show Artist/Release metadata.
 */
export async function readPlaylistTracks(
  id: string,
  signal?: AbortSignal,
): Promise<PlaylistPlayback> {
  const requestSignal = signal ?? new AbortController().signal;
  const detail = await melodeeApi.playlist(id, { limit: 100 }, signal);
  if (detail.kind !== 'dynamic') {
    return {
      detail,
      definition: null,
      evaluation: null,
      songs: await songsFromTracks(tracksFromEntries(detail.entries), requestSignal),
      resultPolicyRequired: false,
    };
  }

  let definition: WireDynamicPlaylistDefinitionDocument | null = null;
  let definitionPolicyRequired = false;
  try {
    definition = await melodeeApi.playlistDefinition(id, signal);
  } catch (error) {
    if (isAbort(error)) throw error;
    // A legacy null-policy definition cannot be exported (409), and a server
    // predating definitions answers 404; both still publish the embedded
    // evaluation on the playlist detail.
    definitionPolicyRequired = isResultPolicyRequired(error);
  }

  if (definition?.resultPolicy) {
    const first = await melodeeApi.createPlaylistEvaluation(
      id,
      { revision: detail.revision, mode: 'explicit', pageSize: EVALUATION_PAGE_SIZE },
      undefined,
      signal,
    );
    const evaluation = await readEvaluation(first, signal);
    return {
      detail,
      definition,
      evaluation,
      songs: await songsFromTracks(tracksFromEvaluation(evaluation), requestSignal),
      resultPolicyRequired: false,
    };
  }

  const legacyTracks = await readLegacyTracks(detail, signal);
  if (legacyTracks) {
    return {
      detail,
      definition,
      evaluation: null,
      songs: await songsFromTracks(legacyTracks, requestSignal),
      resultPolicyRequired: definitionPolicyRequired || (definition !== null && definition.resultPolicy == null),
    };
  }

  if (definitionPolicyRequired) {
    return { detail, definition, evaluation: null, songs: [], resultPolicyRequired: true };
  }

  // No embedded result and a definition exists but lacks a policy: the server
  // answers 409 result_policy_required. Report it as state, not as a failure.
  try {
    const first = await melodeeApi.createPlaylistEvaluation(
      id,
      { revision: detail.revision, mode: 'explicit', pageSize: EVALUATION_PAGE_SIZE },
      undefined,
      signal,
    );
    const evaluation = await readEvaluation(first, signal);
    return {
      detail,
      definition,
      evaluation,
      songs: await songsFromTracks(tracksFromEvaluation(evaluation), requestSignal),
      resultPolicyRequired: false,
    };
  } catch (error) {
    if (isAbort(error)) throw error;
    if (!isResultPolicyRequired(error)) throw error;
    return { detail, definition, evaluation: null, songs: [], resultPolicyRequired: true };
  }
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

/** Every visible personal dynamic definition, following the management cursors. */
export async function readPlaylistDefinitions(
  signal?: AbortSignal,
  params: { state?: 'active' | 'inactive' | 'all'; view?: 'mine' | 'shared' } = {},
): Promise<WireDynamicPlaylistDefinition[]> {
  const items: WireDynamicPlaylistDefinition[] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const page = await melodeeApi.playlistDefinitions(
      { limit: 100, state: 'all', ...params, cursor },
      signal,
    );
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
    if (cursor && seen.has(cursor)) throw new MelodeeApiError('invalid_cursor', 'invalid_cursor', 502);
    if (cursor) seen.add(cursor);
  } while (cursor);
  return items;
}
