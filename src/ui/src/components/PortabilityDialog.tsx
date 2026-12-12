/**
 * Portable listener-state workflow: export, import preview → confirm → apply,
 * and unresolved legacy-reference reconciliation.
 *
 * The dialog is intentionally self-contained and only touches the network once
 * it is opened (and, for the unresolved queue, once that tab is selected), so
 * rendering the Settings page stays offline.
 */

import React, { useEffect, useRef, useState } from 'react';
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
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';

import { melodeeApi, newIdempotencyKey } from '../melodee/api';
import { getErrorMessage } from '../utils/errors';
import type {
  WireImportApplyResponse,
  WireImportPreviewResponse,
  WireTrack,
  WireUnresolvedReference,
  WireUserStateDocument,
} from '../melodee/wire';

type TabKey = 'export' | 'import' | 'unresolved';

/** Above this plan size, queue the durable background job instead of batching. */
const APPLY_JOB_THRESHOLD = 1000;

function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file.'));
    reader.readAsText(file);
  });
}

function downloadJson(name: string, value: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Accept either the export wrapper (`{document, digest}`) or a bare document. */
function portableDocument(value: unknown): WireUserStateDocument | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const candidate = (record.document && typeof record.document === 'object'
    ? record.document
    : record) as Record<string, unknown>;
  if (candidate.schema !== 'melodee-user-state/1') return null;
  if (!candidate.source || typeof candidate.source !== 'object') return null;
  return candidate as unknown as WireUserStateDocument;
}

function countOf(list: unknown[] | undefined): number {
  return Array.isArray(list) ? list.length : 0;
}

interface PortabilityDialogProps {
  open: boolean;
  onClose: () => void;
}

export default function PortabilityDialog({ open, onClose }: PortabilityDialogProps) {
  const { t, i18n } = useTranslation();
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<TabKey>('export');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [exported, setExported] = useState<{ favorites: number; ratings: number; playlists: number } | null>(null);
  const [document, setDocument] = useState<WireUserStateDocument | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [importKey, setImportKey] = useState('');
  const [preview, setPreview] = useState<WireImportPreviewResponse | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [confirmApply, setConfirmApply] = useState(false);
  const [applied, setApplied] = useState<WireImportApplyResponse | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);

  const [unresolved, setUnresolved] = useState<WireUnresolvedReference[]>([]);
  const [unresolvedLoaded, setUnresolvedLoaded] = useState(false);
  const [unresolvedLoading, setUnresolvedLoading] = useState(false);
  const [searchTerms, setSearchTerms] = useState<Record<string, string>>({});
  const [searchResults, setSearchResults] = useState<Record<string, WireTrack[]>>({});
  const [selectedTracks, setSelectedTracks] = useState<Record<string, string>>({});
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const loadUnresolved = async () => {
    setUnresolvedLoading(true);
    setError(null);
    try {
      const result = await melodeeApi.userStateUnresolved({ limit: 100 });
      setUnresolved(result.items);
      setUnresolvedLoaded(true);
    } catch (cause) {
      setError(getErrorMessage(cause, t('portability.loadUnresolvedError')));
    } finally {
      setUnresolvedLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    if (tab === 'unresolved' && !unresolvedLoaded && !unresolvedLoading) {
      void loadUnresolved();
    }
    // `loadUnresolved` is stable enough for this one-shot tab load; rerunning on
    // every render would refetch the queue as the user types.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab, unresolvedLoaded]);

  const exportState = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const state = await melodeeApi.userStateExport();
      downloadJson('melodee-user-state.json', state.document);
      setExported({
        favorites: countOf(state.document.favorites),
        ratings: countOf(state.document.ratings),
        playlists: countOf(state.document.playlists),
      });
      setNotice(t('portability.exported'));
    } catch (cause) {
      setError(getErrorMessage(cause, t('portability.exportError')));
    } finally {
      setBusy(false);
    }
  };

  const chooseFile = async (file: File | undefined) => {
    setError(null);
    setNotice(null);
    setPreview(null);
    setApplied(null);
    setJobId(null);
    setImportKey(newIdempotencyKey());
    if (!file) {
      setDocument(null);
      setFileName(null);
      return;
    }
    try {
      const text = await readFileText(file);
      const parsed: unknown = JSON.parse(text);
      const state = portableDocument(parsed);
      if (!state) {
        setDocument(null);
        setFileName(file.name);
        setError(t('portability.invalidFile'));
        return;
      }
      setDocument(state);
      setFileName(file.name);
    } catch {
      setDocument(null);
      setFileName(file.name);
      setError(t('portability.invalidFile'));
    }
  };

  const previewImport = async () => {
    if (!document) return;
    setPreviewing(true);
    setError(null);
    setNotice(null);
    setApplied(null);
    setJobId(null);
    try {
      const result = await melodeeApi.previewUserStateImport({ document, idempotencyKey: importKey });
      setPreview(result);
    } catch (cause) {
      setError(getErrorMessage(cause, t('portability.previewError')));
    } finally {
      setPreviewing(false);
    }
  };

  const applyImport = async () => {
    if (!preview) return;
    setConfirmApply(false);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (preview.plan.itemCount > APPLY_JOB_THRESHOLD) {
        const queued = await melodeeApi.enqueueUserStateImportJob(preview.plan.id);
        setJobId(queued.jobId);
        setNotice(t('portability.queued', { jobId: queued.jobId }));
        return;
      }
      let result = await melodeeApi.applyUserStateImport(preview.plan.id, {
        planRevision: preview.plan.planRevision,
        limit: 1000,
      });
      // The apply endpoint is bounded and resumable; drain a reasonable number
      // of batches in place and let the user resume if the plan is huge.
      let batches = 0;
      while (result.remaining > 0 && batches < 10) {
        batches += 1;
        result = await melodeeApi.applyUserStateImport(preview.plan.id, {
          planRevision: result.planRevision,
          limit: 1000,
        });
      }
      setApplied(result);
      setNotice(result.remaining > 0
        ? t('portability.appliedRemaining', { remaining: result.remaining })
        : t('portability.applied', { count: result.appliedTotal }));
    } catch (cause) {
      setError(getErrorMessage(cause, t('portability.applyError')));
    } finally {
      setBusy(false);
    }
  };

  const search = async (entry: WireUnresolvedReference) => {
    const term = (searchTerms[entry.id] ?? entry.hints ?? entry.legacyRef).trim();
    if (!term) return;
    setError(null);
    try {
      const result = await melodeeApi.search(term, 'tracks', { limit: 10 });
      setSearchResults((previous) => ({ ...previous, [entry.id]: result.tracks }));
    } catch (cause) {
      setError(getErrorMessage(cause, t('portability.searchError')));
    }
  };

  const resolve = async (entry: WireUnresolvedReference) => {
    const trackId = selectedTracks[entry.id];
    if (!trackId) return;
    setResolvingId(entry.id);
    setError(null);
    try {
      await melodeeApi.resolveUserStateUnresolved(entry.id, trackId);
      setUnresolved((previous) => previous.filter((item) => item.id !== entry.id));
      setNotice(t('portability.resolved'));
    } catch (cause) {
      setError(getErrorMessage(cause, t('portability.resolveError')));
    } finally {
      setResolvingId(null);
    }
  };

  const counts = preview?.stats;
  const summaryRows: { key: string; value: number | string }[] = counts ? [
    { key: 'portability.matched', value: counts.total },
    { key: 'portability.added', value: counts.added },
    { key: 'portability.alreadyExisted', value: counts.alreadyExisted },
    { key: 'portability.conflicts', value: counts.conflicts },
    { key: 'portability.pending', value: counts.pending },
    { key: 'portability.unresolved', value: counts.unresolved },
    { key: 'portability.missingTracks', value: counts.missingTracks },
    { key: 'portability.missingArtists', value: counts.missingArtists },
    { key: 'portability.missingReleases', value: counts.missingReleases },
    { key: 'portability.foundPercent', value: `${Math.round(counts.foundPercent)}%` },
  ] : [];

  return (
    <>
      <Dialog open={open} onClose={() => !busy && onClose()} fullWidth maxWidth="md">
        <DialogTitle>{t('portability.title')}</DialogTitle>
        <DialogContent>
          <Tabs value={tab} onChange={(_, value: TabKey) => setTab(value)} sx={{ mb: 2 }}>
            <Tab value="export" label={t('portability.exportTab')} />
            <Tab value="import" label={t('portability.importTab')} />
            <Tab value="unresolved" label={t('portability.unresolvedTab')} />
          </Tabs>

          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          {notice && <Alert severity="info" sx={{ mb: 2 }}>{notice}</Alert>}

          {tab === 'export' && (
            <Box>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                {t('portability.exportHelp')}
              </Typography>
              <Button variant="contained" disabled={busy} onClick={() => void exportState()}>
                {t('portability.download')}
              </Button>
              {exported && (
                <Typography variant="body2" sx={{ mt: 2 }}>
                  {t('portability.exportSummary', {
                    favorites: exported.favorites,
                    ratings: exported.ratings,
                    playlists: exported.playlists,
                  })}
                </Typography>
              )}
            </Box>
          )}

          {tab === 'import' && (
            <Box>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                {t('portability.importHelp')}
              </Typography>
              <input
                ref={fileInput}
                data-testid="portability-file"
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(event) => void chooseFile(event.target.files?.[0])}
              />
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" disabled={busy} onClick={() => fileInput.current?.click()}>
                  {t('portability.chooseFile')}
                </Button>
                <Typography variant="body2" color="text.secondary">
                  {fileName ?? t('portability.noFile')}
                </Typography>
              </Box>
              {document && (
                <Box sx={{ mt: 2 }}>
                  <Button
                    variant="contained"
                    disabled={previewing || busy}
                    onClick={() => void previewImport()}
                  >
                    {t('portability.preview')}
                  </Button>
                  {previewing && <CircularProgress size={20} sx={{ ml: 1 }} />}
                </Box>
              )}

              {preview && (
                <Box sx={{ mt: 2 }}>
                  <Typography variant="h6">{t('portability.previewTitle')}</Typography>
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, my: 1 }}>
                    {summaryRows.map((row) => (
                      <Box key={row.key} sx={{ minWidth: 120 }}>
                        <Typography variant="caption" color="text.secondary">{t(row.key)}</Typography>
                        <Typography variant="body1">{row.value}</Typography>
                      </Box>
                    ))}
                  </Box>
                  {preview.conflicts.length > 0 && (
                    <>
                      <Typography variant="subtitle2">{t('portability.conflicts')}</Typography>
                      <List dense>
                        {preview.conflicts.slice(0, 10).map((item) => (
                          <ListItem key={`conflict-${item.ordinal}`} disableGutters>
                            <ListItemText
                              primary={item.sourceRef ?? item.kind}
                              secondary={item.detail ?? item.decision}
                            />
                          </ListItem>
                        ))}
                      </List>
                    </>
                  )}
                  {preview.unresolved.length > 0 && (
                    <>
                      <Typography variant="subtitle2">{t('portability.unresolvedItems')}</Typography>
                      <List dense>
                        {preview.unresolved.slice(0, 10).map((item) => (
                          <ListItem key={`unresolved-${item.ordinal}`} disableGutters>
                            <ListItemText primary={item.sourceRef ?? item.kind} secondary={item.detail ?? undefined} />
                          </ListItem>
                        ))}
                      </List>
                    </>
                  )}
                  <Button
                    variant="contained"
                    color="warning"
                    disabled={busy || preview.plan.status === 'applied'}
                    onClick={() => setConfirmApply(true)}
                    sx={{ mt: 1 }}
                  >
                    {t('portability.apply')}
                  </Button>
                  {applied && (
                    <Typography variant="body2" sx={{ mt: 1 }}>
                      {t('portability.applied', { count: applied.appliedTotal })}
                    </Typography>
                  )}
                  {jobId && (
                    <Typography variant="body2" sx={{ mt: 1 }}>
                      {t('portability.queued', { jobId })}
                    </Typography>
                  )}
                </Box>
              )}
            </Box>
          )}

          {tab === 'unresolved' && (
            <Box>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                {t('portability.unresolvedHelp')}
              </Typography>
              <Button disabled={unresolvedLoading} onClick={() => void loadUnresolved()}>
                {t('portability.reload')}
              </Button>
              {unresolvedLoading && <CircularProgress size={20} sx={{ ml: 1 }} />}
              {!unresolvedLoading && unresolved.length === 0 && (
                <Typography color="text.secondary" sx={{ mt: 2 }}>
                  {t('portability.emptyUnresolved')}
                </Typography>
              )}
              <List>
                {unresolved.map((entry) => {
                  const results = searchResults[entry.id] ?? [];
                  const selected = selectedTracks[entry.id];
                  return (
                    <Box component="li" key={entry.id} sx={{ listStyle: 'none', py: 2 }}>
                      <Typography variant="subtitle2">{entry.legacyRef}</Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        {t('portability.firstSeen')}: {new Date(entry.firstSeenMillis).toLocaleDateString(i18n.language)}
                      </Typography>
                      {entry.hints && (
                        <Typography variant="body2" color="text.secondary">{entry.hints}</Typography>
                      )}
                      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mt: 1, flexWrap: 'wrap' }}>
                        <TextField
                          size="small"
                          label={t('portability.searchTrack')}
                          value={searchTerms[entry.id] ?? entry.hints ?? entry.legacyRef}
                          onChange={(event) => setSearchTerms((previous) => ({
                            ...previous,
                            [entry.id]: event.target.value,
                          }))}
                        />
                        <Button onClick={() => void search(entry)}>{t('portability.search')}</Button>
                        <Button
                          variant="contained"
                          disabled={!selected || resolvingId === entry.id}
                          onClick={() => void resolve(entry)}
                        >
                          {t('portability.resolve')}
                        </Button>
                      </Box>
                      {results.length > 0 && (
                        <List dense sx={{ mt: 1 }}>
                          {results.map((track) => (
                            <ListItem key={track.id} disableGutters>
                              <ListItemText
                                primary={track.title}
                                secondary={selected === track.id
                                  ? t('portability.selected', { title: track.title })
                                  : undefined}
                              />
                              <Button
                                size="small"
                                onClick={() => setSelectedTracks((previous) => ({
                                  ...previous,
                                  [entry.id]: track.id,
                                }))}
                              >
                                {t('portability.useTrack')}
                              </Button>
                            </ListItem>
                          ))}
                        </List>
                      )}
                      {results.length === 0 && searchResults[entry.id] && (
                        <Typography variant="caption" color="text.secondary">
                          {t('portability.noMatches')}
                        </Typography>
                      )}
                    </Box>
                  );
                })}
              </List>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={onClose}>{t('portability.close')}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={confirmApply} onClose={() => setConfirmApply(false)}>
        <DialogTitle>{t('portability.applyConfirmTitle')}</DialogTitle>
        <DialogContent>
          {t('portability.applyConfirmBody', {
            matched: preview?.stats.total ?? 0,
            conflicts: preview?.stats.conflicts ?? 0,
            unresolved: preview?.stats.unresolved ?? 0,
          })}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmApply(false)}>{t('common.cancel')}</Button>
          <Button color="warning" onClick={() => void applyImport()}>
            {t('portability.applyConfirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
