/**
 * Why a Melodee server could not be used, in the terms the user can act on.
 *
 * The three failures need different reactions: an unreachable address is a
 * typo or a stopped server, a non-Melodee answer is the wrong address, and an
 * untrusted certificate is a decision — the server answered, so the user can
 * inspect the certificate and, for their own server, trust it.
 */

import React from 'react';
import { Alert, AlertTitle, Box, Button, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { RelayCertificateInfo, ServerProbeFailure } from '../melodee/server';

export interface ServerConnectionFailure {
  reason: ServerProbeFailure;
  certificate?: RelayCertificateInfo;
}

interface ServerConnectionErrorProps {
  failure: ServerConnectionFailure;
  /** Address the user entered, shown in the messages. */
  serverUrl: string;
  /** Offered only for a certificate failure: accept this server's certificate. */
  onTrust?: () => void;
  /** Disables the trust action while a connection attempt is in flight. */
  busy?: boolean;
}

/** One row of the certificate facts; skipped when the server did not send it. */
function CertificateFact({ label, value, mono = false }: { label: string; value: string | null; mono?: boolean }) {
  if (!value) return null;
  return (
    <>
      <Typography component="dt" variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography
        component="dd"
        variant="caption"
        sx={{ m: 0, fontFamily: mono ? 'monospace' : undefined, wordBreak: 'break-all', userSelect: 'all' }}
      >
        {value}
      </Typography>
    </>
  );
}

export default function ServerConnectionError({ failure, serverUrl, onTrust, busy }: ServerConnectionErrorProps) {
  const { t } = useTranslation();

  if (failure.reason === 'certificate') {
    const certificate = failure.certificate;
    return (
      <Alert
        severity="warning"
        sx={{ mb: 3 }}
        action={
          onTrust ? (
            <Button color="inherit" size="small" onClick={onTrust} disabled={busy}>
              {t('melodee.trustCertificate')}
            </Button>
          ) : undefined
        }
      >
        <AlertTitle>{t('melodee.untrustedCertificateTitle')}</AlertTitle>
        <Typography variant="body2">{t('melodee.untrustedCertificateBody', { url: serverUrl })}</Typography>
        {certificate && (
          <Box
            component="dl"
            sx={{ mt: 1.5, mb: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 1.5, rowGap: 0.5 }}
          >
            <CertificateFact label={t('melodee.certificateSubject')} value={certificate.subject} />
            <CertificateFact label={t('melodee.certificateIssuer')} value={certificate.issuer} />
            {certificate.selfSigned && (
              <CertificateFact label={t('melodee.certificateKind')} value={t('melodee.certificateSelfSigned')} />
            )}
            <CertificateFact label={t('melodee.certificateValidTo')} value={certificate.validTo} />
            <CertificateFact label={t('melodee.certificateFingerprint')} value={certificate.fingerprintSha256} mono />
          </Box>
        )}
      </Alert>
    );
  }

  const message =
    failure.reason === 'invalid-url'
      ? t('melodee.invalidServerUrl')
      : failure.reason === 'not-melodee'
        ? t('melodee.notMelodee')
        : failure.reason === 'unsupported-api-version'
          ? t('melodee.unsupportedApi')
          : failure.reason === 'unauthorized'
            ? t('melodee.serverUnauthorized')
            : t('melodee.serverUnreachable', { url: serverUrl });

  return (
    <Alert severity="error" sx={{ mb: 3 }}>
      {message}
    </Alert>
  );
}
