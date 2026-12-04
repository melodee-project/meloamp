import { useCallback, useEffect, useRef } from 'react';

import { melodeeApi } from '../melodee/api';
import { qualifiesAsPlay } from '../melodee/capabilities';
import { getCapabilities } from '../melodee/server';
import { debugError, debugLog, isDebugEnabled } from '../debug';
import { useQueueStore } from '../queueStore';

/** How often a listening listen is examined, in milliseconds. */
const CHECK_INTERVAL_MS = 2000;
/** A report that failed is retried twice more before the listen is given up. */
const MAX_ATTEMPTS = 3;
const RETRY_BACKOFF_MS = 250;

/** How the listen ended, as the contract's `completion` enum spells it. */
type PlayCompletion = 'completed' | 'skipped' | 'interrupted' | 'unknown';
/** Which thing happened to the listen; decides the reported `completion`. */
type FlushReason = 'ended' | 'changed' | 'unloaded';
const COMPLETION: Record<FlushReason, PlayCompletion> = {
  ended: 'completed',
  changed: 'skipped',
  unloaded: 'interrupted',
};

interface PlayReportingDeps {
  audioRef: React.RefObject<HTMLAudioElement | null>;
  progressRef: React.RefObject<number>;
}

type Occurrence = {
  trackId: string;
  /** Reused by every attempt for this listen, so a retry cannot double-count. */
  eventId: string;
  startedAtMillis: number;
  reported: boolean;
};

function newEventId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Reports one play event per listen, the way the Native API defines it.
 *
 * The contract publishes a single reporting endpoint — `POST /api/v1/plays` —
 * which the server deduplicates by the client-generated `eventId`, applies its
 * own completion policy to, and stores with the position and duration the player
 * actually reached. So:
 *
 * - one event per listen, sent when the listen ends (the track changes, ends, or
 *   the view goes away) rather than speculatively while it is still running;
 * - `completed` is decided by the server's advertised play policy, so MeloAmp
 *   and Melodee agree on what counts without duplicating the rule;
 * - a retry reuses the same `eventId`, which is what makes the report idempotent.
 */
export function usePlayReporting({ audioRef, progressRef }: PlayReportingDeps): void {
  const currentSong = useQueueStore((state) => state.queue[state.current]);
  const occurrence = useRef<Occurrence | null>(null);
  const refs = useRef({ audioRef, progressRef });
  refs.current = { audioRef, progressRef };

  const send = useCallback((occurrence: Occurrence, completion: PlayCompletion, positionSeconds: number) => {
    if (occurrence.reported) return;
    occurrence.reported = true;
    const playedMs = Math.max(0, Math.round(positionSeconds * 1000));
    void (async () => {
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        try {
          const result = await melodeeApi.reportPlay({
            trackId: occurrence.trackId,
            eventId: occurrence.eventId,
            completion,
            playedMs,
            occurredAtMillis: occurrence.startedAtMillis,
          });
          if (isDebugEnabled()) {
            debugLog(
              'PlayReporting',
              `reported ${occurrence.trackId} ${completion} ${playedMs}ms recorded=${result.recorded} qualification=${result.qualification}`,
            );
          }
          return;
        } catch (error) {
          // A rejected event because of policy is final: the server decided.
          const status = (error as { status?: number }).status ?? 0;
          const code = (error as { code?: string }).code ?? '';
          if (status >= 400 && status < 500 && code !== 'throttled') {
            debugLog('PlayReporting', `server refused the play event (${code || status})`);
            return;
          }
          if (attempt < MAX_ATTEMPTS) await wait(RETRY_BACKOFF_MS * attempt);
          else debugError('PlayReporting', 'failed to report a play event:', error);
        }
      }
    })();
  }, []);

  const flush = useCallback(
    (reason: FlushReason) => {
      const entry = occurrence.current;
      if (!entry || entry.reported) return;
      const audio = refs.current.audioRef.current;
      const position = audio && Number.isFinite(audio.currentTime) ? audio.currentTime : refs.current.progressRef.current;
      const durationSeconds = audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const playedMs = position * 1000;
      // A listen shorter than the server's advertised minimum records nothing, so
      // sending it would only be traffic; `ended` is exempt because finishing a
      // track is worth reporting whatever its length.
      if (reason !== 'ended' && !qualifiesAsPlay(getCapabilities(), playedMs, durationSeconds * 1000)) return;
      send(entry, COMPLETION[reason], position);
    },
    [send],
  );

  // A new track means a new listen: close the previous one and open a new event.
  useEffect(() => {
    if (occurrence.current && occurrence.current.trackId !== currentSong?.id) flush('changed');
    if (!currentSong?.id) {
      occurrence.current = null;
      return;
    }
    if (occurrence.current?.trackId !== currentSong.id) {
      occurrence.current = {
        trackId: currentSong.id,
        eventId: newEventId(),
        startedAtMillis: Date.now(),
        reported: false,
      };
    }
  }, [currentSong?.id, flush]);

  // The audio element knows when a track finishes; that is the most accurate
  // completion signal available and must not wait for the next track.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onEnded = () => flush('ended');
    audio.addEventListener('ended', onEnded);
    return () => audio.removeEventListener('ended', onEnded);
  }, [audioRef, currentSong?.id, flush]);

  // Closing the window, signing out or unmounting the player must still report
  // what was heard.
  useEffect(
    () => () => {
      flush('unloaded');
      occurrence.current = null;
    },
    [flush],
  );

  // Safety net for a listen whose end is never observed (a crash in the shell,
  // for example): once the listen clearly qualifies, report it and stop.
  useEffect(() => {
    const interval = setInterval(() => {
      const entry = occurrence.current;
      const audio = refs.current.audioRef.current;
      if (!entry || entry.reported || !audio || audio.paused) return;
      const durationSeconds = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const position = Number.isFinite(audio.currentTime) ? audio.currentTime : refs.current.progressRef.current;
      if (qualifiesAsPlay(getCapabilities(), position * 1000, durationSeconds * 1000)) {
        if (isDebugEnabled()) debugLog('PlayReporting', 'listen qualifies; reporting before its end is observed');
        // `unknown` because the listen is still running: the player cannot claim
        // it was skipped or completed, and the server's policy still applies.
        send(entry, 'unknown', position);
      }
    }, CHECK_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [send]);
}
