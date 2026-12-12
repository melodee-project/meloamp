/**
 * Smart Playlists: Melodee 1.2.0+ bounded dynamic definitions.
 *
 * A dynamic playlist is an MQL query plus an explicit `resultPolicy` that
 * bounds how many tracks evaluation may return and how they are ordered. The
 * management screen creates and edits definitions through
 * `/playlists/definitions`, previews an unsaved draft through
 * `/playlists/preview`, and activates/retires owned definitions through
 * `/playlists/{id}/active`. Legacy null-policy definitions are opened safely
 * and prompted to add a policy instead of failing evaluation.
 */

import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  InputLabel,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Select,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { useApiEffect } from '../hooks/useApiEffect';
import { melodeeApi, newIdempotencyKey } from '../melodee/api';
import {
  dynamicPlaylistCapabilitiesOf,
  DEFAULT_DYNAMIC_PLAYLIST_CAPABILITIES,
} from '../melodee/capabilities';
import { MelodeeApiError } from '../melodee/http';
import { readPlaylistDefinitions, readPlaylistTracks } from '../melodee/playlistTracks';
import type {
  WireCommunitySharing,
  WireDynamicPlaylistDefinition,
  WireDynamicPlaylistResultPolicy,
  WirePlaylistEvaluationPage,
} from '../melodee/wire';
import type { WireDynamicPlaylistCapabilities } from '../melodee/capabilities';
import { useQueueStore } from '../queueStore';
import { toQueueSong } from '../components/toQueueSong';
import { getErrorMessage } from '../utils/errors';

type Order = WireDynamicPlaylistResultPolicy['order'];

/** A void-returning mutation; a call signature keeps the i18n JSX scanner calm. */
type AsyncAction = { (): Promise<void> };

/** A stable draft that can be retried with the same idempotency key. */
interface Draft {
  title: string;
  query: string;
  order: Order;
  maxTracks: number;
  idempotencyKey: string;
}

function draftFor(
  definition: WireDynamicPlaylistDefinition | null,
  capabilities: WireDynamicPlaylistCapabilities,
): Draft {
  return {
    title: definition?.title ?? '',
    query: definition?.mqlQuery ?? '',
    order: definition?.resultPolicy?.order ?? capabilities.supportedOrders[0] ?? 'title_asc',
    maxTracks: definition?.resultPolicy?.maxTracks ?? Math.min(100, capabilities.maxTracks),
    idempotencyKey: newIdempotencyKey(),
  };
}

export default function SmartPlaylistsPage() {
  const { t } = useTranslation();
  const playNow = useQueueStore((state) => state.playNow);
  const [definitions, setDefinitions] = useState<WireDynamicPlaylistDefinition[]>([]);
  const [capabilities, setCapabilities] = useState<WireDynamicPlaylistCapabilities>(
    DEFAULT_DYNAMIC_PLAYLIST_CAPABILITIES,
  );
  const [sharing, setSharing] = useState<WireCommunitySharing | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<WireDynamicPlaylistDefinition | null>(null);
  const [draft, setDraft] = useState<Draft>(() => draftFor(null, DEFAULT_DYNAMIC_PLAYLIST_CAPABILITIES));
  const [dialog, setDialog] = useState(false);
  const [preview, setPreview] = useState<WirePlaylistEvaluationPage | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [policyTarget, setPolicyTarget] = useState<WireDynamicPlaylistDefinition | null>(null);

  useApiEffect(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const caps = await melodeeApi.capabilities().catch(() => null);
        if (signal.aborted) return;
        const dynamic = dynamicPlaylistCapabilitiesOf(caps);
        setCapabilities(dynamic);
        const items = await readPlaylistDefinitions(signal);
        if (signal.aborted) return;
        setDefinitions(items);
        // Community consent is additive; an older server or a failed read must
        // not blank the management screen.
        const consent = await melodeeApi.communitySharing(signal).catch(() => null);
        if (signal.aborted) return;
        setSharing(consent);
      } catch (cause) {
        if (!signal.aborted) setError(getErrorMessage(cause, t('smartPlaylists.loadError')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [attempt, t],
  );

  const run = async (action: AsyncAction, failureKey = 'smartPlaylists.saveError') => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (cause) {
      if (cause instanceof MelodeeApiError && cause.code === 'result_policy_required') {
        setError(t('smartPlaylists.policyRequired'));
      } else {
        setError(getErrorMessage(cause, t(failureKey)));
      }
    } finally {
      setBusy(false);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setDraft(draftFor(null, capabilities));
    setPreview(null);
    setDialog(true);
  };

  const openEdit = (definition: WireDynamicPlaylistDefinition) => {
    setEditing(definition);
    setDraft(draftFor(definition, capabilities));
    setPreview(null);
    setPolicyTarget(null);
    setDialog(true);
  };

  const openPolicyEditor = (definition: WireDynamicPlaylistDefinition) => {
    if (!definition.permissions.canEdit) {
      setNotice(t('smartPlaylists.ownerOnlyPolicy'));
      return;
    }
    openEdit(definition);
    setNotice(t('smartPlaylists.policyRequired'));
  };

  const validDraft = draft.title.trim().length > 0
    && draft.query.trim().length > 0
    && draft.maxTracks >= 1
    && draft.maxTracks <= capabilities.maxTracks
    && capabilities.supportedOrders.includes(draft.order);

  const save = () => run(async () => {
    const resultPolicy: WireDynamicPlaylistResultPolicy = {
      order: draft.order,
      maxTracks: Math.min(capabilities.maxTracks, Math.max(1, draft.maxTracks)),
    };
    if (editing) {
      // A definition is the dynamic view of the playlist row, so metadata and
      // the result policy are updated through `PUT /playlists/{id}`.
      await melodeeApi.updatePlaylist(editing.id, editing.revision, {
        title: draft.title.trim(),
        mqlQuery: draft.query,
        resultPolicy,
        description: editing.description ?? null,
        visibility: editing.visibility,
      });
    } else {
      await melodeeApi.createDynamicPlaylist(
        {
          title: draft.title.trim(),
          mqlQuery: draft.query,
          resultPolicy,
          visibility: 'private',
          isActive: true,
        },
        draft.idempotencyKey,
      );
    }
    setDialog(false);
    setPreview(null);
    setAttempt(attempt + 1);
  });

  const runPreview = async () => {
    setPreviewing(true);
    setError(null);
    try {
      const result = await melodeeApi.previewDynamicPlaylist({
        title: draft.title.trim() || t('smartPlaylists.previewTitle'),
        mqlQuery: draft.query,
        resultPolicy: {
          order: draft.order,
          maxTracks: Math.min(capabilities.maxTracks, Math.max(1, draft.maxTracks)),
        },
        mode: 'explicit',
        pageSize: Math.min(10, capabilities.maxPageSize),
      });
      setPreview(result);
    } catch (cause) {
      setError(getErrorMessage(cause, t('smartPlaylists.previewError')));
    } finally {
      setPreviewing(false);
    }
  };

  const play = (definition: WireDynamicPlaylistDefinition) =>
    run(async () => {
      try {
        const playback = await readPlaylistTracks(definition.id);
        if (playback.resultPolicyRequired) {
          setPolicyTarget(definition);
          setError(t('smartPlaylists.policyRequired'));
          return;
        }
        if (playback.songs.length === 0) {
          setNotice(t('smartPlaylists.noTracks'));
          return;
        }
        playNow(playback.songs.map(toQueueSong));
      } catch (cause) {
        if (cause instanceof MelodeeApiError && cause.code === 'result_policy_required') {
          setPolicyTarget(definition);
          setError(t('smartPlaylists.policyRequired'));
          return;
        }
        throw cause;
      }
    }, 'smartPlaylists.playError');

  const toggleActive = (definition: WireDynamicPlaylistDefinition) =>
    run(async () => {
      await melodeeApi.setDynamicPlaylistActive(definition.id, {
        revision: definition.revision,
        isActive: !definition.isActive,
      });
      setAttempt(attempt + 1);
    });

  const remove = (definition: WireDynamicPlaylistDefinition) =>
    run(async () => {
      await melodeeApi.deletePlaylist(definition.id, definition.revision);
      setAttempt(attempt + 1);
    });

  const toggleSharing = async (next: boolean) => {
    if (!sharing || sharingBusy) return;
    setSharingBusy(true);
    setError(null);
    try {
      const updated = await melodeeApi.setCommunitySharing({
        shareRatingsWithCommunity: next,
        revision: sharing.revision,
      });
      setSharing(updated);
    } catch (cause) {
      setError(getErrorMessage(cause, t('smartPlaylists.communitySharingError')));
      const fresh = await melodeeApi.communitySharing().catch(() => null);
      if (fresh) setSharing(fresh);
    } finally {
      setSharingBusy(false);
    }
  };

  const orderLabel = (order: Order) =>
    t(`smartPlaylists.orders.${order}`, order);

  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5">{t('nav.smartPlaylists')}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {t('smartPlaylists.intro')}
      </Typography>
      <Button variant="contained" disabled={busy} onClick={openCreate}>
        {t('common.create')}
      </Button>

      {error && (
        <Alert
          severity="error"
          sx={{ my: 2 }}
          action={policyTarget ? (
            <Button color="inherit" size="small" onClick={() => openPolicyEditor(policyTarget)}>
              {t('smartPlaylists.setPolicy')}
            </Button>
          ) : undefined}
        >
          {error}
        </Alert>
      )}
      {notice && <Alert severity="info" sx={{ my: 2 }}>{notice}</Alert>}

      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
          <CircularProgress />
        </Box>
      ) : definitions.length === 0 && !error ? (
        <Typography color="text.secondary" sx={{ mt: 2 }}>{t('smartPlaylists.empty')}</Typography>
      ) : (
        <List>
          {definitions.map((definition) => {
            const policy = definition.resultPolicy;
            const secondary = [
              definition.mqlQuery ?? '',
              policy
                ? t('smartPlaylists.policySummary', { order: orderLabel(policy.order), maxTracks: policy.maxTracks })
                : t('smartPlaylists.noPolicy'),
              definition.managementScope === 'catalog'
                ? t('smartPlaylists.catalogScope')
                : t('smartPlaylists.personalScope'),
            ].filter(Boolean).join(' · ');
            return (
              <ListItem key={definition.id} divider>
                <ListItemText
                  primary={(
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                      <Link to={`/playlists/${definition.id}`}>{definition.title}</Link>
                      <Chip
                        size="small"
                        color={definition.isActive ? 'success' : 'default'}
                        label={definition.isActive
                          ? t('smartPlaylists.active')
                          : t('smartPlaylists.inactive')}
                      />
                      {!policy && (
                        <Chip
                          size="small"
                          color="warning"
                          label={t('smartPlaylists.noPolicy')}
                        />
                      )}
                    </Box>
                  )}
                  secondary={secondary}
                />
                <Button disabled={busy} onClick={() => play(definition)}>
                  {t('common.play')}
                </Button>
                {!policy && (
                  <Button disabled={busy} onClick={() => openPolicyEditor(definition)}>
                    {t('smartPlaylists.setPolicy')}
                  </Button>
                )}
                {definition.permissions.canEdit && (
                  <Button disabled={busy} onClick={() => openEdit(definition)}>
                    {t('common.edit')}
                  </Button>
                )}
                {definition.permissions.canActivate && (
                  <Button disabled={busy} onClick={() => toggleActive(definition)}>
                    {definition.isActive
                      ? t('smartPlaylists.retire')
                      : t('smartPlaylists.activate')}
                  </Button>
                )}
                {definition.permissions.canDelete && (
                  <Button disabled={busy} onClick={() => remove(definition)}>
                    {t('common.delete')}
                  </Button>
                )}
              </ListItem>
            );
          })}
        </List>
      )}

      <Divider sx={{ my: 3 }} />
      <Typography variant="h6" gutterBottom>
        {t('smartPlaylists.communitySharing')}
      </Typography>
      <FormControlLabel
        control={(
          <Switch
            checked={sharing?.shareRatingsWithCommunity ?? false}
            disabled={!sharing || sharingBusy}
            onChange={(_, checked) => void toggleSharing(checked)}
          />
        )}
        label={t('smartPlaylists.communitySharingLabel')}
      />
      <Typography variant="body2" color="text.secondary">
        {t('smartPlaylists.communitySharingHelp')}
      </Typography>

      <Dialog open={dialog} onClose={() => !busy && setDialog(false)} fullWidth maxWidth="sm">
        <DialogTitle>
          {editing ? t('common.edit') : t('common.create')}
        </DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            margin="dense"
            label={t('playlist.playlistName')}
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          />
          <TextField
            fullWidth
            multiline
            minRows={3}
            margin="dense"
            label={t('searchAdvanced.query')}
            value={draft.query}
            onChange={(event) => setDraft({ ...draft, query: event.target.value })}
          />
          <FormControl fullWidth margin="dense">
            <InputLabel id="smart-playlist-order">{t('smartPlaylists.order')}</InputLabel>
            <Select
              labelId="smart-playlist-order"
              label={t('smartPlaylists.order')}
              value={draft.order}
              onChange={(event) => setDraft({ ...draft, order: event.target.value as Order })}
            >
              {capabilities.supportedOrders.map((order) => (
                <MenuItem key={order} value={order}>{orderLabel(order)}</MenuItem>
              ))}
            </Select>
          </FormControl>
          <TextField
            fullWidth
            margin="dense"
            type="number"
            label={t('smartPlaylists.maxTracks')}
            value={draft.maxTracks}
            slotProps={{ htmlInput: { min: 1, max: capabilities.maxTracks } }}
            helperText={t('smartPlaylists.maxTracksRange', { max: capabilities.maxTracks })}
            onChange={(event) => setDraft({ ...draft, maxTracks: Number(event.target.value) })}
          />
          <Alert severity="info" sx={{ mt: 1 }}>{t('native.mqlHelp')}</Alert>
          <Box sx={{ mt: 2 }}>
            <Button
              disabled={previewing || !draft.query.trim()}
              onClick={() => void runPreview()}
            >
              {t('smartPlaylists.preview')}
            </Button>
            {previewing && <CircularProgress size={20} sx={{ ml: 1 }} />}
            {preview && (
              <Box sx={{ mt: 1 }}>
                <Typography variant="body2">
                  {t('smartPlaylists.previewResult', { count: preview.resultCount })}
                </Typography>
                {preview.hasMoreMatches && (
                  <Typography variant="body2" color="text.secondary">
                    {t('smartPlaylists.previewMore')}
                  </Typography>
                )}
                {preview.items.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    {t('smartPlaylists.previewEmpty')}
                  </Typography>
                ) : (
                  <List dense>
                    {preview.items.slice(0, 5).map((item) => (
                      <ListItem key={item.occurrenceId} disableGutters>
                        <ListItemText primary={item.title} />
                      </ListItem>
                    ))}
                  </List>
                )}
              </Box>
            )}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setDialog(false)}>
            {t('common.cancel')}
          </Button>
          <Button disabled={busy || !validDraft} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
