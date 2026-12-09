import React from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useMelodeeCursorList, type CursorListOptions } from '../hooks/useMelodeeCursorList';
import ErrorState from './ErrorState';

interface CursorCardListProps<T extends { id: string }> extends Omit<CursorListOptions<T>, 'pageSize'> {
  emptyMessage: string;
  render: (item: T) => React.ReactNode;
  pageSize?: number;
}

/**
 * The My Library card list: cursor paging, loading/error states and a Load more
 * control, shared by the Albums and Artists tabs. Track lists keep
 * `CursorSongList` because their cards are rows, not grid cards.
 */
export default function CursorCardList<T extends { id: string }>({
  emptyMessage,
  render,
  pageSize = 20,
  ...options
}: CursorCardListProps<T>) {
  const { t } = useTranslation();
  const { items, loading, loadingMore, error, hasMore, loadMore, reload } = useMelodeeCursorList<T>({
    ...options,
    pageSize,
  });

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
        {items.map((item) => (
          <React.Fragment key={item.id}>{render(item)}</React.Fragment>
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
