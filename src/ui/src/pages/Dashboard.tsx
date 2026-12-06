/**
 * Home dashboard, read from the CMA API.
 *
 * The cards read instance-wide `/stats/catalog` totals (unless the listener has
 * hidden them), the recent sections use the catalog lists the native contract
 * publishes, and the Pinned section comes from the account's portable state.
 */

import React, { useState } from 'react';
import { Box, CircularProgress, IconButton, Typography } from '@mui/material';
import { ArrowBackIos, ArrowForwardIos, Refresh } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';

import { Statistic, StatisticType, Artist, Album, Playlist } from '../apiModels';
import ArtistCard from '../components/ArtistCard';
import AlbumCard from '../components/AlbumCard';
import PlaylistCard from '../components/PlaylistCard';
import RandomPlayButton from '../components/RandomPlayButton';
import StatisticCard from '../components/StatisticCard';
import ErrorState from '../components/ErrorState';
import { useApiEffect } from '../hooks/useApiEffect';
import { readUserSettings } from '../settings';
import { getErrorMessage } from '../utils/errors';
import { melodeeApi } from '../melodee/api';
import { albumFromCatalog, artistFromCatalog, playlistFromCatalog } from '../melodee/catalogView';
import type { WireCatalogStats, WireRelease } from '../melodee/wire';

/** Turn the instance-wide catalog and play totals into the dashboard's cards. */
function statisticsFrom(stats: WireCatalogStats): Statistic[] {
  const hours = Math.round((stats.totalDurationMs / 3_600_000) * 10) / 10;
  return [
    { type: StatisticType.COUNT, title: 'plays', data: String(stats.plays) },
    { type: StatisticType.INFORMATION, title: 'hours', data: String(hours) },
    { type: StatisticType.INFORMATION, title: 'artists', data: String(stats.artists) },
    { type: StatisticType.INFORMATION, title: 'releases', data: String(stats.releases) },
    { type: StatisticType.INFORMATION, title: 'tracks', data: String(stats.tracks) },
  ];
}

/** A pinned Release whose detail could not be loaded still keeps its title. */
function pinnedFallbackRelease(releaseId: string, title: string | null | undefined, artist: string | null | undefined): WireRelease {
  return {
    id: releaseId,
    title: title ?? '',
    kind: '',
    classification: '',
    originalYear: 0,
    revision: 1,
    mainArtist: { id: '', name: artist ?? '' },
    favorite: false,
    trackCount: -1,
    totalDurationMs: -1,
  };
}

interface DashboardProps {
  recentLimit?: number;
  /** Listener settings may hide the instance-wide catalog cards. */
  showCatalogStats?: boolean;
}

function Dashboard({ recentLimit, showCatalogStats = true }: DashboardProps) {
  const { t } = useTranslation();
  const [stats, setStats] = useState<Statistic[] | null>(null);
  const [recentArtists, setRecentArtists] = useState<Artist[]>([]);
  const [recentAlbums, setRecentAlbums] = useState<Album[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [pinnedArtists, setPinnedArtists] = useState<Artist[]>([]);
  const [pinnedAlbums, setPinnedAlbums] = useState<Album[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refetchToken, setRefetchToken] = useState(0);
  const limit = recentLimit ?? 10;

  useApiEffect(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const statsRequest = showCatalogStats
          ? melodeeApi.catalogStats(signal).catch(() => null)
          : Promise.resolve(null);
        // The cards are instance-wide facts; the catalog lists supply only the
        // recent sections.
        const [statsResult, artistsPage, releasesPage, playlistsPage, stateResult] = await Promise.all([
          statsRequest,
          melodeeApi.artists({ limit }, signal),
          melodeeApi.releases({ limit }, signal),
          melodeeApi.playlists({ limit: 10 }, signal),
          melodeeApi.userStateExport(signal).catch(() => null),
        ]);
        if (signal.aborted) return;
        setStats(statsResult ? statisticsFrom(statsResult) : null);
        setRecentArtists(artistsPage.items.map(artistFromCatalog));
        setRecentAlbums(releasesPage.items.map(albumFromCatalog));
        setPlaylists(playlistsPage.items.map(playlistFromCatalog));

        const state = stateResult?.document;
        setPinnedArtists(
          (state?.artistPins ?? []).flatMap((pin) =>
            pin.artist.artistId
              ? [artistFromCatalog({ id: pin.artist.artistId, name: pin.artist.name ?? '' })]
              : [],
          ),
        );
        const releasePins = state?.releasePins ?? [];
        const pinned = await Promise.all(
          releasePins.map(async (pin) => {
            const releaseId = pin.release.releaseId;
            if (!releaseId) return null;
            const detail = await melodeeApi.release(releaseId, signal).catch(() => null);
            if (signal.aborted) return null;
            return albumFromCatalog(
              detail ?? pinnedFallbackRelease(releaseId, pin.release.title, pin.release.artist),
            );
          }),
        );
        if (signal.aborted) return;
        setPinnedAlbums(pinned.filter((album): album is Album => album !== null));
      } catch (cause) {
        if (signal.aborted) return;
        setError(getErrorMessage(cause, t('dashboard.loadError', 'Failed to load dashboard data. Please try again.')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [limit, refetchToken, showCatalogStats, t],
  );

  if (loading) return <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box>;
  if (error) return <ErrorState message={error} onRetry={() => setRefetchToken((token) => token + 1)} fullPage />;

  const pinnedCount = pinnedArtists.length + pinnedAlbums.length;

  return (
    <Box sx={{ p: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 3 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap' }}>
          {showCatalogStats && stats?.map((stat, index) => <StatisticCard key={index} stat={stat} />)}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, ml: 2 }}>
          <RandomPlayButton variant="button" />
          <IconButton
            aria-label={t('common.refresh')}
            onClick={() => setRefetchToken((token) => token + 1)}
            disabled={loading}
          >
            <Refresh />
          </IconButton>
        </Box>
      </Box>

      {pinnedCount > 0 && (
        <>
          <Typography variant="h5" gutterBottom>{t('dashboard.pinned', 'Pinned')}</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'flex-start', mb: 3 }}>
            {pinnedArtists.map((artist) => <ArtistCard key={`pinned-artist-${artist.id}`} artist={artist} compact />)}
            {pinnedAlbums.map((album) => <AlbumCard key={`pinned-release-${album.id}`} album={album} compact />)}
          </Box>
        </>
      )}

      <Typography variant="h5" gutterBottom>{t('dashboard.recentArtists')}</Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'flex-start', mb: 3 }}>
        {recentArtists.map((artist) => (
          <ArtistCard key={artist.id} artist={artist} compact />
        ))}
      </Box>
      <Typography variant="h5" gutterBottom>{t('dashboard.recentAlbums')}</Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'flex-start', mb: 3 }}>
        {recentAlbums.map((album) => (
          <AlbumCard key={album.id} album={album} compact />
        ))}
      </Box>
      <Typography variant="h5" gutterBottom>{t('dashboard.yourPlaylists')}</Typography>
      <Box sx={{ width: '100%' }}>
        <PlaylistScroller playlists={playlists} />
      </Box>
    </Box>
  );
}

// Horizontal scroller for playlists
function PlaylistScroller({ playlists }: { playlists: Playlist[] }) {
  const { t } = useTranslation();
  const [start, setStart] = useState(0);
  const visibleCount = 5;
  const max = playlists.length;
  const canBack = start > 0;
  const canForward = start + visibleCount < max;

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', overflow: 'hidden' }}>
      <IconButton
        onClick={() => setStart(Math.max(0, start - visibleCount))}
        disabled={!canBack}
        aria-label={t('dashboard.scrollBack', 'Scroll playlists back')}
      >
        <ArrowBackIos />
      </IconButton>
      <Box sx={{ display: 'flex', overflowX: 'auto', flex: 1 }}>
        {playlists.slice(start, start + visibleCount).map((playlist) => (
          <PlaylistCard key={playlist.id} playlist={playlist} />
        ))}
      </Box>
      <IconButton
        onClick={() => setStart(Math.min(max - visibleCount, start + visibleCount))}
        disabled={!canForward}
        aria-label={t('dashboard.scrollForward', 'Scroll playlists forward')}
      >
        <ArrowForwardIos />
      </IconButton>
    </Box>
  );
}

export default function DashboardWrapper() {
  const { dashboardRecentLimit, showCatalogStats } = readUserSettings();
  return <Dashboard recentLimit={dashboardRecentLimit} showCatalogStats={showCatalogStats} />;
}
