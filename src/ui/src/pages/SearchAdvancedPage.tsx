import React, { useState } from 'react';
import { Alert, Box, Button, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import CursorSongList from '../components/CursorSongList';
import { melodeeApi } from '../melodee/api';
import { songFromCatalog } from '../melodee/catalogView';
import { getErrorMessage } from '../utils/errors';

export default function SearchAdvancedPage() {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState<{ query: string; attempt: number } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const validate = async () => {
    setValidating(true);
    try {
      const result = await melodeeApi.mqlValidate(query);
      setFeedback(
        result.valid ? t('native.queryValid') : result.errors.map((error) => error.message).join(' '),
      );
    } catch (cause) {
      setFeedback(getErrorMessage(cause, t('common.error')));
    } finally {
      setValidating(false);
    }
  };
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5" gutterBottom>
        {t('searchAdvanced.title')}
      </Typography>
      <Typography sx={{ mb: 2 }} color="text.secondary">
        {t('native.mqlHelp')}
      </Typography>
      <TextField
        label={t('searchAdvanced.query')}
        multiline
        minRows={3}
        fullWidth
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <Box sx={{ display: 'flex', gap: 1, my: 2 }}>
        <Button disabled={!query.trim() || validating} onClick={validate}>
          {t('native.validateQuery')}
        </Button>
        <Button
          variant="contained"
          disabled={!query.trim()}
          onClick={() => setSubmitted({ query, attempt: (submitted?.attempt ?? 0) + 1 })}
        >
          {t('searchAdvanced.execute')}
        </Button>
      </Box>
      {feedback && <Alert severity="info">{feedback}</Alert>}
      {submitted && (
        <CursorSongList
          key={submitted.attempt}
          emptyMessage={t('native.noMatches')}
          load={async (params, signal) => {
            const page = await melodeeApi.mqlExecute(submitted.query, params, signal);
            return {
              items: page.items.map((track) => songFromCatalog(track)),
              nextCursor: page.nextCursor ?? null,
            };
          }}
        />
      )}
    </Box>
  );
}
