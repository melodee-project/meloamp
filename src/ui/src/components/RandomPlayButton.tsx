/**
 * Start playback from a random selection of the catalog.
 *
 * The server filters candidates to playable, eligible Tracks, so an empty
 * answer means the library has nothing to play rather than an error. Both
 * presentations share one action: an icon button for the app bar and a
 * labelled button for the dashboard.
 */

import React, { useCallback, useState } from 'react';
import { Button, CircularProgress, IconButton, Snackbar, Tooltip } from '@mui/material';
import { Casino } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';

import { useRandomPlay, type RandomPlayOptions } from '../hooks/useRandomPlay';

interface RandomPlayButtonProps {
  variant?: 'icon' | 'button';
  /** Optional endpoint filter; the app bar uses the whole eligible catalog. */
  genre?: string;
}

export default function RandomPlayButton({ variant = 'icon', genre }: RandomPlayButtonProps) {
  const { t } = useTranslation();
  const { playRandom, loading } = useRandomPlay();
  const [message, setMessage] = useState<string | null>(null);

  const handleClick = useCallback(async () => {
    const options: RandomPlayOptions | undefined = genre ? { genre } : undefined;
    const result = await playRandom(options);
    switch (result.status) {
      case 'played':
        setMessage(t('random.started', { count: result.count }));
        break;
      case 'empty':
        setMessage(t('random.empty', 'No playable tracks in your library.'));
        break;
      case 'error':
        setMessage(result.message);
        break;
      default:
        break;
    }
  }, [genre, playRandom, t]);

  const label = t('random.play', 'Play random tracks');
  const content = loading ? <CircularProgress size={20} color="inherit" /> : <Casino />;

  return (
    <>
      {variant === 'button' ? (
        <Button
          variant="contained"
          startIcon={content}
          onClick={handleClick}
          disabled={loading}
          aria-label={label}
        >
          {label}
        </Button>
      ) : (
        <Tooltip title={t('random.tooltip', 'Play random tracks from your library')}>
          <span>
            <IconButton color="inherit" onClick={handleClick} disabled={loading} aria-label={label}>
              {content}
            </IconButton>
          </span>
        </Tooltip>
      )}
      <Snackbar
        open={message !== null}
        autoHideDuration={4000}
        onClose={() => setMessage(null)}
        message={message ?? ''}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
    </>
  );
}
