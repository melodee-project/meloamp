import React, { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  List,
  ListItem,
  ListItemText,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useApiEffect } from '../hooks/useApiEffect';
import { useQueueStore } from '../queueStore';
import { toQueueSong } from '../components/toQueueSong';
import ErrorState from '../components/ErrorState';
import { melodeeApi } from '../melodee/api';
import { readPlaylistTracks } from '../melodee/playlistTracks';
import type { WirePlaylistDetail } from '../melodee/wire';
import type { Song } from '../apiModels';
import { getErrorMessage } from '../utils/errors';
import { serializeM3u } from '../utils/m3u';

type Mutation = { (signal: AbortSignal): Promise<void> };

export default function PlaylistDetailView() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const playNow = useQueueStore((state) => state.playNow);
  const [playlist, setPlaylist] = useState<WirePlaylistDetail | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [edit, setEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const viewSignal = useRef<AbortSignal | null>(null);
  useApiEffect(
    async (signal) => {
      viewSignal.current = signal;
      setLoading(true);
      setBusy(false);
      setError(null);
      setPlaylist(null);
      setSongs([]);
      setEdit(false);
      setConfirmDelete(false);
      try {
        const result = await readPlaylistTracks(id, signal);
        if (signal.aborted) return;
        setPlaylist(result.detail);
        setSongs(result.songs);
      } catch (cause) {
        if (!signal.aborted) setError(getErrorMessage(cause, t('playlistDetail.loadError')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [id, attempt, t],
  );
  const change = async (action: Mutation) => {
    const signal = viewSignal.current;
    if (busy || !signal || signal.aborted) return;
    setBusy(true);
    setError(null);
    try {
      await action(signal);
    } catch (cause) {
      if (signal.aborted) return;
      setError(getErrorMessage(cause, t('playlistDetail.saveError')));
      // A failed mutation may follow earlier successful writes. Always reread
      // before another mutation so the next action uses the server's revision.
      try {
        const result = await readPlaylistTracks(id, signal);
        if (signal.aborted) return;
        setPlaylist(result.detail);
        setSongs(result.songs);
      } catch {
        /* keep the error visible */
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };
  const remove = (entryId: string) =>
    change(async (signal) => {
      if (!playlist) return;
      const result = await melodeeApi.removePlaylistEntry(id, entryId, playlist.revision);
      if (signal.aborted) return;
      const entries = playlist.entries.filter((entry) => entry.id !== entryId);
      setPlaylist({ ...playlist, revision: result.revision, entries, entryCount: entries.length });
      setSongs(
        entries
          .filter((entry) => entry.available)
          .map((entry) => songs.find((song) => song.id === entry.trackId)!),
      );
    });
  const move = (index: number, delta: number) =>
    change(async (signal) => {
      if (!playlist) return;
      const entries = [...playlist.entries];
      [entries[index], entries[index + delta]] = [entries[index + delta], entries[index]];
      const result = await melodeeApi.reorderPlaylist(
        id,
        playlist.revision,
        entries.map((entry) => entry.id),
      );
      if (signal.aborted) return;
      setPlaylist({ ...playlist, entries, revision: result.revision });
      setSongs(
        entries
          .filter((entry) => entry.available)
          .map((entry) => songs.find((song) => song.id === entry.trackId)!),
      );
    });
  const exportM3u = () => {
    if (!playlist) return;
    const url = URL.createObjectURL(
      new Blob([serializeM3u(playlist.title, songs)], { type: 'audio/x-mpegurl' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${playlist.title.replace(/[^a-z0-9]/gi, '_')}.m3u`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  if (loading) return <CircularProgress />;
  if (!playlist)
    return (
      <ErrorState message={error ?? t('playlistDetail.loadError')} onRetry={() => setAttempt(attempt + 1)} />
    );
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5">{playlist.title}</Typography>
      <Typography>{playlist.description}</Typography>
      {error && <Alert severity="error">{error}</Alert>}
      <Box sx={{ display: 'flex', gap: 1, my: 2 }}>
        <Button onClick={() => playNow(songs.map(toQueueSong))} disabled={songs.length === 0}>
          {t('playlistDetail.playAll')}
        </Button>
        <Button onClick={exportM3u} disabled={songs.length === 0}>
          {t('playlist.exportM3U')}
        </Button>
        {playlist.owned && (
          <>
            <Button
              disabled={busy}
              onClick={() => {
                setTitle(playlist.title);
                setDescription(playlist.description ?? '');
                setIsPublic(playlist.visibility === 'public');
                setEdit(true);
              }}
            >
              {t('common.edit')}
            </Button>
            <Button disabled={busy} onClick={() => setConfirmDelete(true)}>
              {t('common.delete')}
            </Button>
          </>
        )}
      </Box>
      <Typography variant="h6">{t('nav.songs')}</Typography>
      <List>
        {playlist.kind === 'dynamic'
          ? songs.map((song) => (
              <ListItem key={song.id}>
                <ListItemText primary={song.title} />
              </ListItem>
            ))
          : playlist.entries.map((entry, index) => (
              <ListItem key={entry.id}>
                <ListItemText
                  primary={entry.title}
                  secondary={!entry.available ? t('native.trackUnavailable') : undefined}
                />
                {playlist.owned && (
                  <>
                    <Button
                      aria-label={t('native.moveUp', { title: entry.title })}
                      disabled={busy || index === 0}
                      onClick={() => move(index, -1)}
                    >
                      ↑
                    </Button>
                    <Button
                      aria-label={t('native.moveDown', { title: entry.title })}
                      disabled={busy || index === playlist.entries.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      ↓
                    </Button>
                    <Button
                      aria-label={t('native.removeEntry', { title: entry.title })}
                      disabled={busy}
                      onClick={() => remove(entry.id)}
                    >
                      {t('common.remove')}
                    </Button>
                  </>
                )}
              </ListItem>
            ))}
      </List>
      <Dialog open={edit} onClose={() => !busy && setEdit(false)}>
        <DialogTitle>{t('common.edit')}</DialogTitle>
        <DialogContent>
          <TextField
            label={t('playlist.playlistName')}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            fullWidth
            margin="dense"
          />
          <TextField
            label={t('playlistDetail.description')}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            fullWidth
            margin="dense"
          />
          <FormControlLabel
            label={t('playlistDetail.public')}
            control={<Switch checked={isPublic} onChange={(_, value) => setIsPublic(value)} />}
          />
          <Typography>{t('native.artworkUnavailable')}</Typography>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setEdit(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={busy || !title.trim()}
            onClick={() =>
              change(async (signal) => {
                await melodeeApi.updatePlaylist(id, playlist.revision, {
                  title: title.trim(),
                  description,
                  visibility: isPublic ? 'public' : 'private',
                });
                if (signal.aborted) return;
                setEdit(false);
                setAttempt(attempt + 1);
              })
            }
          >
            {t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={confirmDelete} onClose={() => !busy && setConfirmDelete(false)}>
        <DialogTitle>{t('playlistDetail.deleteDialogTitle')}</DialogTitle>
        <DialogContent>{t('playlistDetail.deleteDialogMessage', { name: playlist.title })}</DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setConfirmDelete(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={busy}
            onClick={() =>
              change(async (signal) => {
                await melodeeApi.deletePlaylist(id, playlist.revision);
                if (!signal.aborted) navigate('/playlists');
              })
            }
          >
            {t('common.delete')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
