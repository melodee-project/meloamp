/**
 * Track page, read from `GET /tracks/{id}` plus the listener state document.
 *
 * Artist and release context comes from the track's credits and memberships;
 * favorite, rating and dislike are independent facts on the Track, so they are
 * loaded and mutated through the listener-state endpoints.
 */

import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Box, Typography, CircularProgress, Card, CardContent, IconButton, Tooltip, Rating, Stack } from '@mui/material';
import { Favorite, FavoriteBorder, ThumbDown, ThumbDownOffAlt, PlayArrow, QueueMusic, SkipNext, AlbumOutlined } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';

import MiniArtistCard from '../components/MiniArtistCard';
import { useApiEffect } from '../hooks/useApiEffect';
import { getErrorMessage } from '../utils/errors';
import { useQueueStore } from '../queueStore';
import { toQueueSong } from '../components/toQueueSong';
import { melodeeApi } from '../melodee/api';
import { formatDuration, songFromCatalog } from '../melodee/catalogView';
import type { Artist, Song } from '../apiModels';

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
  const [favorite, setFavorite] = useState(false);
  const [disliked, setDisliked] = useState(false);
  const [rating, setRating] = useState(0);
  const [busy, setBusy] = useState(false);
  const [artBroken, setArtBroken] = useState(false);

  useApiEffect(
    async (signal) => {
      if (!id) return;
      setLoading(true);
      setError(null);
      try {
        const [detail, state] = await Promise.all([
          melodeeApi.track(id, signal),
          melodeeApi.listenerState(id, signal).catch(() => null),
        ]);
        if (signal.aborted) return;

        const membership = detail.memberships.find((entry) => !entry.isAddition) ?? detail.memberships[0];
        const credit = [...detail.credits]
          .sort((left, right) => left.position - right.position)
          .find((entry) => entry.role === 'primary_artist' || entry.role === 'primary') ?? detail.credits[0];

        const mapped = songFromCatalog(detail, {
          artist: credit ? { id: credit.artistId, name: credit.artistName } : null,
          release: membership
            ? { id: membership.releaseId, title: membership.releaseTitle }
            : null,
          favorite: detail.favorite,
        });
        mapped.songNumber = membership?.position ?? 0;
        mapped.userStarred = detail.favorite;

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
        setFavorite(detail.favorite);
        setDisliked(state?.disliked ?? false);
        setRating(state?.rating ?? 0);
      } catch (cause) {
        if (signal.aborted) return;
        setError(getErrorMessage(cause, t('songDetail.loadError', 'Failed to load song.')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [id, t],
  );

  const handleFavorite = async () => {
    if (!song) return;
    setBusy(true);
    try {
      const next = !favorite;
      if (next) await melodeeApi.addFavorite(song.id);
      else await melodeeApi.removeFavorite(song.id);
      setFavorite(next);
      if (next) {
        setDisliked(false);
        setRating(0);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDislike = async () => {
    if (!song) return;
    setBusy(true);
    try {
      const next = !disliked;
      if (next) await melodeeApi.setDislike(song.id);
      else await melodeeApi.clearDislike(song.id);
      setDisliked(next);
      if (next) {
        setFavorite(false);
        setRating(0);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRating = async (_event: React.SyntheticEvent, value: number | null) => {
    if (!song) return;
    const next = value ?? 0;
    setBusy(true);
    try {
      if (next > 0) await melodeeApi.setRating(song.id, next);
      else await melodeeApi.clearRating(song.id);
      setRating(next);
      if (next > 0) setDisliked(false);
    } finally {
      setBusy(false);
    }
  };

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
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3, flexWrap: 'wrap' }}>
              <Tooltip title={favorite ? t('songCard.unfavorite') : t('songCard.favorite')}>
                <span>
                  <IconButton aria-label={favorite ? t('songCard.unfavorite') : t('songCard.favorite')} color={favorite ? 'primary' : 'default'} onClick={handleFavorite} disabled={busy} size="large">
                    {favorite ? <Favorite /> : <FavoriteBorder />}
                  </IconButton>
                </span>
              </Tooltip>
              <Rating value={rating} onChange={handleRating} size="large" />
              <Tooltip title={disliked ? t('songCard.unhate') : t('songCard.hate')}>
                <span>
                  <IconButton aria-label={disliked ? t('songCard.unhate') : t('songCard.hate')} color={disliked ? 'error' : 'default'} onClick={handleDislike} disabled={busy} size="large">
                    {disliked ? <ThumbDown /> : <ThumbDownOffAlt />}
                  </IconButton>
                </span>
              </Tooltip>
            </Box>

            {artist && (
              <Box sx={{ mb: 2 }}>
                <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>{t('songDetail.artist', 'Artist')}</Typography>
                <MiniArtistCard artist={artist} />
              </Box>
            )}

            {albumId && (
              <Box sx={{ mb: 2 }}>
                <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>{t('songDetail.album', 'Album')}</Typography>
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
