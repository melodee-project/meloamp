/**
 * Releases, shown as the album cards the rest of the app uses.
 *
 * `GET /releases` is cursor-paged without sort or filter parameters, so pages
 * accumulate behind "Load more" in the server's order.
 */

import React from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';

import AlbumCard from '../components/AlbumCard';
import ErrorState from '../components/ErrorState';
import { useMelodeeCursorList } from '../hooks/useMelodeeCursorList';
import { melodeeApi, type PageParams } from '../melodee/api';
import { albumFromCatalog } from '../melodee/catalogView';
import type { Album } from '../apiModels';

export default function BrowseAlbums() {
  const { t } = useTranslation();

  const load = React.useCallback(async (params: PageParams, signal: AbortSignal) => {
    const page = await melodeeApi.releases(params, signal);
    return { items: page.items.map((release) => albumFromCatalog(release)), nextCursor: page.nextCursor ?? null };
  }, []);

  const { items, loading, loadingMore, error, hasMore, loadMore, reload } = useMelodeeCursorList<Album>({
    load,
    pageSize: 50,
  });

  return (
    <Box sx={{ p: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
        <Typography variant="h5">{t('nav.albums')}</Typography>
        <Typography variant="body2" color="text.secondary">
          {t('catalog.loadedCount', { total: items.length })}
        </Typography>
      </Box>

      {error ? (
        <ErrorState message={error} onRetry={reload} fullPage={false} />
      ) : loading ? (
        <CircularProgress />
      ) : (
        <>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'flex-start' }}>
            {items.map((album) => (
              <AlbumCard key={album.id} album={album} compact />
            ))}
          </Box>
          {hasMore && (
            <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
              <Button variant="outlined" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? t('catalog.loadingMore') : t('catalog.loadMore')}
              </Button>
            </Box>
          )}
        </>
      )}
    </Box>
  );
}
