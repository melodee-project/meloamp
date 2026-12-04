import { debugLog, debugError } from '../debug';
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Box, Typography, CircularProgress, Card, CardContent, CardMedia, IconButton, Tooltip, List, ListItem, Rating, FormControl, InputLabel, Select, MenuItem } from '@mui/material';
import { Favorite, FavoriteBorder, ThumbDown, ThumbDownOffAlt, PlayArrow, ArrowUpward, ArrowDownward } from '@mui/icons-material';
import api, { apiRequest, unwrapApiPage, unwrapApiResponse } from '../api';
import { Album, Song } from '../apiModels';
import { useApiEffect } from '../hooks/useApiEffect';
import { getErrorMessage } from '../utils/errors';
import { useTranslation } from 'react-i18next';
import MiniArtistCard from '../components/MiniArtistCard';
import { useQueueStore } from '../queueStore';
import { buildStreamUrl } from '../utils/streamUrl';
import MiniSongCard from '../components/MiniSongCard';

type SongSortField = 'Title' | 'SongNumber' | 'AlbumId' | 'PlayedCount' | 'Duration' | 'LastPlayedAt' | 'CalculatedRating';

export default function AlbumDetailView() {
  const { id } = useParams<{ id: string }>();
  const [album, setAlbum] = useState<Album | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [favLoading, setFavLoading] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [disliked, setDisliked] = useState(false);
  const [rating, setRating] = useState<number>(0);
  const [ratingLoading, setRatingLoading] = useState(false);
  const [songs, setSongs] = useState<Song[]>([]);
  const [songsLoading, setSongsLoading] = useState(true);
  const [songSort, setSongSort] = useState<SongSortField>('SongNumber');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const { t } = useTranslation();
  const setQueue = useQueueStore((state) => state.setQueue);
  const setCurrent = useQueueStore((state) => state.setCurrent);

  useApiEffect(async (signal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiRequest<Album>(`/albums/${id}`, { signal });
      const albumData = unwrapApiResponse<Album & { userStarred?: boolean; userDisliked?: boolean; userRating?: number }>(response.data);
      if (signal.aborted || !albumData) return;
      setAlbum(albumData);
      setFavorite(albumData.userStarred ?? false);
      setDisliked(albumData.userDisliked ?? false);
      setRating(albumData.userRating && albumData.userRating > 0 ? albumData.userRating : 0);
    } catch (err) {
      if (signal.aborted) return;
      setError(getErrorMessage(err, t('albumDetail.loadError', 'Failed to load album.')));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [id, t]);

  useApiEffect(async (signal) => {
    if (!id) return;
    setSongsLoading(true);
    try {
      const response = await apiRequest<unknown>(`/albums/${id}/songs`, {
        params: { page: 1, pageSize: 100, orderBy: songSort, orderDirection: sortDirection },
        signal,
      });
      if (signal.aborted) return;
      setSongs(unwrapApiPage<Song>(response.data).items);
    } catch (err) {
      if (signal.aborted) return;
      debugError('AlbumDetailView', 'Error fetching songs:', err);
      setSongs([]);
    } finally {
      if (!signal.aborted) setSongsLoading(false);
    }
  }, [id, songSort, sortDirection]);

  const handleSongSortChange = (field: SongSortField) => {
    if (field === songSort) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSongSort(field);
      setSortDirection(field === 'SongNumber' ? 'asc' : 'asc');
    }
  };

  const handleFavorite = async () => {
    if (!album) return;
    setFavLoading(true);
    try {
      debugLog('AlbumDetailView', 'Toggling favorite for album:', album.id, 'to:', !favorite);
      const response = await api.post(`/albums/starred/${album.id}/${!favorite}`);
      debugLog('AlbumDetailView', 'Favorite response:', response);
      setFavorite(!favorite);
      // If favoriting, clear dislike
      if (!favorite) {
        setDisliked(false);
        setRating(1);
      }
    } catch (err) {
      debugError('AlbumDetailView', 'Failed to toggle favorite:', err);
    }
    setFavLoading(false);
  };

  const handleDislike = async () => {
    if (!album) return;
    setFavLoading(true);
    try {
      const newVal = !disliked;
      debugLog('AlbumDetailView', 'Setting hated for album:', album.id, 'to:', newVal);
      const response = await api.post(`/albums/hated/${album.id}/${newVal}`);
      debugLog('AlbumDetailView', 'Hated response:', response);
      setDisliked(newVal);
      // If disliking, clear favorite
      if (newVal) {
        setFavorite(false);
        setRating(0);
      }
    } catch (err) {
      debugError('AlbumDetailView', 'Failed to toggle hated:', err);
    }
    setFavLoading(false);
  };

  const handleRating = async (newRating: number | null) => {
    if (!album) return;
    const r = newRating === null ? 0 : newRating;
    setRatingLoading(true);
    try {
      debugLog('AlbumDetailView', 'Setting rating for album:', album.id, 'to:', r);
      const response = await api.post(`/albums/setrating/${album.id}/${r}`);
      debugLog('AlbumDetailView', 'Rating response:', response);
      setRating(r);
      // Clear dislike if rating > 0
      if (r > 0) setDisliked(false);
    } catch (err) {
      debugError('AlbumDetailView', 'Failed to set rating:', err);
    }
    setRatingLoading(false);
  };

  const handlePlayAlbum = () => {
    if (!songs || songs.length === 0) return;
    
    // Transform API Song objects to Queue Song objects
    const queueSongs = songs.map(song => ({
      ...song,
      // The contract derives the stream path from the id; no credential in it.
      url: buildStreamUrl(song.id),
    }));
    
    setQueue(queueSongs);
    setCurrent(0);
  };

  if (loading) return <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box>;
  if (error) return <Box sx={{ p: 4, textAlign: 'center', color: 'error.main' }}>{error}</Box>;
  if (!album) return null;

  return (
    <Box sx={{ p: 3 }}>
    <Card sx={{ p: { xs: 1, sm: 3 }, bgcolor: 'background.default', boxShadow: 4 }}>
      {/* Album name and artist at the top */}
      <Box sx={{ width: '100%', mb: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, flexWrap: 'wrap' }}>
        {album.artist && (
          <MiniArtistCard artist={album.artist} />
        )}
        <Typography
          variant="h4"
          sx={{
            fontWeight: 700,
            minWidth: 0,
            textOverflow: 'ellipsis',
            overflow: 'hidden',
            whiteSpace: 'normal',
            wordBreak: 'break-word',
            width: '100%',
            textAlign: 'center',
            flex: 1
          }}
        >
          {album.name}
        </Typography>
      </Box>
      {/* Main content row: image, actions, meta */}
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, width: '100%', gap: 4 }}>
        {/* Left: Album image */}
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 320, flex: '0 0 320px', gap: 2 }}>
          <CardMedia
            component="img"
            sx={{ width: 300, height: 300, objectFit: 'cover', borderRadius: 3, boxShadow: 2, mb: 1 }}
            image={album.imageUrl || album.thumbnailUrl}
          />
        </Box>
        {/* Right: actions and album meta */}
        <CardContent sx={{ flex: 1, width: '100%', pt: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1, minWidth: 0 }}>
            <Tooltip title={t('albumDetail.playAlbum', 'Play Album')}>
              <span>
                <IconButton aria-label={t('albumDetail.playAlbum', 'Play Album')} onClick={handlePlayAlbum} color="success">
                  <PlayArrow />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title={favorite ? t('common.unfavorite') : t('common.favorite')}>
              <span>
                <IconButton aria-label={favorite ? t('common.unfavorite') : t('common.favorite')} onClick={handleFavorite} disabled={favLoading} color={favorite ? 'primary' : 'default'}>
                  {favorite ? <Favorite /> : <FavoriteBorder />}
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title={disliked ? t('common.undislike') : t('common.dislike')}>
              <span>
                <IconButton aria-label={disliked ? t('common.undislike') : t('common.dislike')} onClick={handleDislike} disabled={favLoading} color={disliked ? 'error' : 'default'}>
                  {disliked ? <ThumbDown /> : <ThumbDownOffAlt />}
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title={t('common.rating', 'Rating')}>
              <Box sx={{ display: 'flex', alignItems: 'center', ml: 1 }}>
                {ratingLoading ? (
                  <CircularProgress size={20} />
                ) : (
                  <Rating
                    value={rating}
                    max={5}
                    onChange={(_, v) => handleRating(v)}
                    size="medium"
                  />
                )}
              </Box>
            </Tooltip>
          </Box>
          <Box sx={{ mb: 2 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{t('albumDetail.releaseYear')}: <span style={{ fontWeight: 400 }}>{album.releaseYear}</span></Typography>
            {Array.isArray((album as Album & { genres?: string[] }).genres) && (album as Album & { genres?: string[] }).genres!.length > 0 ? (
              <Typography variant="body2" sx={{ mb: 1 }}>{t('albumDetail.genres')}: {(album as Album & { genres?: string[] }).genres!.join(', ')}</Typography>
            ) : album.genre ? (
              <Typography variant="body2" sx={{ mb: 1 }}>{t('albumDetail.genre')}: {album.genre}</Typography>
            ) : null}
            {album.description && (
              <Typography variant="body2" sx={{ mb: 1 }}>{album.description}</Typography>
            )}
            <Typography variant="body2" sx={{ mb: 1 }}>{t('albumDetail.tracks')}: {album.songCount}</Typography>
            <Typography variant="body2" sx={{ mb: 1 }}>{t('albumDetail.duration')}: {album.durationFormatted}</Typography>
            <Typography variant="caption" color="text.secondary" sx={{ mr: 2 }}>{t('common.created')}: {new Date(album.createdAt).toLocaleDateString()}</Typography>
            {album.updatedAt && !isNaN(Date.parse(album.updatedAt)) && (
              <Typography variant="caption" color="text.secondary">{t('common.updated')}: {new Date(album.updatedAt).toLocaleDateString()}</Typography>
            )}
          </Box>
        </CardContent>
      </Box>
      {/* Song List */}
      <Box sx={{ mt: 4, bgcolor: 'background.paper', borderRadius: 2, p: 2, boxShadow: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
          <Typography variant="h6">{t('albumDetail.tracks')}</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <FormControl size="small" sx={{ minWidth: 180 }}>
              <InputLabel id="song-sort-label">{t('sort.sortBy')}</InputLabel>
              <Select
                labelId="song-sort-label"
                value={songSort}
                label={t('sort.sortBy')}
                onChange={(e) => handleSongSortChange(e.target.value as SongSortField)}
              >
                <MenuItem value="Title">{t('sort.title')}</MenuItem>
                <MenuItem value="SongNumber">{t('sort.trackNumber')}</MenuItem>
                <MenuItem value="Duration">{t('sort.duration')}</MenuItem>
                <MenuItem value="LastPlayedAt">{t('sort.lastPlayed')}</MenuItem>
                <MenuItem value="PlayedCount">{t('sort.playCount')}</MenuItem>
                <MenuItem value="CalculatedRating">{t('sort.rating')}</MenuItem>
              </Select>
            </FormControl>
            <IconButton aria-label={t('sort.toggleDirection', 'Toggle sort direction')} onClick={() => setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc')} size="small">
              {sortDirection === 'asc' ? <ArrowUpward /> : <ArrowDownward />}
            </IconButton>
          </Box>
        </Box>
        {songsLoading ? (
          <Typography variant="body2" color="text.secondary">{t('albumDetail.loadingTracks', 'Loading songs...')}</Typography>
        ) : songs.length > 0 ? (
          <List disablePadding>
            {songs.map((song: Song) => (
              <ListItem key={song.id} disableGutters disablePadding sx={{ width: '100%', px: 0 }}>
                <MiniSongCard song={song} />
              </ListItem>
            ))}
          </List>
        ) : (
          <Typography variant="body2" color="text.secondary">{t('albumDetail.noTracks')}</Typography>
        )}
      </Box>
    </Card>
    </Box>
  );
}
