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
  MenuItem,
  TextField,
  Typography,
} from '@mui/material';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApiEffect } from '../hooks/useApiEffect';
import { melodeeApi } from '../melodee/api';
import { getServerBaseUrl } from '../melodee/server';
import type { WireShareCreated, WireShareSummary } from '../melodee/wire';
import ErrorState from '../components/ErrorState';
import { getErrorMessage } from '../utils/errors';

type Mutation = { (): Promise<void> };

export default function SharesPage() {
  const { t } = useTranslation();
  const [shares, setShares] = useState<WireShareSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState(false);
  const [kind, setKind] = useState<'playlist' | 'release' | 'track'>('release');
  const [target, setTarget] = useState('');
  const [days, setDays] = useState(30);
  const [created, setCreated] = useState<WireShareCreated | null>(null);
  useApiEffect(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const result = await melodeeApi.shares(100, signal);
        if (!signal.aborted) setShares(result.items);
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
  const link =
    created && getServerBaseUrl()
      ? new URL(`/api/v1/public/shares/${encodeURIComponent(created.token)}`, getServerBaseUrl()!).href
      : '';
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5">{t('nav.shares')}</Typography>
      <Button disabled={busy} onClick={() => setDialog(true)}>
        {t('common.create')}
      </Button>
      {error && <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} fullPage={false} />}
      {created && (
        <Alert severity="success" sx={{ my: 2 }}>
          {t('native.shareTokenOnce')}
          <TextField
            fullWidth
            label={t('native.shareLink')}
            value={link}
            slotProps={{ input: { readOnly: true } }}
          />
          <Button component={Link} to={`/shares/public/${encodeURIComponent(created.token)}`}>
            {t('native.openShare')}
          </Button>
          <Button
            disabled={!link}
            onClick={() =>
              action(async () => {
                await navigator.clipboard.writeText(link);
              })
            }
          >
            {t('native.copyLink')}
          </Button>
        </Alert>
      )}
      {loading ? (
        <CircularProgress />
      ) : (
        <List>
          {shares.map((share) => (
            <ListItem key={share.id}>
              <ListItemText
                primary={share.title ?? share.targetId}
                secondary={t('native.shareSummary', {
                  kind: t(`native.${share.targetKind}`),
                  date: new Date(share.expiresAtMillis).toLocaleDateString(),
                  count: share.useCount,
                })}
              />
              {share.revoked ? (
                <Typography>{t('native.revoked')}</Typography>
              ) : (
                <Button
                  disabled={busy}
                  onClick={() =>
                    action(async () => {
                      await melodeeApi.revokeShare(share.id);
                      if (created?.id === share.id) setCreated(null);
                      setAttempt(attempt + 1);
                    })
                  }
                >
                  {t('native.revoke')}
                </Button>
              )}
            </ListItem>
          ))}
        </List>
      )}
      <Dialog open={dialog} onClose={() => !busy && setDialog(false)}>
        <DialogTitle>{t('nav.shares')}</DialogTitle>
        <DialogContent>
          <TextField
            select
            fullWidth
            label={t('native.contentType')}
            value={kind}
            onChange={(event) => setKind(event.target.value as typeof kind)}
            margin="dense"
          >
            {['release', 'track', 'playlist'].map((value) => (
              <MenuItem key={value} value={value}>
                {t(`native.${value}`)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            fullWidth
            label={t('native.targetId')}
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            margin="dense"
          />
          <TextField
            type="number"
            label={t('native.expiresInDays')}
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            margin="dense"
          />
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setDialog(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={busy || !target.trim() || !Number.isInteger(days) || days < 1 || days > 365}
            onClick={() =>
              action(async () => {
                const result = await melodeeApi.createShare({
                  targetKind: kind,
                  targetId: target.trim(),
                  expiresInDays: days,
                });
                setCreated(result);
                setDialog(false);
                setTarget('');
                setAttempt(attempt + 1);
              })
            }
          >
            {t('common.create')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
