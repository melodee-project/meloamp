import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  ListItemText,
  TextField,
  Typography,
} from '@mui/material';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApiEffect } from '../hooks/useApiEffect';
import { melodeeApi } from '../melodee/api';
import { readPlaylists, readPlaylistTracks } from '../melodee/playlistTracks';
import type { WirePlaylist } from '../melodee/wire';
import { useQueueStore } from '../queueStore';
import { toQueueSong } from '../components/toQueueSong';
import ErrorState from '../components/ErrorState';
import { getErrorMessage } from '../utils/errors';

type Mutation = { (): Promise<void> };

export default function SmartPlaylistsPage() {
  const { t } = useTranslation();
  const playNow = useQueueStore((state) => state.playNow);
  const [playlists, setPlaylists] = useState<WirePlaylist[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState(false);
  const [editing, setEditing] = useState<WirePlaylist | null>(null);
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  useApiEffect(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const items = await readPlaylists(signal);
        if (!signal.aborted) setPlaylists(items.filter((item) => item.kind === 'dynamic'));
      } catch (cause) {
        if (!signal.aborted) setError(getErrorMessage(cause, t('common.error')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [attempt, t],
  );
  const action = async (fn: Mutation) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (cause) {
      setError(getErrorMessage(cause, t('common.error')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5">{t('nav.smartPlaylists')}</Typography>
      <Button
        disabled={busy}
        onClick={() => {
          setEditing(null);
          setTitle('');
          setQuery('');
          setDialog(true);
        }}
      >
        {t('common.create')}
      </Button>
      {error && <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} fullPage={false} />}
      {!loading && !error && playlists.length === 0 && (
        <Typography color="text.secondary">{t('smartPlaylists.empty')}</Typography>
      )}
      {loading ? (
        <CircularProgress />
      ) : (
        <List>
          {playlists.map((playlist) => (
            <ListItem key={playlist.id}>
              <ListItemText
                primary={<Link to={`/playlists/${playlist.id}`}>{playlist.title}</Link>}
                secondary={playlist.mqlQuery}
              />
              <Button
                disabled={busy}
                onClick={() =>
                  action(async () => {
                    const result = await readPlaylistTracks(playlist.id);
                    playNow(result.songs.map(toQueueSong));
                  })
                }
              >
                {t('common.play')}
              </Button>
              {playlist.owned && (
                <>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      setEditing(playlist);
                      setTitle(playlist.title);
                      setQuery(playlist.mqlQuery ?? '');
                      setDialog(true);
                    }}
                  >
                    {t('common.edit')}
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      action(async () => {
                        await melodeeApi.deletePlaylist(playlist.id, playlist.revision);
                        setAttempt(attempt + 1);
                      })
                    }
                  >
                    {t('common.delete')}
                  </Button>
                </>
              )}
            </ListItem>
          ))}
        </List>
      )}
      <Dialog open={dialog} onClose={() => !busy && setDialog(false)}>
        <DialogTitle>{t('nav.smartPlaylists')}</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            margin="dense"
            label={t('playlist.playlistName')}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <TextField
            fullWidth
            multiline
            minRows={3}
            label={t('searchAdvanced.query')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Alert severity="info">{t('native.mqlHelp')}</Alert>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setDialog(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={busy || !title.trim() || !query.trim()}
            onClick={() =>
              action(async () => {
                if (editing) {
                  await melodeeApi.updatePlaylist(editing.id, editing.revision, {
                    title: title.trim(),
                    mqlQuery: query,
                  });
                } else {
                  await melodeeApi.createPlaylist({
                    title: title.trim(),
                    kind: 'dynamic',
                    visibility: 'private',
                    mqlQuery: query,
                  });
                }
                setDialog(false);
                setAttempt(attempt + 1);
              })
            }
          >
            {t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
