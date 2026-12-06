/**
 * Release page, read from `GET /releases/{id}`.
 *
 * The native detail carries the release's memberships and the caller's nested
 * `listenerState`, so the track list and every listener control come from the
 * same response without a second state request.
 */

import React, { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Box,
  Card,
  CardContent,
  CircularProgress,
  FormControl,
  IconButton,
  InputLabel,
  List,
  ListItem,
  MenuItem,
  Select,
  Typography,
} from '@mui/material';
import { AlbumOutlined, ArrowDownward, ArrowUpward, PlayArrow } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';

import ListenerStateControls from '../components/ListenerStateControls';
import MiniArtistCard from '../components/MiniArtistCard';
import MiniSongCard from '../components/MiniSongCard';
import { useApiEffect } from '../hooks/useApiEffect';
import { getErrorMessage } from '../utils/errors';
import { melodeeApi } from '../melodee/api';
import { albumFromCatalog, artistFromCatalog, songFromMembership } from '../melodee/catalogView';
import { toQueueSong } from '../components/toQueueSong';
import { useQueueStore } from '../queueStore';
import type { Album, Artist, Song } from '../apiModels';
import type { WireReleaseDetail } from '../melodee/wire';

type SongSortField = 'position' | 'title' | 'duration';

export default function AlbumDetailView() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const setQueue = useQueueStore((state) => state.setQueue);
  const setCurrent = useQueueStore((state) => state.setCurrent);
  const [release, setRelease] = useState<WireReleaseDetail | null>(null);
  const [album, setAlbum] = useState<Album | null>(null);
  const [artist, setArtist] = useState<Artist | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SongSortField>('position');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [artBroken, setArtBroken] = useState(false);

  useApiEffect(
    async (signal) => {
      if (!id) return;
      setLoading(true);
      setError(null);
      try {
        const detail = await melodeeApi.release(id, signal);
        if (signal.aborted) return;
        // A Track reference may omit its duration on servers that predate the
        // Release summary totals. Resolve only the gaps so the page never shows
        // a placeholder when the Track detail knows the real length.
        const missing = detail.tracks.filter((membership) => membership.track.durationMs == null);
        const resolved = await Promise.all(
          missing.map(async (membership) => {
            try {
              const track = await melodeeApi.track(membership.track.id, signal);
              return [membership.track.id, track.durationMs ?? null] as const;
            } catch {
              return [membership.track.id, null] as const;
            }
          }),
        );
        if (signal.aborted) return;
        const durations = new Map(resolved);
        const tracks = detail.tracks.map((membership) => ({
          ...membership,
          track: { ...membership.track, durationMs: membership.track.durationMs ?? durations.get(membership.track.id) ?? null },
        }));
        const withDurations = { ...detail, tracks };
        setRelease(withDurations);
        setAlbum(albumFromCatalog(withDurations));
        setArtist(artistFromCatalog(detail.mainArtist));
        setSongs(tracks.map((membership) => songFromMembership(membership, withDurations)));
      } catch (cause) {
        if (signal.aborted) return;
        setError(getErrorMessage(cause, t('albumDetail.loadError', 'Failed to load release.')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [id, t],
  );

  const sortedSongs = useMemo(() => {
    const direction = sortDirection === 'asc' ? 1 : -1;
    return [...songs].sort((left, right) => {
      const comparison =
        sortBy === 'position'
          ? left.songNumber - right.songNumber
          : sortBy === 'duration'
            ? left.durationMs - right.durationMs
            : left.title.localeCompare(right.title);
      return comparison * direction;
    });
  }, [songs, sortBy, sortDirection]);

  const handlePlayAlbum = () => {
    if (songs.length === 0) return;
    setQueue(songs.map(toQueueSong));
    setCurrent(0);
  };

  if (loading) return <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress /></Box>;
  if (error) return <Box sx={{ p: 4, textAlign: 'center', color: 'error.main' }}>{error}</Box>;
  if (!album || !release) return null;

  return (
    <Box sx={{ p: 3 }}>
      <Card sx={{ p: { xs: 1, sm: 3 }, bgcolor: 'background.default', boxShadow: 4 }}>
        <Box sx={{ width: '100%', mb: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, flexWrap: 'wrap' }}>
          {artist && <MiniArtistCard artist={artist} />}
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
              flex: 1,
            }}
          >
            {album.name}
          </Typography>
        </Box>

        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, width: '100%', gap: 4 }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 320, flex: '0 0 320px', gap: 2 }}>
            {album.imageUrl && !artBroken ? (
              <Box
                component="img"
                src={album.imageUrl}
                alt={album.name}
                onError={() => setArtBroken(true)}
                sx={{ width: 300, height: 300, objectFit: 'cover', borderRadius: 3, boxShadow: 2 }}
              />
            ) : (
              <Box
                sx={{
                  width: 300,
                  height: 300,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 3,
                  boxShadow: 2,
                  bgcolor: 'background.paper',
                }}
              >
                <AlbumOutlined sx={{ fontSize: 96, color: 'text.disabled' }} aria-label={album.name} />
              </Box>
            )}
          </Box>

          <CardContent sx={{ flex: 1, width: '100%', pt: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1, minWidth: 0 }}>
              <IconButton aria-label={t('albumDetail.playAlbum', 'Play Release')} onClick={handlePlayAlbum} color="success">
                <PlayArrow />
              </IconButton>
              <ListenerStateControls target={{ kind: 'release', id: release.id }} initial={release.listenerState} />
            </Box>
            <Box sx={{ mb: 2 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                {t('albumDetail.releaseYear')}: <span style={{ fontWeight: 400 }}>{album.releaseYear}</span>
              </Typography>
              <Typography variant="body2" sx={{ mb: 1 }}>
                {t('albumDetail.kind')}: {release.kind} · {t('albumDetail.classification')}: {release.classification}
              </Typography>
              <Typography variant="body2" sx={{ mb: 1 }}>
                {t('albumDetail.tracks')}: {release.tracks.length}
              </Typography>
            </Box>
          </CardContent>
        </Box>

        <Box sx={{ mt: 4, bgcolor: 'background.paper', borderRadius: 2, p: 2, boxShadow: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
            <Typography variant="h6">{t('albumDetail.tracks')}</Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <FormControl size="small" sx={{ minWidth: 160 }}>
                <InputLabel id="song-sort-label">{t('sort.sortBy')}</InputLabel>
                <Select
                  labelId="song-sort-label"
                  value={sortBy}
                  label={t('sort.sortBy')}
                  onChange={(event) => setSortBy(event.target.value as SongSortField)}
                >
                  <MenuItem value="position">{t('sort.trackNumber')}</MenuItem>
                  <MenuItem value="title">{t('sort.title')}</MenuItem>
                  <MenuItem value="duration">{t('sort.duration')}</MenuItem>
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
          {sortedSongs.length > 0 ? (
            <List disablePadding>
              {sortedSongs.map((song) => (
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
