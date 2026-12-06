/**
 * Track page, read from `GET /tracks/{id}`.
 *
 * Artist and release context comes from the track's credits and memberships.
 * The detail's nested `listenerState` carries the caller's favorite, rating,
 * dislike and pin facts, so no separate listener-state request is needed.
 */

import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Box, Typography, CircularProgress, Card, CardContent, IconButton, Tooltip, Stack } from '@mui/material';
import { PlayArrow, QueueMusic, SkipNext, AlbumOutlined } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';

import MiniArtistCard from '../components/MiniArtistCard';
import ListenerStateControls from '../components/ListenerStateControls';
import { useApiEffect } from '../hooks/useApiEffect';
import { getErrorMessage } from '../utils/errors';
import { useQueueStore } from '../queueStore';
import { toQueueSong } from '../components/toQueueSong';
import { melodeeApi } from '../melodee/api';
import { formatDuration, songFromCatalog } from '../melodee/catalogView';
import type { Artist, Song } from '../apiModels';
import type { WireListenerState } from '../melodee/wire';

export default function SongDetailView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const playNow = useQueueStore((state) => state.playNow);
  const addToQueue = useQueueStore((state) => state.addToQueue);
  const [song, setSong] = useState<Song | null>(null);
  const [artist, setArtist] = useState<Artist | null>(null);
  const [albumId, setAlbumId] = useState<string | null>(null);
  const [albumTitle, setAlbumTitle] = useState('');
  const [albumYear, setAlbumYear] = useState<number | null>(null);
  const [genres, setGenres] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [listenerState, setListenerState] = useState<WireListenerState | undefined>(undefined);
  const [artBroken, setArtBroken] = useState(false);

  useApiEffect(
    async (signal) => {
      if (!id) return;
      setLoading(true);
      setError(null);
      try {
        const detail = await melodeeApi.track(id, signal);
        if (signal.aborted) return;
        const state = detail.listenerState;

        const membership = detail.memberships.find((entry) => !entry.isAddition) ?? detail.memberships[0];
        const credit = [...detail.credits]
          .sort((left, right) => left.position - right.position)
          .find((entry) => entry.role === 'primary_artist' || entry.role === 'primary') ?? detail.credits[0];

        const mapped = songFromCatalog(detail, {
          artist: credit ? { id: credit.artistId, name: credit.artistName } : null,
          release: membership
            ? { id: membership.releaseId, title: membership.releaseTitle }
            : null,
          favorite: state?.favorite ?? detail.favorite,
        });
        mapped.songNumber = membership?.position ?? 0;
        mapped.userStarred = state?.favorite ?? detail.favorite;

        setSong(mapped);
        setArtist(
          credit
            ? {
                id: credit.artistId,
                name: credit.artistName,
                thumbnailUrl: '',
                imageUrl: '',
                userStarred: false,
                userRating: 0,
                albumCount: 0,
                songCount: 0,
                createdAt: '',
                updatedAt: '',
              }
            : null,
        );
        setAlbumId(membership?.releaseId ?? null);
        setAlbumTitle(membership?.releaseTitle ?? '');
        setAlbumYear(null);
        setGenres(detail.genres);
        setListenerState(state);
      } catch (cause) {
        if (signal.aborted) return;
        setError(getErrorMessage(cause, t('songDetail.loadError', 'Failed to load track.')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [id, t],
  );

  if (loading) return <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box>;
  if (error) return <Box sx={{ p: 4, textAlign: 'center', color: 'error.main' }}>{error}</Box>;
  if (!song) return null;

  return (
    <Box sx={{ p: 3 }}>
      <Card sx={{ p: { xs: 2, sm: 3 }, bgcolor: 'background.default', boxShadow: 4 }}>
        <Typography variant="h4" sx={{ fontWeight: 700, textAlign: 'center', mb: 3, wordBreak: 'break-word' }}>
          {song.title}
        </Typography>

        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 4 }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 220, flex: '0 0 220px', gap: 2 }}>
            {song.imageUrl && !artBroken ? (
              <Box
                component="img"
                src={song.imageUrl}
                alt={song.title}
                onError={() => setArtBroken(true)}
                sx={{ width: 200, height: 200, objectFit: 'cover', borderRadius: 3, boxShadow: 2 }}
              />
            ) : (
              <Box
                sx={{
                  width: 200,
                  height: 200,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 3,
                  boxShadow: 2,
                  bgcolor: 'background.paper',
                }}
              >
                <AlbumOutlined sx={{ fontSize: 80, color: 'text.disabled' }} aria-label={song.title} />
              </Box>
            )}
            <Stack direction="row" spacing={1}>
              <Tooltip title={t('songCard.playNow', 'Play Now')}>
                <IconButton aria-label={t('songCard.playNow', 'Play Now')} onClick={() => playNow(toQueueSong(song))} color="success" size="large">
                  <PlayArrow fontSize="large" />
                </IconButton>
              </Tooltip>
              <Tooltip title={t('songCard.playNext', 'Play Next')}>
                <IconButton aria-label={t('songCard.playNext', 'Play Next')} onClick={() => addToQueue(toQueueSong(song))} color="primary" size="large">
                  <SkipNext fontSize="large" />
                </IconButton>
              </Tooltip>
              <Tooltip title={t('songCard.addLast', 'Add to Queue')}>
                <IconButton aria-label={t('songCard.addLast', 'Add to Queue')} onClick={() => addToQueue(toQueueSong(song))} color="primary" size="large">
                  <QueueMusic fontSize="large" />
                </IconButton>
              </Tooltip>
            </Stack>
          </Box>

          <CardContent sx={{ flex: 1, pt: 0 }}>
            <Box sx={{ mb: 3 }}>
              <ListenerStateControls target={{ kind: 'track', id: song.id }} initial={listenerState} size="large" />
            </Box>

            {artist && (
              <Box sx={{ mb: 2 }}>
                <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>{t('songDetail.artist', 'Artist')}</Typography>
                <MiniArtistCard artist={artist} />
              </Box>
            )}

            {albumId && (
              <Box sx={{ mb: 2 }}>
                <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>{t('songDetail.album', 'Release')}</Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, cursor: 'pointer' }} onClick={() => navigate(`/albums/${albumId}`)}>
                  <Box>
                    <Typography variant="body1" sx={{ color: 'primary.main', fontWeight: 600 }}>
                      {albumTitle}
                    </Typography>
                    {albumYear && (
                      <Typography variant="caption" color="text.secondary">
                        {albumYear}
                      </Typography>
                    )}
                  </Box>
                </Box>
              </Box>
            )}

            <Box sx={{ mt: 3 }}>
              <Typography variant="body2" color="text.secondary">
                <strong>{t('songDetail.trackNumber', 'Track')}:</strong> {song.songNumber || '—'}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                <strong>{t('songDetail.duration', 'Duration')}:</strong> {formatDuration(song.durationMs) || '—'}
              </Typography>
              {genres.length > 0 && (
                <Typography variant="body2" color="text.secondary">
                  <strong>{t('songDetail.genre', 'Genre')}:</strong> {genres.join(', ')}
                </Typography>
              )}
            </Box>
          </CardContent>
        </Box>
      </Card>
    </Box>
  );
}
