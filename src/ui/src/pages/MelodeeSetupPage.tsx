/**
 * Melodee connection settings.
 *
 * The server address and the device credential are the two facts that decide
 * what MeloAmp can play. Pointing at a different server signs the old credential
 * out — it belongs to the other server — and starts a fresh device sign-in.
 */

import React from 'react';
import { Alert, Box, Button, Chip, Divider, Paper, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  clearSession,
  getExpiresAtMillis,
  getGrantedScopes,
  isAuthenticated,
  onSessionChanged,
  requireSignIn,
} from '../melodee/session';
import {
  configureServer,
  getServerBaseUrl,
  looksLikeServerUrl,
  onServerChanged,
  probeServer,
} from '../melodee/server';
import type { WireCapabilities } from '../melodee/wire';

export default function MelodeeSetupPage() {
  const { t } = useTranslation();
  const [serverUrl, setUrl] = React.useState(getServerBaseUrl() ?? '');
  const [signedIn, setSignedIn] = React.useState(isAuthenticated());
  const [capabilities, setCapabilities] = React.useState<WireCapabilities | null>(null);
  const [notice, setNotice] = React.useState<{ severity: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    const unsubscribeSession = onSessionChanged(() => setSignedIn(isAuthenticated()));
    const unsubscribeServer = onServerChanged(() => setUrl(getServerBaseUrl() ?? ''));
    void probeServer().then((probe) => setCapabilities(probe.ok ? probe.capabilities : null));
    return () => {
      unsubscribeSession();
      unsubscribeServer();
    };
  }, []);

  const expiresAt = getExpiresAtMillis();
  const scopes = getGrantedScopes();

  const save = async () => {
    setBusy(true);
    setNotice(null);
    const candidate = serverUrl.trim().replace(/\/+$/, '');
    if (!looksLikeServerUrl(candidate)) {
      setNotice({ severity: 'error', text: t('melodee.invalidServerUrl') });
      setBusy(false);
      return;
    }
    const changed = `${candidate}/` !== getServerBaseUrl();
    const probe = await configureServer(candidate);
    if (!probe.ok) {
      setNotice({ severity: 'error', text: t('melodee.serverUnreachable', { url: candidate }) });
      setBusy(false);
      return;
    }
    setCapabilities(probe.capabilities);
    if (changed) {
      // The credential belongs to the server we just left.
      clearSession();
      try {
        await requireSignIn();
        setNotice({ severity: 'info', text: t('melodee.signInTitle') });
      } catch (error) {
        setNotice({ severity: 'error', text: (error as Error).message });
      }
    } else {
      setNotice({ severity: 'success', text: t('melodee.signedIn') });
    }
    setBusy(false);
  };

  const signInAgain = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await requireSignIn();
      setNotice({ severity: 'info', text: t('melodee.signInTitle') });
    } catch (error) {
      setNotice({ severity: 'error', text: (error as Error).message });
    }
    setBusy(false);
  };

  return (
    <Box sx={{ p: 3, maxWidth: 720 }}>
      <Typography variant="h5" gutterBottom>
        {t('melodee.setupTitle')}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        {t('melodee.setupHint')}
      </Typography>

      {notice && (
        <Alert severity={notice.severity} sx={{ mb: 3 }}>
          {notice.text}
        </Alert>
      )}

      <Paper variant="outlined" sx={{ p: 2, mb: 3 }}>
        <Stack spacing={2}>
          <TextField
            label={t('melodee.serverUrl')}
            value={serverUrl}
            onChange={(event) => setUrl(event.target.value)}
            helperText={t('melodee.serverHelp')}
            fullWidth
          />
          <Box>
            <Button variant="contained" onClick={() => void save()} disabled={busy}>
              {busy ? t('melodee.connecting') : t('melodee.changeServer')}
            </Button>
          </Box>
          {capabilities && (
            <Typography variant="body2" color="text.secondary">
              Melodee API {capabilities.apiVersion}
              {capabilities.authentication?.deviceAuthorization?.supported === false && (
                <>{' · '}{t('melodee.deviceGrantUnsupported')}</>
              )}
            </Typography>
          )}
        </Stack>
      </Paper>

      <Divider sx={{ mb: 3 }} />

      <Stack spacing={1.5}>
        <Typography variant="h6">{t('melodee.account')}</Typography>
        <Box>
          <Chip
            size="small"
            color={signedIn ? 'success' : 'default'}
            label={signedIn ? t('melodee.signedInAs') : t('melodee.notSignedIn')}
          />
        </Box>
        {scopes.length > 0 && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {scopes.map((scope) => (
              <Chip key={scope} size="small" variant="outlined" label={scope} />
            ))}
          </Box>
        )}
        {signedIn && expiresAt && (
          <Typography variant="body2" color="text.secondary">
            {t('melodee.expiresAt')}: {new Date(expiresAt).toLocaleString()}
          </Typography>
        )}
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button onClick={() => void signInAgain()} disabled={busy}>
            {t('melodee.reconnect')}
          </Button>
          <Button
            color="warning"
            onClick={() => {
              clearSession();
              setNotice({ severity: 'info', text: t('melodee.notSignedIn') });
            }}
            disabled={!signedIn}
          >
            {t('melodee.signOut')}
          </Button>
        </Box>
      </Stack>
    </Box>
  );
}
