/** Track favorites and ratings use the native track endpoints. */
import React, { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Tab, Tabs, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import CursorSongList from '../components/CursorSongList';
import StatisticCard from '../components/StatisticCard';
import { Statistic, StatisticType } from '../apiModels';
import { useApiEffect } from '../hooks/useApiEffect';
import { melodeeApi } from '../melodee/api';
import { songFromCatalog } from '../melodee/catalogView';
import { getErrorMessage } from '../utils/errors';
import type { WireListeningStats, WireUserStateDocument } from '../melodee/wire';

const FILTERS = ['liked', 'disliked', 'topRated', 'rated'] as const;
type Filter = (typeof FILTERS)[number];
const QUERIES: Record<Exclude<Filter, 'liked'>, string> = {
  disliked: 'preference.disliked',
  topRated: 'preference.rating >= 4',
  rated: 'preference.rating is not null',
};

/** A dashboard-style statistic card that may navigate to a detail view. */
type StatCard = Statistic & { onClick?: () => void };

function formatHours(playedMillis: number): string {
  if (!Number.isFinite(playedMillis) || playedMillis <= 0) return '0';
  return String(Math.round((playedMillis / 3_600_000) * 10) / 10);
}

function StatsGrid({ stats }: { stats: StatCard[] }) {
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-start' }}>
      {stats.map((stat, index) => (
        <StatisticCard key={`${stat.title}-${index}`} stat={stat} onClick={stat.onClick} />
      ))}
    </Box>
  );
}

function playStatistics(stats: WireListeningStats): StatCard[] {
  return [
    { type: StatisticType.COUNT, title: 'plays', data: String(stats.totals.plays) },
    { type: StatisticType.INFORMATION, title: 'hours', data: formatHours(stats.totals.playedMillis) },
    { type: StatisticType.INFORMATION, title: 'artists', data: String(stats.totals.distinctArtists) },
    { type: StatisticType.INFORMATION, title: 'releases', data: String(stats.totals.distinctReleases) },
  ];
}

function myStatistics(
  document: WireUserStateDocument,
  topArtist: WireListeningStats['topArtists'][number] | undefined,
  topRelease: WireListeningStats['topReleases'][number] | undefined,
  navigate: (path: string) => void,
): StatCard[] {
  const count = (value: unknown[] | undefined) => String(value?.length ?? 0);
  return [
    { type: StatisticType.INFORMATION, title: 'likedArtists', data: count(document.artistFavorites) },
    { type: StatisticType.INFORMATION, title: 'likedReleases', data: count(document.releaseFavorites) },
    { type: StatisticType.INFORMATION, title: 'likedTracks', data: count(document.favorites) },
    { type: StatisticType.INFORMATION, title: 'dislikedArtists', data: count(document.artistDislikes) },
    { type: StatisticType.INFORMATION, title: 'dislikedReleases', data: count(document.releaseDislikes) },
    { type: StatisticType.INFORMATION, title: 'dislikedTracks', data: count(document.dislikes) },
    { type: StatisticType.INFORMATION, title: 'pinnedArtists', data: count(document.artistPins) },
    { type: StatisticType.INFORMATION, title: 'pinnedReleases', data: count(document.releasePins) },
    { type: StatisticType.INFORMATION, title: 'ratedArtists', data: count(document.artistRatings) },
    { type: StatisticType.INFORMATION, title: 'ratedReleases', data: count(document.releaseRatings) },
    { type: StatisticType.INFORMATION, title: 'ratedTracks', data: count(document.ratings) },
    { type: StatisticType.INFORMATION, title: 'totalPlaylists', data: count(document.playlists) },
    {
      type: StatisticType.INFORMATION,
      title: 'mostPlayedArtist',
      data: topArtist?.name ?? '—',
      onClick: topArtist ? () => navigate(`/artists/${topArtist.artistId}`) : undefined,
    },
    {
      type: StatisticType.INFORMATION,
      title: 'mostPlayedRelease',
      data: topRelease?.title ?? '—',
      onClick: topRelease ? () => navigate(`/albums/${topRelease.releaseId}`) : undefined,
    },
  ];
}

export default function FavoritesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [listening, setListening] = useState<WireListeningStats | null>(null);
  const [userState, setUserState] = useState<WireUserStateDocument | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsToken, setStatsToken] = useState(0);

  const filter = FILTERS.includes(params.get('filter') as Filter)
    ? (params.get('filter') as Filter)
    : 'liked';
  const entity = ['songs', 'albums', 'artists'].includes(params.get('type') ?? '')
    ? params.get('type')!
    : 'songs';
  const emptyKey = {
    liked: 'favorites.noLiked',
    disliked: 'favorites.noDisliked',
    topRated: 'favorites.noTopRated',
    rated: 'favorites.noRated',
  }[filter];

  useApiEffect(
    async (signal) => {
      setStatsLoading(true);
      setStatsError(null);
      try {
        const [listeningStats, state] = await Promise.all([
          melodeeApi.listeningStats({}, signal),
          melodeeApi.userStateExport(signal),
        ]);
        if (signal.aborted) return;
        setListening(listeningStats);
        setUserState(state.document);
      } catch (cause) {
        if (signal.aborted) return;
        setStatsError(getErrorMessage(cause, t('favorites.statsError', 'Failed to load your statistics.')));
      } finally {
        if (!signal.aborted) setStatsLoading(false);
      }
    },
    [statsToken, t],
  );

  const statsHeader = (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <Typography variant="h5">{t('favorites.playStatistics', 'Play Statistics')}</Typography>
        <Box sx={{ flex: 1 }} />
        {statsError && (
          <Button size="small" onClick={() => setStatsToken((token) => token + 1)}>
            {t('common.retry', 'Retry')}
          </Button>
        )}
      </Box>
      {statsError ? (
        <Alert severity="error" sx={{ mb: 2 }}>{statsError}</Alert>
      ) : statsLoading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
          <CircularProgress size={28} aria-label={t('favorites.loadingStats', 'Loading statistics')} />
        </Box>
      ) : (
        listening && <StatsGrid stats={playStatistics(listening)} />
      )}
    </>
  );

  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5" gutterBottom>
        {t('favorites.title')}
      </Typography>

      {statsHeader}

      {!statsLoading && !statsError && userState && (
        <>
          <Typography variant="h5" sx={{ mt: 2, mb: 1 }}>
            {t('favorites.myStatistics', 'My Statistics')}
          </Typography>
          <StatsGrid
            stats={myStatistics(userState, listening?.topArtists[0], listening?.topReleases[0], navigate)}
          />
        </>
      )}

      <ToggleButtonGroup
        exclusive
        value={entity}
        aria-label={t('favorites.entityType')}
        onChange={(_, value) => value && setParams({ type: value, filter })}
        sx={{ mt: 3 }}
      >
        {['songs', 'albums', 'artists'].map((type) => (
          <ToggleButton key={type} value={type} aria-label={t(`favorites.entity.${type}`)}>
            {t(`favorites.entity.${type}`)}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Tabs value={filter} onChange={(_, value) => setParams({ type: entity, filter: value })} sx={{ my: 2 }}>
        {FILTERS.map((value) => (
          <Tab key={value} value={value} label={t(`favorites.${value}`)} />
        ))}
      </Tabs>
      {entity !== 'songs' ? (
        <Alert severity="info">{t('native.albumArtistFiltersUnavailable')}</Alert>
      ) : (
        <CursorSongList
          key={filter}
          pageSize={20}
          emptyMessage={t(emptyKey, { entity: t('favorites.entity.songs') })}
          load={async (paging, signal) => {
            const page =
              filter === 'liked'
                ? await melodeeApi.favorites(paging, signal)
                : await melodeeApi.mqlExecute(QUERIES[filter], paging, signal);
            return {
              items: page.items.map((track) => ({
                ...songFromCatalog(track),
                ...(filter === 'disliked' ? { userRating: -1 } : {}),
              })),
              nextCursor: page.nextCursor ?? null,
            };
          }}
        />
      )}
    </Box>
  );
}
