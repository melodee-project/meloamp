/**
 * The Melodee sign-in and server-setup gate.
 *
 * Nothing behind it renders until a Melodee server is configured and a device
 * credential exists, so no page fires a request that would only fail with 401.
 * The flow is the OAuth 2.0 Device Authorization Grant: this window shows a
 * short code, the user types it into the server on any other device, and the
 * credential arrives here. MeloAmp never sees or handles a password.
 */

import React from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Container,
  Link,
  Paper,
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  clearSession,
  getChallenge,
  getLastOutcome,
  isAuthenticated,
  onSessionChanged,
  requireSignIn,
  resumeSignIn,
} from '../melodee/session';
import {
  configureServer,
  getServerBaseUrl,
  looksLikeServerUrl,
  onServerChanged,
  probeServer,
} from '../melodee/server';
import { initMelodee } from '../melodee';
import ServerConnectionError, { type ServerConnectionFailure } from './ServerConnectionError';

type Stage = 'server' | 'signing-in' | 'ready';

/** Everything the gate needs from the session store, read in one snapshot. */
function readSessionState() {
  return { authenticated: isAuthenticated(), challenge: getChallenge(), outcome: getLastOutcome() };
}

interface MelodeeGateProps {
  children: React.ReactNode;
}

export default function MelodeeGate({ children }: MelodeeGateProps) {
  const { t } = useTranslation();
  const [serverUrl, setUrl] = React.useState(getServerBaseUrl() ?? '');
  const [stage, setStage] = React.useState<Stage>(() => (isAuthenticated() ? 'ready' : serverUrl ? 'signing-in' : 'server'));
  const [failure, setFailure] = React.useState<ServerConnectionFailure | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  // The challenge lives in component state, not read during render: when
  // `requireSignIn()` obtains a code it notifies subscribers, and the stage may
  // well not change (`signing-in` → `signing-in`), so a render-time read would
  // never be re-run and the code would never appear.
  const [session, setSession] = React.useState(readSessionState);

  React.useEffect(() => {
    initMelodee();
    return onServerChanged(() => {
      const nextUrl = getServerBaseUrl() ?? '';
      setUrl(nextUrl);
      if (nextUrl) return;
      // The server was forgotten (a sign-out): nothing behind the gate renders
      // without one, and no sign-in may start against the address just left.
      setStage('server');
      setFailure(null);
      setError(null);
    });
  }, []);

  const syncSession = React.useCallback(() => {
    const next = readSessionState();
    setSession(next);
    if (next.authenticated) {
      setStage('ready');
      return;
    }
    // No credential means no application: a sign-out, an expired grant or a
    // server that refused the bearer all land here. Keep the code if one is
    // held, otherwise ask for a new one so the step is actionable.
    if (getServerBaseUrl()) {
      setStage('signing-in');
      if (!next.challenge) void requireSignIn().catch((cause: Error) => setError(cause.message));
    } else {
      setStage('server');
    }
  }, []);

  // The session store is the single source of truth for "am I signed in", and
  // for whether a sign-in code is held.
  React.useEffect(
    () =>
      onSessionChanged(() => {
        const next = readSessionState();
        const outcome = next.outcome;
        if (outcome && outcome.status === 'error') setError(outcome.message);
        syncSession();
      }),
    [syncSession],
  );

  // First run with a stored server: verify it answers, then resume or start the
  // device flow. A stored credential is handed to the relay by initMelodee().
  //
  // A failed probe never evicts a signed-in app. Losing the network for one
  // request is not the same as losing the credential, and dropping the user back
  // to the gate would destroy the page they were working on; the API layer
  // handles real credential loss (a refused bearer) via the session store.
  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      const target = getServerBaseUrl();
      if (!target) {
        if (!cancelled && !isAuthenticated()) setStage('server');
        return;
      }
      const probe = await probeServer();
      if (cancelled) return;
      // The probe takes a round trip, so the selection can move underneath it.
      // A forgotten server means its answer — and the device grant it would
      // start — describes a server the user has just signed out of.
      const current = getServerBaseUrl();
      if (!current) {
        setStage('server');
        return;
      }
      if (current !== target) return;
      if (!probe.ok) {
        if (!isAuthenticated()) {
          setFailure({ reason: probe.reason, certificate: probe.certificate });
          setStage('server');
        }
        return;
      }
      setFailure(null);
      setError(null);
      resumeSignIn();
      const pending = await requireSignIn();
      if (cancelled) return;
      syncSession();
      setStage(pending ? 'signing-in' : 'ready');
    })();
    return () => {
      cancelled = true;
    };
    // `syncSession` is stable; re-probing because the translator changed would
    // be wrong, so this runs once on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Point the relay at `serverUrl` and move on to sign-in.
   *
   * `allowUntrustedCertificate` is only passed for an explicit trust decision;
   * omitting it keeps whatever decision already applies to this address.
   */
  const connect = async (allowUntrustedCertificate?: boolean) => {
    setBusy(true);
    setFailure(null);
    setError(null);
    const probe = await configureServer(serverUrl, { allowUntrustedCertificate });
    setBusy(false);
    if (!probe.ok) {
      setFailure({ reason: probe.reason, certificate: probe.certificate });
      return;
    }
    try {
      const pending = await requireSignIn();
      syncSession();
      setStage(pending ? 'signing-in' : 'ready');
    } catch (cause) {
      setError((cause as Error).message);
    }
  };

  const retry = () => {
    setError(null);
    clearSession();
    void requireSignIn()
      .then(() => syncSession(), (cause: Error) => setError(cause.message));
  };

  if (stage === 'ready') return <>{children}</>;

  const activeStep = stage === 'server' ? 0 : 1;

  return (
    <Container maxWidth="sm" sx={{ py: 6 }}>
      <Typography variant="h4" gutterBottom>
        {t('melodee.setupTitle')}
      </Typography>
      <Stepper activeStep={activeStep} alternativeLabel sx={{ mb: 4 }}>
        <Step>
          <StepLabel>{t('melodee.step.server')}</StepLabel>
        </Step>
        <Step>
          <StepLabel>{t('melodee.step.sign_in')}</StepLabel>
        </Step>
        <Step>
          <StepLabel>{t('melodee.step.ready')}</StepLabel>
        </Step>
      </Stepper>

      {failure && (
        <ServerConnectionError
          failure={failure}
          serverUrl={serverUrl.trim()}
          onTrust={failure.reason === 'certificate' ? () => void connect(true) : undefined}
          busy={busy}
        />
      )}

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {stage === 'server' && (
        <Paper elevation={2} sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>
            {t('melodee.serverTitle')}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {t('melodee.serverHint')}
          </Typography>
          <Box
            component="form"
            onSubmit={(event) => {
              event.preventDefault();
              void connect();
            }}
          >
            <TextField
              autoFocus
              fullWidth
              label={t('melodee.serverUrl')}
              placeholder="https://music.example.com"
              value={serverUrl}
              onChange={(event) => setUrl(event.target.value)}
              helperText={t('melodee.serverHelp')}
              error={serverUrl.length > 0 && !looksLikeServerUrl(serverUrl.trim().replace(/\/+$/, ''))}
              sx={{ mb: 2 }}
            />
            <Button type="submit" variant="contained" disabled={busy || !serverUrl.trim()}>
              {busy ? t('melodee.connecting') : t('melodee.connect')}
            </Button>
          </Box>
        </Paper>
      )}

      {stage === 'signing-in' && (
        <Paper elevation={2} sx={{ p: 3 }}>
          {session.challenge ? (
            <>
              <Typography variant="h6" gutterBottom>
                {t('melodee.signInTitle')}
              </Typography>
              <Typography variant="body2" color="text.secondary" gutterBottom>
                {t('melodee.signInHint', { server: getServerBaseUrl() ?? '' })}
              </Typography>
              <Typography
                variant="h2"
                align="center"
                sx={{ letterSpacing: '0.2em', fontFamily: 'monospace', my: 3, userSelect: 'all' }}
              >
                {session.challenge.userCode}
              </Typography>
              <Box sx={{ display: 'flex', justifyContent: 'center', mb: 2 }}>
                <Link href={session.challenge.verificationUri} target="_blank" rel="noreferrer noopener">
                  {session.challenge.verificationUri}
                </Link>
              </Box>
              <Typography variant="body2" align="center" color="text.secondary">
                {t('melodee.codeExpiresIn', {
                  seconds: Math.max(0, Math.round((session.challenge.expiresAtMillis - Date.now()) / 1000)),
                })}
              </Typography>
              {session.outcome && session.outcome.status !== 'approved' && (
                <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
                  <Button onClick={retry}>{t('melodee.retry')}</Button>
                </Box>
              )}
            </>
          ) : session.outcome && session.outcome.status !== 'approved' ? (
            // The attempt ended and no code is held any more (it expired, the
            // user denied it, or the server refused). Say so and offer a new
            // code; a spinner here would wait forever for nothing.
            <>
              <Typography variant="h6" gutterBottom>
                {t('melodee.signInTitle')}
              </Typography>
              <Alert severity="warning" sx={{ mb: 2 }}>
                {session.outcome.status === 'expired'
                  ? t('melodee.codeExpired')
                  : session.outcome.status === 'denied'
                    ? t('melodee.codeDenied')
                    : session.outcome.status === 'error'
                      ? session.outcome.message
                      : t('melodee.signInInterrupted')}
              </Alert>
              <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                <Button variant="contained" onClick={retry}>
                  {t('melodee.newCode')}
                </Button>
              </Box>
            </>
          ) : (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <CircularProgress size={20} />
              <Typography color="text.secondary">{t('melodee.startingSignIn')}</Typography>
            </Box>
          )}
        </Paper>
      )}
    </Container>
  );
}
