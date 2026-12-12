/**
 * Playlist detail: static entries, or a bounded dynamic evaluation.
 *
 * A dynamic playlist with a `resultPolicy` is evaluated through the native
 * evaluation session (`POST /playlists/{id}/evaluations` followed by its paged
 * reads), so the page can re-evaluate with a fresh order/seed, cancel the
 * session, and export the frozen snapshot. A legacy null-policy playlist opens
 * with its embedded result and a pointer to add a policy.
 */

import React, { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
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
import CoverArt from '../components/CoverArt';
import { melodeeApi } from '../melodee/api';
import { MelodeeApiError } from '../melodee/http';
import { readPlaylistTracks, type PlaylistPlayback } from '../melodee/playlistTracks';
import type { Song } from '../apiModels';
import { getErrorMessage } from '../utils/errors';
import { serializeM3u } from '../utils/m3u';

type Mutation = { (signal: AbortSignal): Promise<void> };

function downloadText(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Keep duplicate entries distinct: every row is keyed by its entry id. */
function songsForEntries(playback: PlaylistPlayback, entries: PlaylistPlayback['detail']['entries']): Song[] {
  return entries
    .filter((entry) => entry.available)
    .map((entry) => playback.songs.find((song) => song.id === entry.trackId))
    .filter((song): song is Song => Boolean(song));
}

export default function PlaylistDetailView() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const playNow = useQueueStore((state) => state.playNow);
  const [playback, setPlayback] = useState<PlaylistPlayback | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [edit, setEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const viewSignal = useRef<AbortSignal | null>(null);

  const playlist = playback?.detail ?? null;
  const songs = playback?.songs ?? [];
  const evaluation = playback?.evaluation ?? null;
  const definition = playback?.definition ?? null;
  const isDynamic = playlist?.kind === 'dynamic';

  useApiEffect(
    async (signal) => {
      viewSignal.current = signal;
      setLoading(true);
      setBusy(false);
      setError(null);
      setNotice(null);
      setPlayback(null);
      setEdit(false);
      setConfirmDelete(false);
      try {
        const result = await readPlaylistTracks(id, signal);
        if (signal.aborted) return;
        setPlayback(result);
      } catch (cause) {
        if (signal.aborted) return;
        setError(getErrorMessage(cause, t('playlistDetail.loadError')));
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
    setNotice(null);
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
        setPlayback(result);
      } catch {
        /* keep the error visible */
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const remove = (entryId: string) =>
    change(async (signal) => {
      if (!playback) return;
      const result = await melodeeApi.removePlaylistEntry(id, entryId, playback.detail.revision);
      if (signal.aborted) return;
      const entries = playback.detail.entries.filter((entry) => entry.id !== entryId);
      setPlayback({
        ...playback,
        detail: { ...playback.detail, revision: result.revision, entries, entryCount: entries.length },
        songs: songsForEntries(playback, entries),
      });
    });

  const move = (index: number, delta: number) =>
    change(async (signal) => {
      if (!playback) return;
      const entries = [...playback.detail.entries];
      [entries[index], entries[index + delta]] = [entries[index + delta], entries[index]];
      const result = await melodeeApi.reorderPlaylist(
        id,
        playback.detail.revision,
        entries.map((entry) => entry.id),
      );
      if (signal.aborted) return;
      setPlayback({
        ...playback,
        detail: { ...playback.detail, entries, revision: result.revision },
        songs: songsForEntries(playback, entries),
      });
    });

  const reevaluate = () =>
    change(async (signal) => {
      if (evaluation) {
        await melodeeApi.cancelPlaylistEvaluation(evaluation.evaluationId).catch(() => undefined);
      }
      const result = await readPlaylistTracks(id, signal);
      if (signal.aborted) return;
      setPlayback(result);
    });

  const cancelEvaluation = () =>
    change(async () => {
      if (!evaluation || !playback) return;
      await melodeeApi.cancelPlaylistEvaluation(evaluation.evaluationId);
      setPlayback({ ...playback, evaluation: null, songs: [] });
      setNotice(t('playlistDetail.evaluationCancelled'));
    });

  const exportSnapshot = async () => {
    if (!evaluation || !playlist) return;
    setError(null);
    try {
      const snapshot = await melodeeApi.playlistEvaluationSnapshot(evaluation.evaluationId);
      downloadText(
        `${playlist.title.replace(/[^a-z0-9]/gi, '_')}.snapshot.json`,
        JSON.stringify(snapshot, null, 2),
        'application/json',
      );
    } catch (cause) {
      setError(
        cause instanceof MelodeeApiError
          ? cause.message
          : getErrorMessage(cause, t('playlistDetail.snapshotError')),
      );
    }
  };

  const exportM3u = () => {
    if (!playlist) return;
    downloadText(
      `${playlist.title.replace(/[^a-z0-9]/gi, '_')}.m3u`,
      serializeM3u(playlist.title, songs),
      'audio/x-mpegurl',
    );
  };

  const reload = () => setAttempt(attempt + 1);

  if (loading) return <CircularProgress />;
  if (!playlist || !playback) {
    return <ErrorState message={error ?? t('playlistDetail.loadError')} onRetry={reload} />;
  }

  const orderLabel = definition?.resultPolicy
    ? t(`smartPlaylists.orders.${definition.resultPolicy.order}`, definition.resultPolicy.order)
    : '';

  const songByTrackId = new Map(songs.map((song) => [song.id, song]));

  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5">{playlist.title}</Typography>
      <Typography>{playlist.description}</Typography>
      {error && <Alert severity="error" sx={{ my: 1 }}>{error}</Alert>}
      {notice && <Alert severity="info" sx={{ my: 1 }}>{notice}</Alert>}
      {playback.resultPolicyRequired && (
        <Alert
          severity="warning"
          sx={{ my: 1 }}
          action={(
            <Button component={Link} to="/smart-playlists" color="inherit" size="small">
              {t('playlistDetail.managePolicies')}
            </Button>
          )}
        >
          {t('playlistDetail.policyRequired')}
        </Alert>
      )}
      {isDynamic && evaluation && definition?.resultPolicy && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          {t('playlistDetail.evaluationSummary', {
            count: evaluation.resultCount,
            order: orderLabel,
            maxTracks: definition.resultPolicy.maxTracks,
          })}
          {evaluation.hasMoreMatches ? ` · ${t('smartPlaylists.previewMore')}` : ''}
        </Typography>
      )}
      <Box sx={{ display: 'flex', gap: 1, my: 2, flexWrap: 'wrap' }}>
        <Button onClick={() => playNow(songs.map(toQueueSong))} disabled={songs.length === 0}>
          {t('playlistDetail.playAll')}
        </Button>
        {isDynamic && (
          <Button disabled={busy} onClick={() => void reevaluate()}>
            {t('playlistDetail.reevaluate')}
          </Button>
        )}
        {isDynamic && evaluation && (
          <>
            <Button disabled={busy} onClick={() => void cancelEvaluation()}>
              {t('playlistDetail.cancelEvaluation')}
            </Button>
            <Button disabled={busy} onClick={() => void exportSnapshot()}>
              {t('playlistDetail.exportSnapshot')}
            </Button>
          </>
        )}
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
      <Typography variant="h6">{isDynamic ? t('playlistDetail.tracks') : t('nav.songs')}</Typography>
      <List>
        {isDynamic
          ? songs.map((song) => (
              <ListItem key={song.id} sx={{ gap: 2 }}>
                <CoverArt
                  src={song.imageUrl || song.thumbnailUrl}
                  alt={song.title}
                  size={48}
                  kind="track"
                />
                <ListItemText
                  primary={song.title}
                  secondary={
                    [song.artist.name, song.album.name].filter(Boolean).join(' · ') || undefined
                  }
                />
              </ListItem>
            ))
          : playlist.entries.map((entry, index) => {
              const song = songByTrackId.get(entry.trackId);
              return (
                <ListItem key={entry.id} sx={{ gap: 2 }}>
                  <CoverArt
                    src={song?.imageUrl || song?.thumbnailUrl}
                    alt={entry.title}
                    size={48}
                    kind="track"
                  />
                  <ListItemText
                    primary={entry.title}
                    secondary={
                      entry.available
                        ? [song?.artist?.name, song?.album?.name].filter(Boolean).join(' · ')
                          || undefined
                        : t('native.trackUnavailable')
                    }
                  />
                  {playlist.owned && (
                    <>
                      <Button
                        aria-label={t('native.moveUp', { title: entry.title })}
                        disabled={busy || index === 0}
                        onClick={() => void move(index, -1)}
                      >
                        ↑
                      </Button>
                      <Button
                        aria-label={t('native.moveDown', { title: entry.title })}
                        disabled={busy || index === playlist.entries.length - 1}
                        onClick={() => void move(index, 1)}
                      >
                        ↓
                      </Button>
                      <Button
                        aria-label={t('native.removeEntry', { title: entry.title })}
                        disabled={busy}
                        onClick={() => void remove(entry.id)}
                      >
                        {t('common.remove')}
                      </Button>
                    </>
                  )}
                </ListItem>
              );
            })}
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
