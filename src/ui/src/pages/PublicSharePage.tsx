import React, { useState } from 'react';
import { Box, Button, CircularProgress, List, ListItem, ListItemText, Typography } from '@mui/material';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMelodeeCursorList } from '../hooks/useMelodeeCursorList';
import { melodeeApi } from '../melodee/api';
import type { WireShareRecipientItem } from '../melodee/wire';
import { buildPublicShareStreamUrl } from '../utils/streamUrl';
import ErrorState from '../components/ErrorState';

function PublicShare({ token }: { token: string }) {
  const { t } = useTranslation();
  const [title, setTitle] = useState('');
  const [current, setCurrent] = useState<number | null>(null);
  const { items, loading, loadingMore, error, hasMore, loadMore, reload } =
    useMelodeeCursorList<WireShareRecipientItem>({
      load: async (params, signal) => {
        const page = await melodeeApi.publicShare(token, params, signal);
        if (!signal.aborted) setTitle(page.title ?? '');
        return { items: page.items, nextCursor: page.nextCursor ?? null };
      },
    });
  const playable = items.filter((item) => item.playable);
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5">{title || t('nav.shares')}</Typography>
      {error && (
        <ErrorState
          message={error}
          onRetry={() => {
            setCurrent(null);
            reload();
          }}
          fullPage={false}
        />
      )}
      {loading ? (
        <CircularProgress />
      ) : (
        <>
          <Button disabled={playable.length === 0} onClick={() => setCurrent(0)}>
            {t('native.playLoaded')}
          </Button>
          {current !== null && playable[current] && (
            <Box
              component="audio"
              controls
              autoPlay
              src={buildPublicShareStreamUrl(token, playable[current].trackId)}
              onEnded={() => setCurrent(current + 1 < playable.length ? current + 1 : null)}
            />
          )}
          <List>
            {items.map((item, index) => (
              <ListItem key={`${item.trackId}-${index}`}>
                <ListItemText
                  primary={item.title}
                  secondary={!item.playable ? t('native.trackUnavailable') : undefined}
                />
              </ListItem>
            ))}
          </List>
          {hasMore && (
            <Button disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? t('catalog.loadingMore') : t('catalog.loadMore')}
            </Button>
          )}
        </>
      )}
    </Box>
  );
}
export default function PublicSharePage() {
  const { shareUniqueId = '' } = useParams();
  return <PublicShare key={shareUniqueId} token={shareUniqueId} />;
}
