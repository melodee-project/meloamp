/**
 * Recommendations from the server's autoplay policy.
 *
 * `GET /api/v1/playback/autoplay` is seeded by the caller's listening history
 * when no track seed is supplied — which is exactly a "based on what you played"
 * recommendation. The legacy `/recommendations` path answers 403 against the
 * CMA server.
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Box, Button, CircularProgress, Typography } from '@mui/material';

import SongCard from '../components/SongCard';
import ErrorState from '../components/ErrorState';
import { useApiEffect } from '../hooks/useApiEffect';
import { getErrorMessage } from '../utils/errors';
import { melodeeApi } from '../melodee/api';
import { songFromCatalog } from '../melodee/catalogView';
import { toQueueSong } from '../components/toQueueSong';
import { useQueueStore } from '../queueStore';
import type { Song } from '../apiModels';

export default function RecommendationsPage() {
  const { t } = useTranslation();
  const playNow = useQueueStore((state) => state.playNow);
  const [songs, setSongs] = useState<Song[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refetchToken, setRefetchToken] = useState(0);

  useApiEffect(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const page = await melodeeApi.autoplay(undefined, 50, signal);
        if (signal.aborted) return;
        setSongs(page.items.map((track) => songFromCatalog(track)));
      } catch (cause) {
        if (signal.aborted) return;
        setError(getErrorMessage(cause, t('recommendations.loadError', 'Failed to load recommendations.')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [refetchToken, t],
  );

  const header = (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 3, gap: 2, flexWrap: 'wrap' }}>
      <Box>
        <Typography variant="h4">{t('nav.recommendations')}</Typography>
        <Typography variant="body2" color="text.secondary">
          {t('recommendations.hint', 'Based on the tracks you have played.')}
        </Typography>
      </Box>
      {songs.length > 0 && (
        <Button variant="contained" onClick={() => playNow(songs.map(toQueueSong))}>
          {t('recommendations.playAll', 'Play all')}
        </Button>
      )}
    </Box>
  );

  if (loading) {
    return (
      <Box>
        {header}
        <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
          <CircularProgress />
        </Box>
      </Box>
    );
  }

  if (error) {
    return (
      <Box>
        {header}
        <ErrorState message={error} onRetry={() => setRefetchToken((token) => token + 1)} fullPage={false} />
      </Box>
    );
  }

  return (
    <Box>
      {header}
      {songs.length === 0 ? (
        <Typography color="text.secondary">{t('recommendations.empty')}</Typography>
      ) : (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'flex-start' }}>
          {songs.map((song) => (
            <Box
              key={song.id}
              sx={{ flex: '1 1 250px', maxWidth: 350, minWidth: 220, display: 'flex', justifyContent: 'center' }}
            >
              <SongCard song={song} />
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
