import React from 'react';
import { Alert, Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';

export default function PlaybackToolsPage() {
  const { t } = useTranslation();
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5" gutterBottom>
        {t('nav.playbackTools')}
      </Typography>
      <Alert severity="info">{t('native.playbackToolsUnavailable')}</Alert>
    </Box>
  );
}
