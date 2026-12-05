/**
 * Home dashboard, read from the CMA API.
 *
 * The old page asked for administrator-only `/system/stats`, recent artists and
 * albums from endpoints the native server does not have. It now uses the
 * listener's own statistics (`/stats/listening`) and the catalog lists the
 * native contract publishes; the sections keep their card layouts.
 */

import React, { useState } from 'react';
import { Box, CircularProgress, IconButton, Typography } from '@mui/material';
import { ArrowBackIos, ArrowForwardIos, Refresh } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';

import { Statistic, StatisticType, Artist, Album, Playlist } from '../apiModels';
import ArtistCard from '../components/ArtistCard';
import AlbumCard from '../components/AlbumCard';
import PlaylistCard from '../components/PlaylistCard';
import StatisticCard from '../components/StatisticCard';
import ErrorState from '../components/ErrorState';
import { useApiEffect } from '../hooks/useApiEffect';
import { readUserSettings } from '../settings';
import { getErrorMessage } from '../utils/errors';
import { melodeeApi } from '../melodee/api';
import { albumFromCatalog, artistFromCatalog, playlistFromCatalog } from '../melodee/catalogView';
import type { WireListeningStats } from '../melodee/wire';

/** Turn the listener's listening totals into the dashboard's stat cards. */
function statisticsFrom(stats: WireListeningStats): Statistic[] {
  const hours = Math.round((stats.totals.playedMillis / 3_600_000) * 10) / 10;
  return [
    { type: StatisticType.COUNT, title: 'plays', data: String(stats.totals.plays) },
    { type: StatisticType.INFORMATION, title: 'hours', data: String(hours) },
    { type: StatisticType.INFORMATION, title: 'artists', data: String(stats.totals.distinctArtists) },
    { type: StatisticType.INFORMATION, title: 'albums', data: String(stats.totals.distinctReleases) },
    { type: StatisticType.INFORMATION, title: 'songs', data: String(stats.totals.distinctTracks) },
  ];
}

function Dashboard({ recentLimit }: { recentLimit?: number }) {
  const { t } = useTranslation();
  const [stats, setStats] = useState<Statistic[] | null>(null);
  const [recentArtists, setRecentArtists] = useState<Artist[]>([]);
  const [recentAlbums, setRecentAlbums] = useState<Album[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refetchToken, setRefetchToken] = useState(0);
  const limit = recentLimit ?? 10;

  useApiEffect(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        // Listening statistics are listener-scoped; the catalog lists are the
        // only "recent" order the native contract currently offers.
        const [statsResult, artistsPage, releasesPage, playlistsPage] = await Promise.all([
          melodeeApi.listeningStats({ limit: 5 }, signal).catch(() => null),
          melodeeApi.artists({ limit }, signal),
          melodeeApi.releases({ limit }, signal),
          melodeeApi.playlists({ limit: 10 }, signal),
        ]);
        if (signal.aborted) return;
        setStats(statsResult ? statisticsFrom(statsResult) : null);
        setRecentArtists(artistsPage.items.map(artistFromCatalog));
        setRecentAlbums(releasesPage.items.map(albumFromCatalog));
        setPlaylists(playlistsPage.items.map(playlistFromCatalog));
      } catch (cause) {
        if (signal.aborted) return;
        setError(getErrorMessage(cause, t('dashboard.loadError', 'Failed to load dashboard data. Please try again.')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [limit, refetchToken, t],
  );

  if (loading) return <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box>;
  if (error) return <ErrorState message={error} onRetry={() => setRefetchToken((token) => token + 1)} fullPage />;

  return (
    <Box sx={{ p: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 3 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap' }}>
          {stats?.map((stat, index) => <StatisticCard key={index} stat={stat} />)}
        </Box>
        <IconButton
          aria-label={t('common.refresh')}
          onClick={() => setRefetchToken((token) => token + 1)}
          sx={{ ml: 2 }}
          disabled={loading}
        >
          <Refresh />
        </IconButton>
      </Box>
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
  const { dashboardRecentLimit } = readUserSettings();
  return <Dashboard recentLimit={dashboardRecentLimit} />;
}
