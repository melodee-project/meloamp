/**
 * PlaylistPickerDialog - add tracks to a playlist.
 *
 * Reads the account's playlists and mutates them through the CMA playlist
 * contract (`/playlists` and `/playlists/{id}/entries`). Entries are added one
 * at a time because every add carries the playlist revision it was based on;
 * the response returns the next revision, which the loop carries forward.
 */
import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  List,
  ListItem,
  ListItemAvatar,
  ListItemText,
  ListItemButton,
  Avatar,
  TextField,
  Typography,
  CircularProgress,
  Box,
  Divider,
  Alert,
  InputAdornment
} from '@mui/material';
import { Search, Add, PlaylistAdd } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { artworkUrlFor } from '../melodee/http';
import { melodeeApi } from '../melodee/api';
import type { WirePlaylist } from '../melodee/wire';
import { getErrorMessage } from '../utils/errors';

interface PlaylistPickerDialogProps {
  open: boolean;
  onClose: () => void;
  songIds: string[];
  onSuccess?: (playlistName: string, action: 'created' | 'added') => void;
  onError?: (message: string) => void;
}

/** Add every track in order, carrying the revision each add returns. */
async function addTracks(playlistId: string, revision: number, songIds: string[]): Promise<void> {
  let current = revision;
  for (const trackId of songIds) {
    const added = await melodeeApi.addPlaylistEntry(playlistId, current, trackId);
    current = added.revision;
  }
}

export default function PlaylistPickerDialog({
  open,
  onClose,
  songIds,
  onSuccess,
  onError,
}: PlaylistPickerDialogProps) {
  const { t } = useTranslation();
  const [playlists, setPlaylists] = useState<WirePlaylist[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPlaylist, setSelectedPlaylist] = useState<WirePlaylist | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [showCreateNew, setShowCreateNew] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setSelectedPlaylist(null);
    setShowCreateNew(false);
    setNewPlaylistName('');

    melodeeApi
      .playlists({ limit: 100 }, controller.signal)
      .then((page) => {
        if (!controller.signal.aborted) setPlaylists(page.items);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(getErrorMessage(cause, t('playlist.loadError')));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, t]);

  const filteredPlaylists = playlists.filter((playlist) =>
    playlist.title.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const handleAddToPlaylist = async () => {
    if (!selectedPlaylist) return;
    setIsAdding(true);
    setError(null);
    try {
      await addTracks(selectedPlaylist.id, selectedPlaylist.revision, songIds);
      onSuccess?.(selectedPlaylist.title, 'added');
      onClose();
    } catch (cause) {
      const message = getErrorMessage(cause, t('playlist.addError'));
      setError(message);
      onError?.(message);
    } finally {
      setIsAdding(false);
    }
  };

  const handleCreateNewPlaylist = async () => {
    if (!newPlaylistName.trim()) return;
    setIsAdding(true);
    setError(null);
    try {
      const created = await melodeeApi.createPlaylist({
        title: newPlaylistName.trim(),
        kind: 'static',
        visibility: 'private',
      });
      await addTracks(created.id, created.revision, songIds);
      onSuccess?.(newPlaylistName.trim(), 'created');
      onClose();
    } catch (cause) {
      const message = getErrorMessage(cause, t('playlist.createError'));
      setError(message);
      onError?.(message);
    } finally {
      setIsAdding(false);
    }
  };

  const handleClose = () => {
    if (!isAdding) onClose();
  };

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <PlaylistAdd />
        {t('playlist.addToPlaylist')}
      </DialogTitle>

      <DialogContent>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t('playlist.addingSongs', { count: songIds.length })}
        </Typography>

        <TextField
          fullWidth
          size="small"
          placeholder={t('playlist.searchPlaylists')}
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <Search />
                </InputAdornment>
              ),
            },
          }}
          sx={{ mb: 2 }}
        />

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : (
          <Box sx={{ maxHeight: 300, overflow: 'auto' }}>
            <List dense>
              {filteredPlaylists.map((playlist) => (
                <ListItem key={playlist.id} disablePadding>
                  <ListItemButton
                    selected={selectedPlaylist?.id === playlist.id}
                    onClick={() => {
                      setSelectedPlaylist(playlist);
                      setShowCreateNew(false);
                    }}
                  >
                    <ListItemAvatar>
                      <Avatar src={artworkUrlFor(playlist.artworkUrl) ?? undefined} variant="rounded">
                        <PlaylistAdd />
                      </Avatar>
                    </ListItemAvatar>
                    <ListItemText
                      primary={playlist.title}
                      secondary={t('playlist.songCount', { count: playlist.entryCount })}
                    />
                  </ListItemButton>
                </ListItem>
              ))}

              {filteredPlaylists.length === 0 && !loading && (
                <Typography color="text.secondary" sx={{ textAlign: 'center', py: 2 }}>
                  {searchQuery ? t('playlist.noMatchingPlaylists') : t('playlist.noPlaylists')}
                </Typography>
              )}
            </List>
          </Box>
        )}

        <Divider sx={{ my: 2 }} />

        {showCreateNew ? (
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              {t('playlist.createNewPlaylist')}
            </Typography>
            <TextField
              fullWidth
              size="small"
              label={t('playlist.playlistName')}
              value={newPlaylistName}
              onChange={(event) => setNewPlaylistName(event.target.value)}
              autoFocus
              onKeyDown={(event) => event.key === 'Enter' && newPlaylistName.trim() && handleCreateNewPlaylist()}
            />
          </Box>
        ) : (
          <Button
            startIcon={<Add />}
            onClick={() => {
              setShowCreateNew(true);
              setSelectedPlaylist(null);
            }}
            fullWidth
            variant="outlined"
          >
            {t('playlist.createNewPlaylist')}
          </Button>
        )}
      </DialogContent>

      <DialogActions>
        <Button onClick={handleClose} disabled={isAdding}>
          {t('common.cancel')}
        </Button>
        {showCreateNew ? (
          <Button
            onClick={handleCreateNewPlaylist}
            variant="contained"
            disabled={isAdding || !newPlaylistName.trim()}
          >
            {isAdding ? <CircularProgress size={20} /> : t('common.create')}
          </Button>
        ) : (
          <Button
            onClick={handleAddToPlaylist}
            variant="contained"
            disabled={isAdding || !selectedPlaylist}
          >
            {isAdding ? <CircularProgress size={20} /> : t('playlist.addSongs')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
