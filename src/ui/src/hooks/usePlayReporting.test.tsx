import { act, renderHook } from '@testing-library/react';

import { melodeeApi } from '../melodee/api';
import { useQueueStore, type Song } from '../queueStore';
import { PLAY_REPORTED_EVENT, usePlayReporting, whenPlayReportsSettled } from './usePlayReporting';

vi.mock('../melodee/api', () => ({
  melodeeApi: { reportPlay: vi.fn() },
}));

vi.mock('../melodee/server', () => ({
  getCapabilities: () => ({
    apiVersion: 'v1',
    serverVersion: '1.0.0',
    authentication: ['bearer'],
    maxPageSize: 100,
    rangeStreaming: true,
    streamValidator: 'sha256',
    playPolicyRevision: 1,
    playMinimumPlayedMs: 30_000,
    playMinimumFractionBasisPoints: 5_000,
  }),
}));

const reportPlay = vi.mocked(melodeeApi.reportPlay);

const song: Song = {
  id: 'track-1',
  title: 'Song One',
  durationMs: 200_000,
  artist: { id: 'artist-1', name: 'Artist One', imageUrl: '' },
  album: { id: 'album-1', name: 'Album One', imageUrl: '', releaseYear: 2026 },
};

/**
 * The hook only calls these members, so a real `<audio>` element is unnecessary
 * and would need a media stack jsdom does not have.
 */
class FakeAudio {
  currentTime = 0;
  duration = 200;
  paused = false;
  private readonly listeners = new Map<string, Set<EventListener>>();

  addEventListener(type: string, listener: EventListener): void {
    const set = this.listeners.get(type) ?? new Set<EventListener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener(new Event(type));
  }
}

function setup() {
  const audio = new FakeAudio();
  const audioRef = { current: audio as unknown as HTMLAudioElement };
  const progressRef = { current: 0 };

  const view = renderHook(() => usePlayReporting({ audioRef, progressRef }));
  return { audio, view };
}

describe('usePlayReporting', () => {
  beforeEach(() => {
    reportPlay.mockReset();
    reportPlay.mockResolvedValue({
      eventId: 'event-1',
      qualification: 'qualified',
      recorded: true,
    });
    useQueueStore.setState({ queue: [song], current: 0 });
  });

  afterEach(() => {
    useQueueStore.setState({ queue: [], current: 0 });
    vi.restoreAllMocks();
  });

  test('does not report a listen while it is still playing', () => {
    const interval = vi.spyOn(globalThis, 'setInterval');
    const { audio, view } = setup();
    audio.currentTime = 120; // 60% of 200s, above both policy thresholds

    // An `unknown` completion is stored as unknown coverage and never counts,
    // so reporting mid-listen would fail to count and mark the occurrence as
    // reported, suppressing the real completion.
    expect(interval).not.toHaveBeenCalled();
    expect(reportPlay).not.toHaveBeenCalled();

    view.unmount();
  });

  test('reports the completed play when the audio element ends', () => {
    const { audio, view } = setup();
    audio.currentTime = 200;

    act(() => {
      audio.emit('ended');
    });

    expect(reportPlay).toHaveBeenCalledTimes(1);
    expect(reportPlay).toHaveBeenCalledWith(
      expect.objectContaining({
        trackId: 'track-1',
        completion: 'completed',
        playedMs: 200_000,
      }),
    );

    view.unmount();
  });

  test('reports the whole Track when the element resets currentTime at ended', () => {
    const { audio, view } = setup();
    audio.currentTime = 0; // some browsers reset before the ended listener runs

    act(() => {
      audio.emit('ended');
    });

    expect(reportPlay).toHaveBeenCalledWith(
      expect.objectContaining({
        trackId: 'track-1',
        completion: 'completed',
        playedMs: 200_000,
      }),
    );

    view.unmount();
  });

  test('announces the accepted play and settles its report promise', async () => {
    const { audio, view } = setup();
    audio.currentTime = 200;
    const onReported = vi.fn();
    window.addEventListener(PLAY_REPORTED_EVENT, onReported);

    act(() => {
      audio.emit('ended');
    });

    await whenPlayReportsSettled();
    expect(onReported).toHaveBeenCalledTimes(1);
    expect(onReported.mock.calls[0]![0]).toMatchObject({ detail: { trackId: 'track-1' } });

    window.removeEventListener(PLAY_REPORTED_EVENT, onReported);
    view.unmount();
  });

  test('the settlement promise waits for an in-flight report', async () => {
    let resolveReport!: () => void;
    reportPlay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveReport = () => resolve({ eventId: 'event-1', qualification: 'qualified', recorded: true });
        }),
    );
    const { audio, view } = setup();
    audio.currentTime = 200;

    act(() => {
      audio.emit('ended');
    });

    let settled = false;
    const settlement = whenPlayReportsSettled().then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    await act(async () => {
      resolveReport();
      await settlement;
    });
    expect(settled).toBe(true);

    view.unmount();
  });

  test('reports an interrupted play when the window is hidden and never reports it twice', () => {
    const { audio, view } = setup();
    audio.currentTime = 120;

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(reportPlay).toHaveBeenCalledTimes(1);
    expect(reportPlay).toHaveBeenCalledWith(
      expect.objectContaining({
        completion: 'interrupted',
        playedMs: 120_000,
      }),
    );

    view.unmount();
    expect(reportPlay).toHaveBeenCalledTimes(1);
  });

  test('reports a skipped listen on track change', () => {
    const { audio, view } = setup();
    audio.currentTime = 120;

    act(() => {
      useQueueStore.setState({
        queue: [song, { ...song, id: 'track-2', title: 'Song Two' }],
        current: 1,
      });
    });

    expect(reportPlay).toHaveBeenCalledTimes(1);
    expect(reportPlay).toHaveBeenCalledWith(
      expect.objectContaining({
        trackId: 'track-1',
        completion: 'skipped',
      }),
    );

    view.unmount();
  });
});
