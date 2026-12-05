/**
 * Artists, read from the CMA catalog.
 *
 * `GET /artists` is cursor-paged and has no sort parameters, so the page shows
 * the server's order and accumulates pages behind "Load more". Sorting the
 * loaded window client-side would be a lie about the whole catalog, so it is
 * deliberately absent.
 */

import React from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';

import ArtistCard from '../components/ArtistCard';
import ErrorState from '../components/ErrorState';
import { useMelodeeCursorList } from '../hooks/useMelodeeCursorList';
import { melodeeApi, type PageParams } from '../melodee/api';
import { artistFromCatalog } from '../melodee/catalogView';
import type { Artist } from '../apiModels';

export default function BrowseArtists() {
  const { t } = useTranslation();

  const load = React.useCallback(async (params: PageParams, signal: AbortSignal) => {
    const page = await melodeeApi.artists(params, signal);
    return { items: page.items.map(artistFromCatalog), nextCursor: page.nextCursor ?? null };
  }, []);

  const { items, loading, loadingMore, error, hasMore, loadMore, reload } = useMelodeeCursorList<Artist>({
    load,
    pageSize: 50,
  });

  return (
    <Box sx={{ p: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
        <Typography variant="h5">{t('nav.artists')}</Typography>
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
            {items.map((artist) => (
              <ArtistCard key={artist.id} artist={artist} compact />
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
