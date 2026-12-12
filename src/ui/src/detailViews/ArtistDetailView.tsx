/**
 * Artist page, read from `GET /artists/{id}`.
 *
 * The native detail carries the artist's releases and the caller's nested
 * `listenerState` in the same response, so the page needs one request and no
 * separate listener-state read.
 */

import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Box,
  Card,
  CardContent,
  CardMedia,
  Chip,
  CircularProgress,
  FormControl,
  IconButton,
  InputLabel,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  MenuItem,
  Select,
  Typography,
} from '@mui/material';
import { ArrowDownward, ArrowUpward } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';

import AlbumCard from '../components/AlbumCard';
import ListenerStateControls from '../components/ListenerStateControls';
import { useApiEffect } from '../hooks/useApiEffect';
import { getErrorMessage } from '../utils/errors';
import { melodeeApi } from '../melodee/api';
import { albumFromCatalog, artistFromCatalog } from '../melodee/catalogView';
import type { Album, Artist } from '../apiModels';
import type { WireArtistRelationship, WireListenerState } from '../melodee/wire';

type AlbumSortField = 'title' | 'year';

/** `1989–1997`, `2001–present`, or a single known year. */
function relationshipYears(
  relationship: WireArtistRelationship,
  present: string,
): string {
  const { startYear, endYear, ended } = relationship;
  if (startYear == null && endYear == null) return '';
  if (startYear == null) return String(endYear);
  if (endYear != null) return `${startYear}–${endYear}`;
  return ended ? `${startYear}–` : `${startYear}–${present}`;
}

export default function ArtistDetailView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [artist, setArtist] = useState<Artist | null>(null);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [relationships, setRelationships] = useState<WireArtistRelationship[]>([]);
  const [listenerState, setListenerState] = useState<WireListenerState | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<AlbumSortField>('year');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  useApiEffect(
    async (signal) => {
      if (!id) return;
      setLoading(true);
      setError(null);
      setRelationships([]);
      // A relationship read is additive: older servers predate the route, and
      // an empty or failed list must never blank the Artist page.
      const relationshipsRequest = melodeeApi
        .artistRelationships(id, signal)
        .catch(() => null);
      try {
        const detail = await melodeeApi.artist(id, { limit: 100 }, signal);
        if (signal.aborted) return;
        setArtist(artistFromCatalog(detail));
        setAlbums(detail.releases.items.map((release) => albumFromCatalog(release)));
        setListenerState(detail.listenerState);
        const related = await relationshipsRequest;
        if (signal.aborted) return;
        setRelationships(related?.items ?? []);
      } catch (cause) {
        if (signal.aborted) return;
        setError(getErrorMessage(cause, t('artistDetail.loadError', 'Failed to load artist.')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [id, t],
  );

  const sortedAlbums = useMemo(() => {
    const direction = sortDirection === 'asc' ? 1 : -1;
    return [...albums].sort((left, right) => {
      const comparison =
        sortBy === 'year' ? left.releaseYear - right.releaseYear : left.name.localeCompare(right.name);
      return comparison * direction;
    });
  }, [albums, sortBy, sortDirection]);

  const handleSortChange = (field: AlbumSortField) => {
    if (field === sortBy) {
      setSortDirection((previous) => (previous === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDirection(field === 'year' ? 'desc' : 'asc');
    }
  };

  if (loading) return <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box>;
  if (error) return <Box sx={{ p: 4, textAlign: 'center', color: 'error.main' }}>{error}</Box>;
  if (!artist) return null;

  return (
    <Box sx={{ p: 3 }}>
      <Card sx={{ p: 2, mb: 3 }}>
        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: 'center', gap: 3 }}>
          <CardMedia
            component="img"
            sx={{ width: 210, height: 210, objectFit: 'cover', borderRadius: 2, mb: { xs: 2, sm: 0 } }}
            image={artist.imageUrl || artist.thumbnailUrl}
            alt={artist.name}
          />
          <CardContent sx={{ flex: 1 }}>
            <Typography variant="h4" gutterBottom>
              {artist.name}
            </Typography>
            <Typography variant="subtitle1">
              {t('artistDetail.albums')}: {artist.albumCount}
            </Typography>
            <Typography variant="subtitle1">
              {t('artistDetail.songs')}: {artist.songCount}
            </Typography>
            <Box sx={{ mt: 2 }}>
              <ListenerStateControls target={{ kind: 'artist', id: artist.id }} initial={listenerState} />
            </Box>
          </CardContent>
        </Box>
      </Card>

      {relationships.length > 0 && (
        <Card sx={{ p: 2, mb: 3 }}>
          <Typography variant="h5" gutterBottom>
            {t('artistDetail.relatedArtists', 'Related Artists')}
          </Typography>
          <List dense disablePadding>
            {relationships.map((relationship) => {
              const label = relationship.label
                || t(
                  `artistDetail.relationshipTypes.${relationship.relationshipType}`,
                  relationship.relationshipType,
                );
              const years = relationshipYears(relationship, t('artistDetail.present', 'present'));
              const secondary = [label, years, relationship.notes].filter(Boolean).join(' · ');
              const content = (
                <>
                  <ListItemText
                    primary={relationship.relatedArtistName}
                    secondary={secondary || undefined}
                  />
                  {relationship.relatedArtistRetired && (
                    <Chip
                      size="small"
                      label={t('artistDetail.retired', 'Retired')}
                      sx={{ ml: 1 }}
                    />
                  )}
                </>
              );
              return relationship.relatedArtistRetired ? (
                <ListItem key={relationship.id} disablePadding>
                  {content}
                </ListItem>
              ) : (
                <ListItemButton
                  key={relationship.id}
                  onClick={() => navigate(`/artists/${relationship.relatedArtistId}`)}
                >
                  {content}
                </ListItemButton>
              );
            })}
          </List>
        </Card>
      )}

      <Box sx={{ mt: 4 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
          <Typography variant="h5">{t('artistDetail.albums')}</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <FormControl size="small" sx={{ minWidth: 160 }}>
              <InputLabel id="album-sort-label">{t('sort.sortBy')}</InputLabel>
              <Select
                labelId="album-sort-label"
                value={sortBy}
                label={t('sort.sortBy')}
                onChange={(event) => handleSortChange(event.target.value as AlbumSortField)}
              >
                <MenuItem value="title">{t('sort.name')}</MenuItem>
                <MenuItem value="year">{t('sort.year')}</MenuItem>
              </Select>
            </FormControl>
            <IconButton
              aria-label={t('sort.toggleDirection', 'Toggle sort direction')}
              onClick={() => setSortDirection((previous) => (previous === 'asc' ? 'desc' : 'asc'))}
              size="small"
            >
              {sortDirection === 'asc' ? <ArrowUpward /> : <ArrowDownward />}
            </IconButton>
          </Box>
        </Box>
        {sortedAlbums.length === 0 ? (
          <Typography variant="body2" color="text.secondary">{t('artistDetail.noAlbums')}</Typography>
        ) : (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
            {sortedAlbums.map((album) => <AlbumCard key={album.id} album={album} />)}
          </Box>
        )}
      </Box>
    </Box>
  );
}
