/**
 * Wire → card models for the catalog pages.
 *
 * The migrated pages read the CMA API through `melodee/api.ts`, but the shared
 * cards (`ArtistCard`, `AlbumCard`, `SongCard`) and the queue still speak the
 * view models the rest of the app was built on. This module is the single place
 * that translation happens, so a card never has to know which API produced its
 * row.
 *
 * Facts the CMA read contract does not publish yet stay empty rather than being
 * invented:
 *   - catalog artwork is only published for playlists, so release/artist cards
 *     render their placeholder;
 *   - artist and release lists carry no play/song counts;
 *   - a bare track row carries no artist or release name — the caller must pass
 *     the context it actually knows.
 */

import type { Album, Artist, Playlist, Song } from '../apiModels';
import { artworkUrlFor, catalogArtworkUrl } from './http';
import type {
  WireArtist,
  WireArtistDetail,
  WireRatedArtist,
  WireRatedRelease,
  WireMembership,
  WirePlaylist,
  WirePlaylistDetail,
  WireRelease,
  WireReleaseDetail,
  WireTrack,
} from './wire';

const UNKNOWN_ARTIST: Artist = {
  id: '',
  name: '',
  thumbnailUrl: '',
  imageUrl: '',
  userStarred: false,
  userRating: 0,
  albumCount: 0,
  songCount: 0,
  createdAt: '',
  updatedAt: '',
};

const UNKNOWN_ALBUM: Album = {
  id: '',
  artist: UNKNOWN_ARTIST,
  name: '',
  thumbnailUrl: '',
  imageUrl: '',
  releaseYear: 0,
  userStarred: false,
  userRating: 0,
  songCount: 0,
  durationMs: 0,
  durationFormatted: '',
  createdAt: '',
  updatedAt: '',
  genre: null,
};

/** `m:ss`, or an empty string when the duration is unknown. */
export function formatDuration(durationMs: number | null | undefined): string {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs <= 0) return '';
  const totalSeconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function artistFromCatalog(artist: WireArtist | WireArtistDetail): Artist {
  const detail = 'releaseCount' in artist ? artist : null;
  const artwork = catalogArtworkUrl('artist', artist.id);
  return {
    ...UNKNOWN_ARTIST,
    id: artist.id,
    name: artist.name,
    imageUrl: artwork,
    thumbnailUrl: artwork,
    // `releaseCount`/`trackCreditCount` are the closest published counts; they
    // are not the legacy album/song counts, so they are labelled by the card
    // only where the numbers are meaningful.
    albumCount: detail?.releaseCount ?? 0,
    songCount: detail?.trackCreditCount ?? 0,
  };
}

export function albumFromCatalog(release: WireRelease | WireReleaseDetail): Album {
  const artwork = catalogArtworkUrl('release', release.id);
  // The native Release summary publishes its own totals; the detail's
  // memberships are the same set, so both paths agree.
  // A server that predates the published totals omits them; keep the value
  // unknown (-1) so the card hides the line instead of claiming "0 tracks".
  const songCount = release.trackCount ?? -1;
  const durationMs = release.totalDurationMs ?? -1;
  return {
    ...UNKNOWN_ALBUM,
    id: release.id,
    name: release.title,
    imageUrl: artwork,
    thumbnailUrl: artwork,
    artist: {
      ...UNKNOWN_ARTIST,
      id: release.mainArtist.id,
      name: release.mainArtist.name,
    },
    releaseYear: release.originalYear,
    userStarred: release.favorite ?? false,
    songCount,
    durationMs,
    durationFormatted: formatDuration(durationMs),
  };
}

interface TrackContext {
  artist?: WireArtist | null;
  release?: { id: string; title: string; artist?: WireArtist | null; year?: number } | null;
  favorite?: boolean;
}

/**
 * A playable row from a bare track.
 *
 * `context` is what the page knows; anything absent is left empty so the card
 * shows its own "unknown" label instead of a wrong guess.
 */
/** A rated Artist, carrying the rating the list endpoint published. */
export function artistFromRatedArtist(rated: WireRatedArtist): Artist {
  return {
    ...artistFromCatalog({ id: rated.id, name: rated.name }),
    userRating: rated.rating,
  };
}

/**
 * A rated Release. The ratings list publishes the main Artist as a name rather
 * than an id, so the card can show the attribution without inventing a link.
 */
export function albumFromRatedRelease(rated: WireRatedRelease): Album {
  return {
    ...albumFromCatalog({
      id: rated.id,
      title: rated.title,
      kind: '',
      classification: '',
      originalYear: 0,
      revision: 0,
      favorite: false,
      mainArtist: { id: '', name: rated.mainArtist },
      trackCount: -1,
      totalDurationMs: -1,
    }),
    userRating: rated.rating,
  };
}

export function songFromCatalog(track: WireTrack, context: TrackContext = {}): Song {
  const artist = context.artist ?? context.release?.artist ?? null;
  const release = context.release ?? null;
  const artwork = release ? catalogArtworkUrl('release', release.id) : catalogArtworkUrl('track', track.id);
  return {
    id: track.id,
    title: track.title,
    artist: artist ? { ...UNKNOWN_ARTIST, id: artist.id, name: artist.name } : UNKNOWN_ARTIST,
    album: release
      ? {
          ...UNKNOWN_ALBUM,
          id: release.id,
          name: release.title,
          releaseYear: release.year ?? 0,
          imageUrl: artwork,
          thumbnailUrl: artwork,
          artist: artist ? { ...UNKNOWN_ARTIST, id: artist.id, name: artist.name } : UNKNOWN_ARTIST,
        }
      : UNKNOWN_ALBUM,
    streamUrl: '',
    thumbnailUrl: artwork,
    imageUrl: artwork,
    durationMs: track.durationMs ?? 0,
    durationFormatted: formatDuration(track.durationMs),
    userStarred: context.favorite ?? track.favorite,
    userRating: 0,
    songNumber: track.trackNumber ?? 0,
    bitrate: 0,
    playCount: 0,
    createdAt: '',
    updatedAt: '',
    genre: null,
  };
}

/** A release page row, with the release's own artist and position. */
export function songFromMembership(membership: WireMembership, release: WireReleaseDetail): Song {
  return {
    ...songFromCatalog(
      {
        id: membership.track.id,
        title: membership.displayTitle || membership.track.title,
        favorite: false,
        durationMs: membership.track.durationMs,
      },
      { release: { id: release.id, title: release.title, year: release.originalYear, artist: release.mainArtist } },
    ),
    songNumber: membership.position,
  };
}

export function playlistFromCatalog(playlist: WirePlaylist | WirePlaylistDetail): Playlist {
  const artwork = artworkUrlFor(playlist.artworkUrl) ?? catalogArtworkUrl('playlist', playlist.id);
  return {
    id: playlist.id,
    name: playlist.title,
    description: playlist.description ?? '',
    imageUrl: artwork,
    thumbnailUrl: artwork,
    songCount: playlist.entryCount,
    durationMs: 0,
    durationFormatted: '',
    isPublic: playlist.visibility === 'public',
    owner: {
      id: playlist.ownerId,
      thumbnailUrl: '',
      imageUrl: '',
      username: '',
      email: '',
      isAdmin: false,
      isEditor: false,
      roles: [],
      songsPlayed: 0,
      artistsLiked: 0,
      artistsDisliked: 0,
      albumsLiked: 0,
      albumsDisliked: 0,
      songsLiked: 0,
      songsDisliked: 0,
      createdAt: '',
      updatedAt: '',
    },
    createdAt: '',
    updatedAt: '',
  };
}
