import React, { useEffect, useState, useRef } from 'react';
import { 
  Box, 
  Typography, 
  CircularProgress, 
  Pagination, 
  Button, 
  Dialog, 
  DialogTitle, 
  DialogContent, 
  DialogActions, 
  TextField,
  FormControlLabel,
  Switch,
  Snackbar,
  Alert,
  IconButton
} from '@mui/material';
import { Add, Delete, ImageOutlined } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Playlist } from '../apiModels';
import PlaylistCard from '../components/PlaylistCard';
import { getErrorMessage } from '../utils/errors';
import { M3uEntry, parseM3u } from '../utils/m3u';
import { stripStreamAuth } from '../utils/streamUrl';
import { matchPlaylistEntries } from '../playlistImport';
import { melodeeApi, newIdempotencyKey } from '../melodee/api';
import { playlistFromCatalog } from '../melodee/catalogView';
import { debugLog } from '../debug';

// The contract accepts at most 9999 entries in one import document.
const MAX_IMPORT_ENTRIES = 9999;

export default function PlaylistManager() {
  const navigate = useNavigate();
  const [allPlaylists, setAllPlaylists] = useState<Playlist[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const { t } = useTranslation();

  // Create playlist dialog state
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistDescription, setNewPlaylistDescription] = useState('');
  const [newPlaylistPublic, setNewPlaylistPublic] = useState(false);
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Import dialog state
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<{ total: number; matched: number; unmatched: M3uEntry[]; created: boolean } | null>(null);
  const importFileInputRef = useRef<HTMLInputElement>(null);

  // Snackbar
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'warning' }>({
    open: false,
    message: '',
    severity: 'success'
  });

  const fetchPlaylists = React.useCallback(async () => {
    setLoading(true);
    try {
      const pageData = await melodeeApi.playlists({ limit: 100 });
      const mapped = pageData.items.map(playlistFromCatalog);
      setAllPlaylists(mapped);
      setTotal(mapped.length);
    } catch {
      setAllPlaylists([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPlaylists();
  }, [fetchPlaylists]);

  // The native list is cursor-paged and small enough to page in memory here.
  const playlists = React.useMemo(
    () => allPlaylists.slice((page - 1) * 20, page * 20),
    [allPlaylists, page],
  );

  // Image selection for new playlist
  const handleImageSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      if (!file.type.startsWith('image/')) {
        setSnackbar({ open: true, message: t('queue.invalidImageType'), severity: 'error' });
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setSnackbar({ open: true, message: t('queue.imageTooLarge'), severity: 'error' });
        return;
      }
      setSelectedImage(file);
      const reader = new FileReader();
      reader.onloadend = () => setImagePreview(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveImage = () => {
    setSelectedImage(null);
    setImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Create playlist
  const handleCreatePlaylist = async () => {
    if (!newPlaylistName.trim()) {
      setSnackbar({ open: true, message: t('queue.playlistNameRequired'), severity: 'error' });
      return;
    }

    setIsCreating(true);
    try {
      // Melodee publishes no playlist cover upload: a cover is a server-side
      // revision (`coverRevision`/`coverETag`), so a chosen file cannot be sent.
      if (selectedImage) debugLog('PlaylistManager', 'playlist covers are server-side; the chosen file was not uploaded');

      // A new empty playlist goes through the same contract call as an import:
      // `mode: create` makes the playlist and its entries in one idempotent step.
      const created = await melodeeApi.importPlaylist({
        mode: 'create',
        idempotencyKey: newIdempotencyKey(),
        playlist: {
          title: newPlaylistName.trim(),
          kind: 'static',
          description: newPlaylistDescription.trim() || undefined,
          visibility: newPlaylistPublic ? 'public' : 'private',
        },
        entries: [],
      });
      const playlistId = created.playlistId;

      setSnackbar({ open: true, message: t('playlist.createSuccess', { name: newPlaylistName }), severity: 'success' });
      handleCloseCreateDialog();
      
      // Navigate to the new playlist
      if (playlistId) {
        navigate(`/playlists/${playlistId}`);
      } else {
        fetchPlaylists();
      }
    } catch (err) {
      setSnackbar({ open: true, message: getErrorMessage(err, t('playlist.createError')), severity: 'error' });
    } finally {
      setIsCreating(false);
    }
  };

  const handleCloseCreateDialog = () => {
    setCreateDialogOpen(false);
    setNewPlaylistName('');
    setNewPlaylistDescription('');
    setNewPlaylistPublic(false);
    setSelectedImage(null);
    setImagePreview(null);
  };

  // M3U Import
  const handleImportFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      setImportSummary(null);
      setImportFile(null);
      if (!/\.m3u8?$/i.test(file.name)) {
        setSnackbar({ open: true, message: t('playlist.invalidM3UFile'), severity: 'error' });
        return;
      }
      setImportFile(file);
    }
  };

  const handleImportPlaylist = async () => {
    if (!importFile) return;

    setIsImporting(true);
    setImportSummary(null);
    try {
      const content = await importFile.text();
      const entries = parseM3u(content);
      if (!entries.length) throw new Error(t('playlist.invalidM3UFile'));
      const { trackIds, unmatched } = await matchPlaylistEntries(entries);
      if (!trackIds.length) {
        setImportSummary({ total: entries.length, matched: 0, unmatched, created: false });
        return;
      }
      const playlistName = importFile.name.replace(/\.m3u8?$/i, '');
      // The contract publishes one idempotent import for exactly this: the
      // playlist and all of its entries are written together, keyed by the
      // idempotency key, so a retry of the same file cannot double the entries.
      const importable = trackIds.slice(0, MAX_IMPORT_ENTRIES);
      const created = await melodeeApi.importPlaylist({
        mode: 'create',
        idempotencyKey: newIdempotencyKey(),
        playlist: {
          title: playlistName,
          kind: 'static',
          description: t('playlist.importedFrom', { name: importFile.name }),
          visibility: 'private',
        },
        entries: importable.map((trackId) => ({ trackId })),
      });
      const unmatchedTogether = unmatched.concat(
        trackIds.slice(MAX_IMPORT_ENTRIES).map((trackId) => ({ title: trackId, songId: trackId }) as M3uEntry),
      );
      setImportSummary({
        total: entries.length,
        matched: Number(created.entriesWritten),
        unmatched: unmatchedTogether,
        created: true,
      });
      setSnackbar({ 
        open: true, 
        message: t('playlist.importSuccess', { matched: Number(created.entriesWritten), total: entries.length }),
        severity: unmatchedTogether.length ? 'warning' : 'success',
      });
      await fetchPlaylists();
    } catch (error) {
      setSnackbar({ open: true, message: getErrorMessage(error, t('playlist.importError')), severity: 'error' });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Box sx={{ p: 3 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="h5">{t('playlistManager.title')}</Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button 
            variant="outlined" 
            startIcon={<Add />}
            onClick={() => {
              setImportFile(null);
              setImportSummary(null);
              setImportDialogOpen(true);
            }}
          >
            {t('playlist.importM3U')}
          </Button>
          <Button 
            variant="contained" 
            startIcon={<Add />}
            onClick={() => setCreateDialogOpen(true)}
          >
            {t('playlistManager.createPlaylist')}
          </Button>
        </Box>
      </Box>

      {loading ? <CircularProgress /> : (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'flex-start' }}>
          {playlists.map((playlist) => (
            <PlaylistCard key={playlist.id} playlist={playlist} compact />
          ))}
          {playlists.length === 0 && (
            <Typography color="text.secondary" sx={{ py: 4, width: '100%', textAlign: 'center' }}>
              {t('playlist.noPlaylists')}
            </Typography>
          )}
        </Box>
      )}
      
      <Pagination
        count={Math.ceil(total / 20)}
        page={page}
        onChange={(_, value) => setPage(value)}
        sx={{ mt: 2 }}
      />
      {total > 0 && (
        <Typography variant="body2" sx={{ mt: 1 }}>
          {t('playlistManager.viewing', { from: (page - 1) * 20 + 1, to: Math.min(page * 20, total), total })}
        </Typography>
      )}

      {/* Create Playlist Dialog */}
      <Dialog open={createDialogOpen} onClose={handleCloseCreateDialog} maxWidth="sm" fullWidth>
        <DialogTitle>{t('playlistManager.createPlaylist')}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label={t('playlist.playlistName')}
            fullWidth
            variant="outlined"
            value={newPlaylistName}
            onChange={e => setNewPlaylistName(e.target.value)}
            disabled={isCreating}
            sx={{ mb: 2 }}
          />
          <TextField
            margin="dense"
            label={t('playlistDetail.description', 'Description')}
            fullWidth
            variant="outlined"
            multiline
            rows={2}
            value={newPlaylistDescription}
            onChange={e => setNewPlaylistDescription(e.target.value)}
            disabled={isCreating}
            sx={{ mb: 2 }}
          />
          <FormControlLabel
            control={
              <Switch 
                checked={newPlaylistPublic} 
                onChange={e => setNewPlaylistPublic(e.target.checked)}
                disabled={isCreating}
              />
            }
            label={t('playlistDetail.public', 'Public')}
            sx={{ mb: 2 }}
          />
          
          {/* Image picker */}
          <Box sx={{ mt: 1 }}>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              {t('queue.playlistImageLabel')}
            </Typography>
            <input
              type="file"
              accept="image/*"
              onChange={handleImageSelect}
              ref={fileInputRef}
              style={{ display: 'none' }}
              id="create-playlist-image-input"
            />
            {imagePreview ? (
              <Box sx={{ position: 'relative', display: 'inline-block' }}>
                <Box
                  component="img"
                  src={imagePreview}
                  alt="Preview"
                  sx={{ width: 120, height: 120, objectFit: 'cover', borderRadius: 2, border: '1px solid', borderColor: 'divider' }}
                />
                <IconButton aria-label={t('playlist.removeImage', 'Remove image')}
                  size="small"
                  onClick={handleRemoveImage}
                  sx={{ position: 'absolute', top: -8, right: -8, bgcolor: 'background.paper', boxShadow: 1 }}
                >
                  <Delete fontSize="small" />
                </IconButton>
              </Box>
            ) : (
              <label htmlFor="create-playlist-image-input">
                <Button variant="outlined" component="span" startIcon={<ImageOutlined />} disabled={isCreating}>
                  {t('queue.selectImage')}
                </Button>
              </label>
            )}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCloseCreateDialog} disabled={isCreating}>{t('common.cancel')}</Button>
          <Button onClick={handleCreatePlaylist} variant="contained" disabled={isCreating || !newPlaylistName.trim()}>
            {isCreating ? <CircularProgress size={20} /> : t('common.create')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Import M3U Dialog */}
      <Dialog open={importDialogOpen} onClose={() => !isImporting && setImportDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{t('playlist.importM3U')}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {t('playlist.importDescription', 'Select an M3U file to import. Songs will be matched by title and artist.')}
          </Typography>
          <input
            type="file"
            aria-label={t('playlist.selectFile')}
            accept=".m3u,.m3u8"
            disabled={isImporting}
            onChange={handleImportFileSelect}
            ref={importFileInputRef}
            style={{ display: 'none' }}
            id="import-m3u-input"
          />
          <label htmlFor="import-m3u-input">
            <Button variant="outlined" component="span" fullWidth disabled={isImporting}>
              {importFile ? importFile.name : t('playlist.selectFile', 'Select M3U File')}
            </Button>
          </label>
          {importSummary && (
            <Alert severity={importSummary.unmatched.length ? 'warning' : 'success'} sx={{ mt: 2 }}>
              {t('playlist.importSummary', { matched: importSummary.matched, total: importSummary.total, unmatched: importSummary.unmatched.length })}
              {!importSummary.created && <Typography>{t('playlist.importNoMatches')}</Typography>}
              {importSummary.unmatched.length > 0 && (
                <Box component="ul" sx={{ pl: 2, maxHeight: 200, overflow: 'auto' }}>
                  {importSummary.unmatched.map((entry, index) => (
                    <li key={index}>{entry.title ? [entry.artist, entry.title].filter(Boolean).join(' - ') : stripStreamAuth(entry.reference)}</li>
                  ))}
                </Box>
              )}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setImportDialogOpen(false)} disabled={isImporting}>{t('common.cancel')}</Button>
          <Button onClick={handleImportPlaylist} variant="contained" disabled={isImporting || !importFile || !!importSummary?.created}>
            {isImporting ? <CircularProgress size={20} /> : t('playlist.import', 'Import')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Snackbar */}
      <Snackbar 
        open={snackbar.open} 
        autoHideDuration={6000} 
        onClose={() => setSnackbar(prev => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert onClose={() => setSnackbar(prev => ({ ...prev, open: false }))} severity={snackbar.severity}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
