/**
 * Favorite, rating, dislike and pin controls for catalog detail pages.
 *
 * Melodee 1.3.0 nests the caller's listener state in artist, release and track
 * details, so these controls start from that state and never issue a separate
 * listener-state read. Each mutation changes one independent fact and reports
 * its own failure instead of leaving the button silently out of sync.
 */

import React, { useState } from 'react';
import { Alert, IconButton, Rating, Stack, Tooltip } from '@mui/material';
import { Favorite, FavoriteBorder, PushPin, PushPinOutlined, ThumbDown, ThumbDownOffAlt } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';

import { melodeeApi } from '../melodee/api';
import type { WireListenerState } from '../melodee/wire';
import { getErrorMessage } from '../utils/errors';

export type ListenerStateTarget =
  | { kind: 'artist'; id: string }
  | { kind: 'release'; id: string }
  | { kind: 'track'; id: string };

type OperationResult = Promise<unknown>;

interface ListenerStateOperations {
  setFavorite: () => OperationResult;
  clearFavorite: () => OperationResult;
  setRating: (rating: number) => OperationResult;
  clearRating: () => OperationResult;
  setDislike: () => OperationResult;
  clearDislike: () => OperationResult;
  setPin: () => OperationResult;
  clearPin: () => OperationResult;
}

function operationsFor(target: ListenerStateTarget): ListenerStateOperations {
  switch (target.kind) {
    case 'artist':
      return {
        setFavorite: () => melodeeApi.addArtistFavorite(target.id),
        clearFavorite: () => melodeeApi.removeArtistFavorite(target.id),
        setRating: (rating) => melodeeApi.setArtistRating(target.id, rating),
        clearRating: () => melodeeApi.clearArtistRating(target.id),
        setDislike: () => melodeeApi.setArtistDislike(target.id),
        clearDislike: () => melodeeApi.clearArtistDislike(target.id),
        setPin: () => melodeeApi.setArtistPin(target.id),
        clearPin: () => melodeeApi.removeArtistPin(target.id),
      };
    case 'release':
      return {
        setFavorite: () => melodeeApi.addReleaseFavorite(target.id),
        clearFavorite: () => melodeeApi.removeReleaseFavorite(target.id),
        setRating: (rating) => melodeeApi.setReleaseRating(target.id, rating),
        clearRating: () => melodeeApi.clearReleaseRating(target.id),
        setDislike: () => melodeeApi.setReleaseDislike(target.id),
        clearDislike: () => melodeeApi.clearReleaseDislike(target.id),
        setPin: () => melodeeApi.setReleasePin(target.id),
        clearPin: () => melodeeApi.removeReleasePin(target.id),
      };
    case 'track':
      return {
        setFavorite: () => melodeeApi.addFavorite(target.id),
        clearFavorite: () => melodeeApi.removeFavorite(target.id),
        setRating: (rating) => melodeeApi.setRating(target.id, rating),
        clearRating: () => melodeeApi.clearRating(target.id),
        setDislike: () => melodeeApi.setDislike(target.id),
        clearDislike: () => melodeeApi.clearDislike(target.id),
        setPin: () => melodeeApi.setTrackPin(target.id),
        clearPin: () => melodeeApi.removeTrackPin(target.id),
      };
  }
}

interface ListenerStateControlsProps {
  target: ListenerStateTarget;
  /** Nested `listenerState` from the detail response; defaults to nothing set. */
  initial?: WireListenerState;
  size?: 'small' | 'medium' | 'large';
}

export default function ListenerStateControls({ target, initial, size = 'medium' }: ListenerStateControlsProps) {
  const { t } = useTranslation();
  const [favorite, setFavorite] = useState(initial?.favorite ?? false);
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [disliked, setDisliked] = useState(initial?.disliked ?? false);
  const [pinned, setPinned] = useState(initial?.pinned ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => OperationResult, failureMessage: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (cause) {
      setError(getErrorMessage(cause, failureMessage));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const toggleFavorite = async () => {
    const next = !favorite;
    const action = next ? operationsFor(target).setFavorite : operationsFor(target).clearFavorite;
    if (await run(action, t('listenerState.favoriteError'))) setFavorite(next);
  };

  const changeRating = async (_event: React.SyntheticEvent, value: number | null) => {
    const next = value ?? 0;
    const action = next > 0
      ? () => operationsFor(target).setRating(next)
      : () => operationsFor(target).clearRating();
    if (await run(action, t('listenerState.ratingError'))) setRating(next);
  };

  const toggleDislike = async () => {
    const next = !disliked;
    const action = next ? operationsFor(target).setDislike : operationsFor(target).clearDislike;
    if (await run(action, t('listenerState.dislikeError'))) setDisliked(next);
  };

  const togglePin = async () => {
    const next = !pinned;
    const action = next ? operationsFor(target).setPin : operationsFor(target).clearPin;
    if (await run(action, t('listenerState.pinError'))) setPinned(next);
  };

  const favoriteLabel = favorite ? t('common.unfavorite') : t('common.favorite');
  const dislikeLabel = disliked ? t('common.undislike') : t('common.dislike');
  const pinLabel = pinned ? t('common.unpin') : t('common.pin');

  return (
    <Stack spacing={1}>
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      <Stack
        direction="row"
        spacing={1}
        role="group"
        aria-label={t('listenerState.controls', 'Listener controls')}
        sx={{ alignItems: 'center', flexWrap: 'wrap' }}
      >
        <Tooltip title={favoriteLabel}>
          <span>
            <IconButton aria-label={favoriteLabel} color={favorite ? 'primary' : 'default'} onClick={toggleFavorite} disabled={busy} size={size}>
              {favorite ? <Favorite /> : <FavoriteBorder />}
            </IconButton>
          </span>
        </Tooltip>
        <Rating
          value={rating}
          onChange={changeRating}
          size={size}
          disabled={busy}
          aria-label={t('common.rating', 'Rating')}
        />
        <Tooltip title={dislikeLabel}>
          <span>
            <IconButton aria-label={dislikeLabel} color={disliked ? 'error' : 'default'} onClick={toggleDislike} disabled={busy} size={size}>
              {disliked ? <ThumbDown /> : <ThumbDownOffAlt />}
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={pinLabel}>
          <span>
            <IconButton aria-label={pinLabel} color={pinned ? 'secondary' : 'default'} onClick={togglePin} disabled={busy} size={size}>
              {pinned ? <PushPin /> : <PushPinOutlined />}
            </IconButton>
          </span>
        </Tooltip>
      </Stack>
    </Stack>
  );
}
