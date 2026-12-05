import React, { useState } from 'react';
import { Box, Button, Card, CardActionArea, CardContent, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import CursorSongList from '../components/CursorSongList';
import ErrorState from '../components/ErrorState';
import { useApiEffect } from '../hooks/useApiEffect';
import { melodeeApi } from '../melodee/api';
import { songFromCatalog } from '../melodee/catalogView';
import type { WireGenre } from '../melodee/wire';
import { getErrorMessage } from '../utils/errors';

export default function GenresPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { genreId } = useParams();
  const [genres, setGenres] = useState<WireGenre[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useApiEffect(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const result = await melodeeApi.genres(signal);
        if (!signal.aborted) setGenres(result.items);
      } catch (cause) {
        if (!signal.aborted) setError(getErrorMessage(cause, t('common.error')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [attempt, t],
  );
  const genre = genres.find((entry) => entry.id === genreId);
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5" gutterBottom>
        {genre?.name ?? t('genres.title')}
      </Typography>
      {loading ? (
        <CircularProgress />
      ) : error ? (
        <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} />
      ) : genreId ? (
        <>
          <Button onClick={() => navigate('/genres')}>{t('genres.backToGenres')}</Button>
          {genre ? (
            <CursorSongList
              key={genre.id}
              emptyMessage={t('native.noMatches')}
              load={async (params, signal) => {
                const page = await melodeeApi.tracks({ ...params, genre: genre.name }, signal);
                return {
                  items: page.items.map((track) => songFromCatalog(track)),
                  nextCursor: page.nextCursor ?? null,
                };
              }}
            />
          ) : (
            <Typography>{t('error.notFound')}</Typography>
          )}
        </>
      ) : (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
          {genres.map((entry) => (
            <Card key={entry.id}>
              <CardActionArea onClick={() => navigate(`/genres/${encodeURIComponent(entry.id)}`)}>
                <CardContent>{entry.name}</CardContent>
              </CardActionArea>
            </Card>
          ))}
        </Box>
      )}
    </Box>
  );
}
