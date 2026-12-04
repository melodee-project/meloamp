import { describe, expect, it } from 'vitest';

import { buildPublicShareStreamUrl, buildStreamUrl, stripStreamAuth } from './streamUrl';

describe('buildStreamUrl', () => {
  it('derives the relay path for a track', () => {
    expect(buildStreamUrl('track-1')).toBe('/relay/api/v1/tracks/track-1/stream');
  });

  it('escapes an id so it cannot escape its path segment', () => {
    expect(buildStreamUrl('a/b')).toBe('/relay/api/v1/tracks/a%2Fb/stream');
  });

  it('carries no credential', () => {
    const url = new URL(buildStreamUrl('track-1'), 'http://127.0.0.1:4173');
    expect([...url.searchParams.keys()]).toEqual([]);
  });

  it('is empty when there is no track', () => {
    expect(buildStreamUrl(undefined)).toBe('');
    expect(buildStreamUrl('')).toBe('');
    expect(buildStreamUrl(null)).toBe('');
  });
});

describe('buildPublicShareStreamUrl', () => {
  it('uses the share path, authenticated by the share token itself', () => {
    expect(buildPublicShareStreamUrl('share-token', 'track-1')).toBe(
      '/relay/api/v1/public/shares/share-token/tracks/track-1/stream',
    );
  });
});

describe('stripStreamAuth', () => {
  it('drops credentials a previous MeloAmp stored in a stream URL', () => {
    const legacy = 'http://127.0.0.1:4173/api/v1/tracks/t1/stream?jwt=abc123';
    expect(stripStreamAuth(legacy)).toBe('http://127.0.0.1:4173/api/v1/tracks/t1/stream');
    expect(stripStreamAuth('https://melodee.example/stream?access_token=abc&range=1')).toBe(
      'https://melodee.example/stream?range=1',
    );
  });

  it('leaves a current reference alone', () => {
    const url = buildStreamUrl('track-1');
    expect(stripStreamAuth(url)).toBe(url);
  });

  it('is safe on junk', () => {
    expect(stripStreamAuth('')).toBe('');
    expect(stripStreamAuth('not a url?token=1')).toBe('not a url');
  });
});
