import React from 'react';
import { Alert, Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';

export default function ArtistLookupPage() {
  const { t } = useTranslation();
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5" gutterBottom>
        {t('nav.artistLookup')}
      </Typography>
      <Alert severity="info">{t('native.artistLookupUnavailable')}</Alert>
    </Box>
  );
}
