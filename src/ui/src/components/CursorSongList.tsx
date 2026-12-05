import React from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { Song } from '../apiModels';
import { useMelodeeCursorList, type CursorListOptions } from '../hooks/useMelodeeCursorList';
import SongCard from './SongCard';
import ErrorState from './ErrorState';

export default function CursorSongList({
  emptyMessage,
  ...options
}: CursorListOptions<Song> & { emptyMessage: string }) {
  const { t } = useTranslation();
  const { items, loading, loadingMore, error, hasMore, loadMore, reload } = useMelodeeCursorList(options);
  if (loading) return <CircularProgress sx={{ m: 3 }} />;
  return (
    <>
      {error && <ErrorState message={error} onRetry={reload} fullPage={false} />}
      {!error && items.length === 0 && (
        <Typography sx={{ my: 3 }} color="text.secondary">
          {emptyMessage}
        </Typography>
      )}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
        {items.map((song) => (
          <SongCard key={song.id} song={song} />
        ))}
      </Box>
      {items.length > 0 && (
        <Typography sx={{ mt: 2 }} color="text.secondary">
          {t('catalog.loadedCount', { total: items.length })}
        </Typography>
      )}
      {hasMore && (
        <Button onClick={loadMore} disabled={loadingMore} sx={{ mt: 2 }}>
          {loadingMore ? t('catalog.loadingMore') : t('catalog.loadMore')}
        </Button>
      )}
    </>
  );
}
