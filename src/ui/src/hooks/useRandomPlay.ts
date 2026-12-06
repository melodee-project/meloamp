/**
 * Queue a fresh random selection from the catalog.
 *
 * `GET /tracks/random` is not paged and already applies the server's
 * automatic-playback policy (playable asset, excluded genres, dislikes), so the
 * client maps the rows and hands them to `playNow`; the Player then starts the
 * first Track like any other queue replacement.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { toQueueSong } from '../components/toQueueSong';
import { melodeeApi } from '../melodee/api';
import { songFromCatalog } from '../melodee/catalogView';
import { useQueueStore } from '../queueStore';
import { getErrorMessage } from '../utils/errors';

/** How many Tracks one random play queues. */
export const RANDOM_PLAY_LIMIT = 50;

export type RandomPlayResult =
  | { status: 'played'; count: number }
  | { status: 'empty' }
  | { status: 'error'; message: string }
  | { status: 'cancelled' };

export interface RandomPlayOptions {
  limit?: number;
  genre?: string;
  fromYear?: number;
  toYear?: number;
  excludeDisliked?: boolean;
}

export interface RandomPlayHandle {
  /** Fetch and queue random Tracks; resolves with what happened, never throws. */
  playRandom: (options?: RandomPlayOptions) => Promise<RandomPlayResult>;
  loading: boolean;
}

export function useRandomPlay(): RandomPlayHandle {
  const { t } = useTranslation();
  const playNow = useQueueStore((state) => state.playNow);
  const [loading, setLoading] = useState(false);
  const busyRef = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);

  const playRandom = useCallback(
    async (options: RandomPlayOptions = {}): Promise<RandomPlayResult> => {
      if (busyRef.current) return { status: 'cancelled' };

      busyRef.current = true;
      setLoading(true);
      const controller = new AbortController();
      controllerRef.current = controller;
      try {
        const page = await melodeeApi.randomTracks(
          { limit: RANDOM_PLAY_LIMIT, ...options },
          controller.signal,
        );
        if (controller.signal.aborted) return { status: 'cancelled' };

        const songs = page.items.map((track) => toQueueSong(songFromCatalog(track)));
        if (songs.length === 0) return { status: 'empty' };

        playNow(songs);
        return { status: 'played', count: songs.length };
      } catch (cause) {
        if (controller.signal.aborted) return { status: 'cancelled' };
        return {
          status: 'error',
          message: getErrorMessage(cause, t('random.error', 'Could not load random tracks.')),
        };
      } finally {
        busyRef.current = false;
        controllerRef.current = null;
        if (mountedRef.current) setLoading(false);
      }
    },
    [playNow, t],
  );

  return { playRandom, loading };
}
