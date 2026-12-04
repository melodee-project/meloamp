/**
 * Melodee connection settings.
 *
 * The server address and the device credential are the two facts that decide
 * what MeloAmp can play. Pointing at a different server signs the old credential
 * out — it belongs to the other server — and starts a fresh device sign-in.
 *
 * A self-hosted server may present a certificate that only its own machine
 * trusts. That is the one failure the user can resolve here: the certificate is
 * shown, and trusting it is an explicit, per-server decision.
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
  getStoredServerTrust,
  looksLikeServerUrl,
  onServerChanged,
  probeServer,
} from '../melodee/server';
import type { WireCapabilities } from '../melodee/wire';
import ServerConnectionError, { type ServerConnectionFailure } from '../components/ServerConnectionError';

export default function MelodeeSetupPage() {
  const { t } = useTranslation();
  const [serverUrl, setUrl] = React.useState(getServerBaseUrl() ?? '');
  const [signedIn, setSignedIn] = React.useState(isAuthenticated());
  const [trusted, setTrusted] = React.useState(getStoredServerTrust());
  const [capabilities, setCapabilities] = React.useState<WireCapabilities | null>(null);
  const [failure, setFailure] = React.useState<ServerConnectionFailure | null>(null);
  const [notice, setNotice] = React.useState<{ severity: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    const unsubscribeSession = onSessionChanged(() => setSignedIn(isAuthenticated()));
    const unsubscribeServer = onServerChanged(() => {
      setUrl(getServerBaseUrl() ?? '');
      setTrusted(getStoredServerTrust());
    });
    void probeServer().then((probe) => setCapabilities(probe.ok ? probe.capabilities : null));
    return () => {
      unsubscribeSession();
      unsubscribeServer();
    };
  }, []);

  const expiresAt = getExpiresAtMillis();
  const scopes = getGrantedScopes();

  /**
   * Point the relay at the address in the field.
   *
   * `allowUntrustedCertificate` is only passed for an explicit decision; leaving
   * it out keeps whatever decision already applies to this address.
   */
  const applyServer = async (allowUntrustedCertificate?: boolean) => {
    setBusy(true);
    setNotice(null);
    setFailure(null);
    const candidate = serverUrl.trim().replace(/\/+$/, '');
    if (!looksLikeServerUrl(candidate)) {
      setFailure({ reason: 'invalid-url' });
      setBusy(false);
      return;
    }
    const changed = `${candidate}/` !== getServerBaseUrl();
    const probe = await configureServer(candidate, { allowUntrustedCertificate });
    setTrusted(getStoredServerTrust());
    if (!probe.ok) {
      setFailure({ reason: probe.reason, certificate: probe.certificate });
      setBusy(false);
      return;
    }
    setCapabilities(probe.capabilities);
    if (changed) {
      // The credential belongs to the server we just left.
      clearSession();
    }
    if (!isAuthenticated()) {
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

      {failure && (
        <ServerConnectionError
          failure={failure}
          serverUrl={serverUrl.trim()}
          onTrust={failure.reason === 'certificate' ? () => void applyServer(true) : undefined}
          busy={busy}
        />
      )}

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
            <Button variant="contained" onClick={() => void applyServer()} disabled={busy}>
              {busy ? t('melodee.connecting') : t('melodee.changeServer')}
            </Button>
          </Box>
          {capabilities && (
            <Typography variant="body2" color="text.secondary">
              Melodee API {capabilities.apiVersion}
              {capabilities.authentication.includes('bearer') ? null : (
                <>{' · '}{t('melodee.deviceGrantUnsupported')}</>
              )}
            </Typography>
          )}
          {trusted && (
            <Alert
              severity="info"
              action={
                <Button color="inherit" size="small" onClick={() => void applyServer(false)} disabled={busy}>
                  {t('melodee.verifyCertificate')}
                </Button>
              }
            >
              {t('melodee.insecureConnection')}
            </Alert>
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
