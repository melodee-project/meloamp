import { describe, expect, it } from 'vitest';

import { albumFromCatalog, artistFromCatalog, playlistFromCatalog, songFromCatalog } from './catalogView';
import { catalogArtworkUrl } from './http';
import type { WireRelease, WireReleaseDetail, WireTrack } from './wire';

const artistId = '01a242dd-dbb9-7584-a0d6-c41ebe2048bb';
const releaseId = '01a242dd-dbbd-71bf-9a2d-763c8cfd9587';
const trackId = '01a242de-4668-74db-b79c-fae5ad2edb9e';

const track: WireTrack = { id: trackId, title: '108 Swing', favorite: false };

const release: WireRelease = {
  id: releaseId,
  title: 'Rez Bina',
  kind: 'real',
  classification: 'studio',
  originalYear: 2026,
  revision: 1,
  mainArtist: { id: artistId, name: '18 Figures' },
};

const releaseDetail: WireReleaseDetail = {
  ...release,
  tracks: [
    {
      id: 'membership-1',
      discNumber: 1,
      position: 1,
      isAddition: false,
      track: { id: trackId, title: '108 Swing' },
    },
    {
      id: 'membership-2',
      discNumber: 1,
      position: 2,
      isAddition: false,
      track: { id: 'track-2', title: 'Second' },
    },
  ],
  listenerState: { favorite: true, rating: 4, disliked: false, pinned: false },
};

describe('catalog artwork URLs', () => {
  it('addresses the owner image through the same-origin relay', () => {
    expect(catalogArtworkUrl('release', releaseId)).toBe(
      `/relay/api/v1/artworks/release/${encodeURIComponent(releaseId)}`,
    );
    expect(catalogArtworkUrl('artist', artistId)).toBe(
      `/relay/api/v1/artworks/artist/${encodeURIComponent(artistId)}`,
    );
  });

  it('puts the artwork URL on the artist and release cards', () => {
    expect(artistFromCatalog(release.mainArtist).imageUrl).toBe(
      `/relay/api/v1/artworks/artist/${encodeURIComponent(artistId)}`,
    );
    expect(albumFromCatalog(release).imageUrl).toBe(
      `/relay/api/v1/artworks/release/${encodeURIComponent(releaseId)}`,
    );
  });

  it('uses the release cover when the row knows its release, else the track image', () => {
    const withRelease = songFromCatalog(track, { release: { id: releaseId, title: release.title } });
    expect(withRelease.imageUrl).toBe(`/relay/api/v1/artworks/release/${encodeURIComponent(releaseId)}`);
    expect(withRelease.album.imageUrl).toBe(withRelease.imageUrl);

    const bare = songFromCatalog(track);
    expect(bare.imageUrl).toBe(`/relay/api/v1/artworks/track/${encodeURIComponent(trackId)}`);
  });

  it('prefers the playlist artwork URL the server publishes', () => {
    const playlist = {
      id: 'playlist-1',
      ownerId: 'account-1',
      title: 'Mix',
      kind: 'static' as const,
      visibility: 'private' as const,
      revision: 1,
      entryCount: 3,
      updatedAtMillis: 1,
      owned: true,
      artworkUrl: '/api/v1/artworks/01a242dd-e97f-7220-b482-953b1c148df3/1/500',
    };
    expect(playlistFromCatalog(playlist).imageUrl).toBe(
      '/relay/api/v1/artworks/01a242dd-e97f-7220-b482-953b1c148df3/1/500',
    );
  });
});

describe('release totals in the view model', () => {
  it('leaves a bare Release summary unknown so the card hides its totals', () => {
    const album = albumFromCatalog(release);
    expect(album.songCount).toBe(-1);
    expect(album.durationMs).toBe(-1);
    expect(album.userStarred).toBe(false);
  });

  it('derives the count from memberships and reads favorite state from listenerState', () => {
    const album = albumFromCatalog(releaseDetail);
    expect(album.songCount).toBe(2);
    // Durations are withheld until every membership's Track detail is known.
    expect(album.durationMs).toBe(-1);
    expect(album.userStarred).toBe(true);
  });

  it('sums durations only when every resolved Track supplies one', () => {
    const complete = albumFromCatalog(releaseDetail, {
      trackDurations: new Map([[trackId, 180_000], ['track-2', 200_000]]),
    });
    expect(complete.durationMs).toBe(380_000);
    expect(complete.durationFormatted).toBe('6:20');

    const partial = albumFromCatalog(releaseDetail, {
      trackDurations: new Map([[trackId, 180_000]]),
    });
    expect(partial.durationMs).toBe(-1);
    expect(partial.durationFormatted).toBe('');
  });
});
