import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MAX_PAGE_SIZE,
  SUPPORTED_API_VERSION,
  isCompatibleCapabilities,
  maxPageSizeOf,
  qualifiesAsPlay,
  type WireCapabilities,
} from './capabilities';

const capabilities: WireCapabilities = {
  apiVersion: SUPPORTED_API_VERSION,
  serverVersion: '1.4.0',
  authentication: ['cookie', 'bearer'],
  maxPageSize: 500,
  rangeStreaming: true,
  streamValidator: 'sha256',
  playPolicyRevision: 2,
  playMinimumPlayedMs: 30_000,
  playMinimumFractionBasisPoints: 5_000,
};

describe('isCompatibleCapabilities', () => {
  it('accepts a server that accepts bearer credentials', () => {
    expect(isCompatibleCapabilities(capabilities)).toBe(true);
  });

  it('rejects a different API family', () => {
    expect(isCompatibleCapabilities({ ...capabilities, apiVersion: 'v2' })).toBe(false);
  });

  it('rejects a server that speaks neither cookies nor bearer credentials', () => {
    expect(isCompatibleCapabilities({ ...capabilities, authentication: ['basic'] })).toBe(false);
  });

  it('is permissive when an older document omits the mechanism list', () => {
    const withoutMethods = { ...capabilities, authentication: undefined } as unknown as WireCapabilities;
    expect(isCompatibleCapabilities(withoutMethods)).toBe(true);
  });

  it('rejects a non-Melodee document', () => {
    expect(isCompatibleCapabilities(null)).toBe(false);
    expect(isCompatibleCapabilities(undefined)).toBe(false);
    expect(isCompatibleCapabilities({} as WireCapabilities)).toBe(false);
  });
});

describe('maxPageSizeOf', () => {
  it('uses the server limit', () => {
    expect(maxPageSizeOf(capabilities)).toBe(500);
  });

  it('falls back to a conservative page size when the server omits one', () => {
    expect(maxPageSizeOf({ ...capabilities, maxPageSize: undefined as unknown as number })).toBe(DEFAULT_MAX_PAGE_SIZE);
    expect(maxPageSizeOf({ ...capabilities, maxPageSize: 0 })).toBe(DEFAULT_MAX_PAGE_SIZE);
    expect(maxPageSizeOf(null)).toBe(DEFAULT_MAX_PAGE_SIZE);
  });
});

describe('qualifiesAsPlay', () => {
  it('applies the server minimum duration', () => {
    // An 80-second track: 20s played is under the 30s minimum the stub advertises.
    expect(qualifiesAsPlay(capabilities, 20_000, 80_000)).toBe(false);
  });

  it('applies the server minimum fraction (basis points)', () => {
    // The stub advertises a 5000/10000 (50%) minimum on an 80-second track.
    expect(qualifiesAsPlay(capabilities, 39_000, 80_000)).toBe(false);
    // Exactly at the minimum qualifies: the policy is "at least", not "more than".
    expect(qualifiesAsPlay(capabilities, 40_000, 80_000)).toBe(true);
  });

  it('ignores the fraction when the duration is unknown', () => {
    expect(qualifiesAsPlay(capabilities, 40_000, null)).toBe(true);
    expect(qualifiesAsPlay(capabilities, 40_000, 0)).toBe(true);
  });

  it('is permissive when the server advertises no policy', () => {
    expect(qualifiesAsPlay(null, 1_000, 80_000)).toBe(true);
    expect(qualifiesAsPlay({ ...capabilities, playMinimumPlayedMs: undefined as unknown as number }, 1, 1)).toBe(true);
  });
});
