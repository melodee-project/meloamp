import React, { useState } from 'react';
import {
  Box,
  CircularProgress,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import ErrorState from '../components/ErrorState';
import { useApiEffect } from '../hooks/useApiEffect';
import { melodeeApi } from '../melodee/api';
import type { WireListeningStats } from '../melodee/wire';
import { getErrorMessage } from '../utils/errors';

const DAYS = { day: 1, week: 7, month: 30, year: 365 };
export default function AnalyticsPage() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<keyof typeof DAYS>('week');
  const [type, setType] = useState<'songs' | 'albums' | 'artists'>('songs');
  const [stats, setStats] = useState<WireListeningStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useApiEffect(
    async (signal) => {
      setLoading(true);
      setError(null);
      const toMillis = Date.now();
      const range = { toMillis, fromMillis: toMillis - DAYS[period] * 86400000 };
      try {
        const result = await melodeeApi.listeningStats(
          { ...range, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, limit: 10 },
          signal,
        );
        if (!signal.aborted) setStats(result);
      } catch (cause) {
        if (!signal.aborted) setError(getErrorMessage(cause, t('common.error')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [period, attempt, t],
  );
  const rows =
    type === 'songs'
      ? stats?.topTracks.map((item) => ({ ...item, id: item.trackId }))
      : type === 'albums'
        ? stats?.topReleases.map((item) => ({ ...item, id: item.releaseId }))
        : stats?.topArtists.map((item) => ({ id: item.artistId, title: item.name, ...item }));
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5" gutterBottom>
        {t('analytics.title')}
      </Typography>
      <TextField
        select
        label={t('analytics.period')}
        value={period}
        onChange={(event) => setPeriod(event.target.value as keyof typeof DAYS)}
        sx={{ minWidth: 160, my: 2 }}
      >
        {Object.keys(DAYS).map((key) => (
          <MenuItem key={key} value={key}>
            {t(`analytics.${key}`)}
          </MenuItem>
        ))}
      </TextField>
      {loading ? (
        <CircularProgress />
      ) : error ? (
        <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} />
      ) : (
        stats && (
          <>
            <Typography>
              {t('native.listeningTotals', {
                plays: stats.totals.plays,
                tracks: stats.totals.distinctTracks,
                minutes: Math.round(stats.totals.playedMillis / 60000),
              })}
            </Typography>
            <TextField
              select
              label={t('analytics.topContent')}
              value={type}
              onChange={(event) => setType(event.target.value as typeof type)}
              sx={{ minWidth: 160, my: 2 }}
            >
              {['songs', 'albums', 'artists'].map((key) => (
                <MenuItem key={key} value={key}>
                  {t(`favorites.entity.${key}`)}
                </MenuItem>
              ))}
            </TextField>
            <List>
              {rows?.map((row) => (
                <ListItem key={row.id}>
                  <ListItemText primary={row.title} secondary={t('native.playCount', { count: row.plays })} />
                </ListItem>
              ))}
            </List>
            {rows?.length === 0 && <Typography>{t('analytics.noTopContent')}</Typography>}
          </>
        )
      )}
    </Box>
  );
}
