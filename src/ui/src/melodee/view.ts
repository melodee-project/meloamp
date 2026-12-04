/**
 * View models for MeloAmp.
 *
 * The Melodee catalog is normalized the way MusicBrainz is: a `Track` row on the
 * wire is `{id, title, durationMs, favorite}` and says nothing about who performs
 * it or which release carries it. That is deliberate — the same canonical recording
 * can appear on ten releases — but a player has to show "Artist — Title" anyway.
 *
 * So every wire→view mapper takes the *context it actually has*: a release page
 * knows its main artist and track positions, a track detail knows its credits and
 * memberships, a playlist entry knows only its own title. Where context is missing
 * the field stays empty rather than being guessed, and `trackContext.ts` fills it
 * in with an explicit detail request when the UI needs it.
 */

import type {
  WireArtist,
  WireArtistDetail,
  WireHistoryEvent,
  WireMembership,
  WirePlaylist,
  WirePlaylistDetail,
  WirePlaylistEntry,
  WireRecentTrack,
  WireRelease,
  WireReleaseDetail,
  WireShareRecipientItem,
  WireTrack,
  WireTrackCredit,
  WireTrackDetail,
  WireTrackMembershipRef,
} from './wire';

export interface MelodeeArtist {
  id: string;
  name: string;
  /** `person` | `group` | `ensemble` | `orchestra` | `choir` | `organization` | `system`;
   * empty when the caller only has an artist summary (the list rows carry `{id, name}`).
   */
  kind: string;
  sortName: string;
}

export interface MelodeeArtistDetail extends MelodeeArtist {
  aliases: string[];
  releaseCount: number;
  trackCreditCount: number;
}

export interface MelodeeRelease {
  id: string;
  title: string;
  artistName: string;
  year: number;
  /** `real` | `virtual`. */
  kind: string;
  /** `album` | `single` | `ep` | `live` | `compilation` | … (server classification). */
  classification: string;
  /** Release artwork is not part of the public read contract; reserved for UI parity. */
  artworkUrl: string | null;
}

export interface MelodeeTrack {
  id: string;
  title: string;
  /** Empty when the caller had no artist context — see the header comment. */
  artistName: string;
  /** Empty when the caller had no release context. */
  albumTitle: string;
  durationMs: number | null;
  favorite: boolean;
  discNumber: number | null;
  trackNumber: number | null;
  /** A playlist entry whose recording left the catalog is listed but unplayable. */
  available: boolean;
  artworkUrl: string | null;
}

export interface MelodeePlaylist {
  id: string;
  title: string;
  description: string;
  kind: MelodeePlaylistKind;
  trackCount: number;
  updatedAtMillis: number;
  visibility: 'private' | 'public';
  /** Whether the signed-in account owns it; only owners may edit. */
  owned: boolean;
  revision: number;
  artworkUrl: string | null;
}

export type MelodeePlaylistKind = 'static' | 'dynamic' | 'concert';

export interface MelodeeHistoryEntry {
  id: string;
  trackId: string;
  title: string;
  playedAtMillis: number;
  playedMillis: number;
  source: string;
}

export interface MelodeeQueue {
  items: MelodeeTrack[];
  currentIndex: number;
}

/** Artist/release facts a caller already knows about a set of tracks. */
export interface TrackContext {
  artistName?: string;
  albumTitle?: string;
}

/** Primary attribution shown in lists and the now-playing panel. */
export function primaryArtistName(credits: WireTrackCredit[] | undefined): string {
  if (!credits?.length) return '';
  const rank = (credit: WireTrackCredit) => (credit.role === 'primary_artist' ? 0 : credit.role === 'featured_artist' ? 1 : 2);
  const sorted = [...credits].sort((a, b) => rank(a) - rank(b) || a.position - b.position);
  const best = rank(sorted[0]);
  return sorted.filter((credit) => rank(credit) === best).map((credit) => credit.artistName).join(', ');
}

/** The release a track should be labelled with: the first non-addition membership. */
export function primaryMembership(memberships: WireTrackMembershipRef[] | undefined): WireTrackMembershipRef | undefined {
  if (!memberships?.length) return undefined;
  return memberships.find((membership) => !membership.isAddition) ?? memberships[0];
}

export function artistFromWire(artist: WireArtist | WireArtistDetail): MelodeeArtist {
  return {
    id: artist.id,
    name: artist.name,
    kind: 'kind' in artist ? artist.kind : '',
    sortName: 'sortName' in artist ? (artist.sortName ?? artist.name) : artist.name,
  };
}

export function artistDetailFromWire(artist: WireArtistDetail): MelodeeArtistDetail {
  return {
    ...artistFromWire(artist),
    aliases: (artist.aliases ?? []).map((alias) => alias.name),
    releaseCount: artist.releaseCount ?? 0,
    trackCreditCount: artist.trackCreditCount ?? 0,
  };
}

export function releaseFromWire(release: WireRelease | WireReleaseDetail): MelodeeRelease {
  return {
    id: release.id,
    title: release.title,
    artistName: release.mainArtist?.name ?? '',
    year: release.originalYear,
    kind: release.kind,
    classification: release.classification,
    artworkUrl: null,
  };
}

/**
 * A bare catalog row (search, favorites, autoplay, MQL results).
 *
 * `context` is what the surrounding page knows — for example the artist whose
 * discography is being browsed — and is the only source for the artist line.
 */
export function trackFromWire(track: WireTrack, context: TrackContext = {}): MelodeeTrack {
  return {
    id: track.id,
    title: track.title,
    artistName: context.artistName ?? '',
    albumTitle: context.albumTitle ?? '',
    durationMs: track.durationMs ?? null,
    favorite: track.favorite,
    discNumber: null,
    trackNumber: null,
    available: true,
    artworkUrl: null,
  };
}

export function tracksFromWire(tracks: WireTrack[], context: TrackContext = {}): MelodeeTrack[] {
  return tracks.map((track) => trackFromWire(track, context));
}

/** A row of a release page: the release supplies artist, disc and position. */
export function trackFromMembership(membership: WireMembership, release: WireReleaseDetail): MelodeeTrack {
  return {
    id: membership.track.id,
    title: membership.displayTitle || membership.track.title,
    artistName: release.mainArtist?.name ?? '',
    albumTitle: release.title,
    // Release memberships carry no duration; the audio element reports it on load.
    durationMs: null,
    favorite: false,
    discNumber: membership.discNumber,
    trackNumber: membership.position,
    available: true,
    artworkUrl: null,
  };
}

export function tracksFromReleaseDetail(release: WireReleaseDetail): MelodeeTrack[] {
  return (release.tracks ?? []).map((membership) => trackFromMembership(membership, release));
}

/** Track detail: credits supply the artist, the first membership the album. */
export function trackFromDetail(detail: WireTrackDetail): MelodeeTrack {
  const membership = primaryMembership(detail.memberships);
  return {
    id: detail.id,
    title: detail.title,
    artistName: primaryArtistName(detail.credits),
    albumTitle: membership?.displayTitle || membership?.releaseTitle || '',
    durationMs: detail.durationMs ?? null,
    favorite: detail.favorite,
    discNumber: membership?.discNumber ?? null,
    trackNumber: membership?.position ?? null,
    available: Boolean(detail.preferredAsset?.playable),
    artworkUrl: null,
  };
}

/** A playlist row: entries carry a title and an availability flag, nothing else. */
export function trackFromPlaylistEntry(entry: WirePlaylistEntry, context: TrackContext = {}): MelodeeTrack {
  return {
    id: entry.trackId,
    title: entry.title,
    artistName: context.artistName ?? '',
    albumTitle: context.albumTitle ?? '',
    durationMs: null,
    favorite: false,
    discNumber: null,
    trackNumber: entry.position ?? null,
    available: entry.available,
    artworkUrl: null,
  };
}

export function trackFromShareItem(item: WireShareRecipientItem, context: TrackContext = {}): MelodeeTrack {
  return {
    id: item.trackId,
    title: item.title,
    artistName: context.artistName ?? '',
    albumTitle: context.albumTitle ?? '',
    durationMs: item.durationMillis ?? null,
    favorite: false,
    discNumber: item.discNumber ?? null,
    trackNumber: item.position ?? null,
    available: item.playable,
    artworkUrl: null,
  };
}

export function trackFromRecent(recent: WireRecentTrack): MelodeeTrack & { playCount: number; lastPlayedAtMillis: number } {
  return {
    id: recent.trackId,
    title: recent.title,
    artistName: '',
    albumTitle: '',
    durationMs: null,
    favorite: false,
    discNumber: null,
    trackNumber: null,
    available: true,
    artworkUrl: null,
    playCount: recent.playCount,
    lastPlayedAtMillis: recent.lastPlayedAtMillis,
  };
}

export function playlistFromWire(playlist: WirePlaylist | WirePlaylistDetail): MelodeePlaylist {
  return {
    id: playlist.id,
    title: playlist.title,
    description: playlist.description ?? '',
    kind: playlist.kind,
    trackCount: playlist.entryCount,
    updatedAtMillis: playlist.updatedAtMillis,
    visibility: playlist.visibility,
    owned: playlist.owned,
    revision: playlist.revision,
    artworkUrl: playlist.artworkUrl ?? null,
  };
}

export function historyEntryFromWire(event: WireHistoryEvent): MelodeeHistoryEntry {
  return {
    id: event.id,
    trackId: event.trackId,
    title: event.title,
    playedAtMillis: event.occurredAtMillis,
    playedMillis: event.playedMillis,
    source: event.source,
  };
}

/** Merge hydrated detail into a row already on screen without losing its order. */
export function withTrackDetail(row: MelodeeTrack, detail: MelodeeTrack): MelodeeTrack {
  return {
    ...row,
    artistName: detail.artistName || row.artistName,
    albumTitle: detail.albumTitle || row.albumTitle,
    durationMs: detail.durationMs ?? row.durationMs,
    favorite: detail.favorite,
    available: detail.available,
  };
}
