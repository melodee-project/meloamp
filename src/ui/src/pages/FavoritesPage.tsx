/** Track favorites and ratings use the native track endpoints. */
import React from 'react';
import { Alert, Box, Tabs, Tab, ToggleButtonGroup, ToggleButton, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import CursorSongList from '../components/CursorSongList';
import { melodeeApi } from '../melodee/api';
import { songFromCatalog } from '../melodee/catalogView';

const FILTERS = ['liked', 'disliked', 'topRated', 'rated'] as const;
type Filter = (typeof FILTERS)[number];
const QUERIES: Record<Exclude<Filter, 'liked'>, string> = {
  disliked: 'preference.disliked',
  topRated: 'preference.rating >= 4',
  rated: 'preference.rating is not null',
};

export default function FavoritesPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.includes(params.get('filter') as Filter)
    ? (params.get('filter') as Filter)
    : 'liked';
  const entity = ['songs', 'albums', 'artists'].includes(params.get('type') ?? '')
    ? params.get('type')!
    : 'songs';
  const emptyKey = {
    liked: 'favorites.noLiked',
    disliked: 'favorites.noDisliked',
    topRated: 'favorites.noTopRated',
    rated: 'favorites.noRated',
  }[filter];
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5" gutterBottom>
        {t('favorites.title')}
      </Typography>
      <ToggleButtonGroup
        exclusive
        value={entity}
        aria-label={t('favorites.entityType')}
        onChange={(_, value) => value && setParams({ type: value, filter })}
      >
        {['songs', 'albums', 'artists'].map((type) => (
          <ToggleButton key={type} value={type} aria-label={t(`favorites.entity.${type}`)}>
            {t(`favorites.entity.${type}`)}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Tabs value={filter} onChange={(_, value) => setParams({ type: entity, filter: value })} sx={{ my: 2 }}>
        {FILTERS.map((value) => (
          <Tab key={value} value={value} label={t(`favorites.${value}`)} />
        ))}
      </Tabs>
      {entity !== 'songs' ? (
        <Alert severity="info">{t('native.albumArtistFiltersUnavailable')}</Alert>
      ) : (
        <CursorSongList
          key={filter}
          pageSize={20}
          emptyMessage={t(emptyKey, { entity: t('favorites.entity.songs') })}
          load={async (paging, signal) => {
            const page =
              filter === 'liked'
                ? await melodeeApi.favorites(paging, signal)
                : await melodeeApi.mqlExecute(QUERIES[filter], paging, signal);
            return {
              items: page.items.map((track) => ({
                ...songFromCatalog(track),
                ...(filter === 'disliked' ? { userRating: -1 } : {}),
              })),
              nextCursor: page.nextCursor ?? null,
            };
          }}
        />
      )}
    </Box>
  );
}
