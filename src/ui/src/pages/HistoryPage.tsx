/**
 * Listening history from `GET /api/v1/history`.
 *
 * Each event carries the track title and when it was played; the native event
 * has no artist or release context, so the row links to the track page for that.
 * The list is cursor-paged, so pages accumulate behind Load more.
 */

import React, { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  List,
  ListItem,
  ListItemAvatar,
  ListItemText,
  Tooltip,
  Typography,
} from '@mui/material';
import { AccessTime, PlayArrow } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';

import CoverArt from '../components/CoverArt';
import ErrorState from '../components/ErrorState';
import { toQueueSong } from '../components/toQueueSong';
import { useMelodeeCursorList } from '../hooks/useMelodeeCursorList';
import { melodeeApi } from '../melodee/api';
import { catalogArtworkUrl } from '../melodee/http';
import { songFromCatalog, formatDuration } from '../melodee/catalogView';
import type { WireHistoryEvent } from '../melodee/wire';
import { useQueueStore } from '../queueStore';
import { PLAY_REPORTED_EVENT, whenPlayReportsSettled } from '../hooks/usePlayReporting';

export default function HistoryPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const addToQueue = useQueueStore((state) => state.addToQueue);

  const load = useCallback(
    async (params: { limit: number; cursor?: string }, signal: AbortSignal) => {
      // A just-finished listen is POSTed asynchronously. Read history only after
      // that write has settled so the new row is not missed by a race.
      await whenPlayReportsSettled();
      const page = await melodeeApi.history({ limit: params.limit, cursor: params.cursor }, signal);
      return { items: page.items, nextCursor: page.nextCursor ?? null };
    },
    [],
  );

  const { items, loading, loadingMore, error, hasMore, loadMore, reload } = useMelodeeCursorList<WireHistoryEvent>({
    load,
    pageSize: 50,
  });

  // A listen can complete while this page is open; refresh in place.
  useEffect(() => {
    const onReported = () => reload();
    window.addEventListener(PLAY_REPORTED_EVENT, onReported);
    return () => window.removeEventListener(PLAY_REPORTED_EVENT, onReported);
  }, [reload]);

  const handlePlayAgain = (event: WireHistoryEvent) => {
    addToQueue(toQueueSong(songFromCatalog({ id: event.trackId, title: event.title, favorite: false })));
  };

  const relativeTime = (millis: number): string => {
    const seconds = Math.round((millis - Date.now()) / 1000);
    const formatter = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' });
    if (Math.abs(seconds) < 60) return formatter.format(seconds, 'second');
    const minutes = Math.round(seconds / 60);
    if (Math.abs(minutes) < 60) return formatter.format(minutes, 'minute');
    const hours = Math.round(minutes / 60);
    if (Math.abs(hours) < 24) return formatter.format(hours, 'hour');
    const days = Math.round(hours / 24);
    if (Math.abs(days) < 30) return formatter.format(days, 'day');
    return new Date(millis).toLocaleDateString();
  };

  const header = (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 3 }}>
      <AccessTime color="primary" />
      <Typography variant="h4">{t('nav.history')}</Typography>
    </Box>
  );

  if (error) {
    return (
      <Box>
        {header}
        <ErrorState message={error} onRetry={reload} fullPage={false} />
      </Box>
    );
  }

  return (
    <Box>
      {header}

      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
          <CircularProgress />
        </Box>
      ) : items.length === 0 ? (
        <Typography color="text.secondary">{t('history.empty')}</Typography>
      ) : (
        <>
          <List>
            {items.map((event) => (
              <React.Fragment key={event.id}>
                <ListItem
                  alignItems="flex-start"
                  secondaryAction={
                    <Tooltip title={t('history.playAgain')}>
                      <IconButton aria-label={t('history.playAgain')} edge="end" onClick={() => handlePlayAgain(event)}>
                        <PlayArrow />
                      </IconButton>
                    </Tooltip>
                  }
                >
                  <ListItemAvatar onClick={() => navigate(`/songs/${event.trackId}`)} sx={{ cursor: 'pointer' }}>
                    <CoverArt
                      src={catalogArtworkUrl('track', event.trackId)}
                      alt={event.title}
                      size={56}
                      kind="track"
                    />
                  </ListItemAvatar>
                  <ListItemText
                    onClick={() => navigate(`/songs/${event.trackId}`)}
                    sx={{ cursor: 'pointer' }}
                    slotProps={{ primary: { component: 'div' }, secondary: { component: 'div' } }}
                    primary={
                      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                        {event.title}
                      </Typography>
                    }
                    secondary={
                      <Box sx={{ display: 'flex', gap: 1, mt: 0.5, flexWrap: 'wrap' }}>
                        <Chip size="small" label={relativeTime(event.occurredAtMillis)} icon={<AccessTime />} />
                        <Chip size="small" label={formatDuration(event.playedMillis)} variant="outlined" />
                        {event.source && <Chip size="small" label={event.source} variant="outlined" />}
                      </Box>
                    }
                  />
                </ListItem>
                <Divider variant="inset" component="li" />
              </React.Fragment>
            ))}
          </List>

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
