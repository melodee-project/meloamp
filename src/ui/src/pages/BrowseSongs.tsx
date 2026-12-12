/**
 * Tracks, read from `GET /tracks`.
 *
 * Unlike the old store endpoint this catalog query sorts on the server, so the
 * sort control stays — but only for fields the contract actually accepts. A
 * bare track row carries no artist or release name, so the card's links stay
 * empty rather than guessing the wrong release.
 */

import React, { useState } from 'react';
import {
  Box,
  Button,
  CircularProgress,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Typography,
} from '@mui/material';
import { ArrowDownward, ArrowUpward } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';

import SongCard from '../components/SongCard';
import ErrorState from '../components/ErrorState';
import { useMelodeeCursorList } from '../hooks/useMelodeeCursorList';
import { melodeeApi } from '../melodee/api';
import { songFromCatalog } from '../melodee/catalogView';
import type { TrackSortDirection, TrackSortField } from '../melodee/routes';
import type { Song } from '../apiModels';

export default function BrowseSongs() {
  const { t } = useTranslation();
  const [sortBy, setSortBy] = useState<TrackSortField>('title');
  const [sortDirection, setSortDirection] = useState<TrackSortDirection>('asc');

  const load = React.useCallback(
    async (params: { limit: number; cursor?: string }, signal: AbortSignal) => {
      const page = await melodeeApi.tracks(
        { limit: params.limit, cursor: params.cursor, sort: sortBy, direction: sortDirection },
        signal,
      );
      return { items: page.items.map((track) => songFromCatalog(track)), nextCursor: page.nextCursor ?? null };
    },
    [sortBy, sortDirection],
  );

  const { items, loading, loadingMore, error, hasMore, loadMore, reload } = useMelodeeCursorList<Song>({
    load,
    deps: [sortBy, sortDirection],
    pageSize: 50,
  });

  const handleSortChange = (field: TrackSortField) => {
    if (field === sortBy) {
      setSortDirection((previous) => (previous === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDirection('asc');
    }
  };

  return (
    <Box sx={{ p: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
        <Typography variant="h5">{t('nav.songs')}</Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel id="song-sort-label">{t('sort.sortBy')}</InputLabel>
            <Select
              labelId="song-sort-label"
              value={sortBy}
              label={t('sort.sortBy')}
              onChange={(event) => handleSortChange(event.target.value as TrackSortField)}
            >
              <MenuItem value="title">{t('sort.title')}</MenuItem>
              <MenuItem value="artist">{t('sort.artist')}</MenuItem>
              <MenuItem value="release">{t('sort.album')}</MenuItem>
              <MenuItem value="year">{t('sort.year')}</MenuItem>
            </Select>
          </FormControl>
          <IconButton
            onClick={() => setSortDirection((previous) => (previous === 'asc' ? 'desc' : 'asc'))}
            size="small"
            aria-label={t('sort.toggleDirection', 'Toggle sort direction')}
          >
            {sortDirection === 'asc' ? <ArrowUpward /> : <ArrowDownward />}
          </IconButton>
        </Box>
      </Box>

      {error ? (
        <ErrorState message={error} onRetry={reload} fullPage={false} />
      ) : loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 200 }}>
          <CircularProgress />
        </Box>
      ) : (
        <>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'flex-start' }}>
            {items.map((song) => (
              <Box
                key={song.id}
                sx={{ flex: '1 1 250px', maxWidth: 350, minWidth: 220, display: 'flex', justifyContent: 'center' }}
              >
                <SongCard song={song} />
              </Box>
            ))}
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 2 }}>
            <Typography variant="body2" color="text.secondary">
              {t('catalog.loadedCount', { total: items.length })}
            </Typography>
            {hasMore && (
              <Button variant="outlined" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? t('catalog.loadingMore') : t('catalog.loadMore')}
              </Button>
            )}
          </Box>
        </>
      )}
    </Box>
  );
}
