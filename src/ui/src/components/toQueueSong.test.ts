import { toQueueSong } from './toQueueSong';
import { createMockSong } from '../test/testUtils';

describe('toQueueSong', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('converts API song to queue song', () => {
    const apiSong = createMockSong({ id: 's1', title: 'Test' });
    const result = toQueueSong(apiSong);
    expect(result.id).toBe('s1');
    expect(result.title).toBe('Test');
    // A Melodee track carries no stream URL; the reference is the relay path.
    expect(result.url).toBe('/relay/api/v1/tracks/s1/stream');
  });

  test('never persists credentials in the queue stream URL', () => {
    localStorage.setItem('jwt', 'my-token');
    const apiSong = createMockSong({ streamUrl: '/stream/s1?jwt=my-token' });
    const result = toQueueSong(apiSong);
    expect(result.url).not.toContain('jwt=');
    expect(result.url).toBe('/relay/api/v1/tracks/' + apiSong.id + '/stream');
  });

  test('handles missing artist gracefully', () => {
    const apiSong = createMockSong({ artist: null as any });
    const result = toQueueSong(apiSong);
    expect(result.artist.name).toBe('Unknown Artist');
  });

  test('handles missing album gracefully', () => {
    const apiSong = createMockSong({ album: null as any });
    const result = toQueueSong(apiSong);
    expect(result.album.name).toBe('Unknown Release');
  });

  test('derives the reference from the id when the row carries no stream URL', () => {
    const apiSong = createMockSong({ id: 'song-9', streamUrl: '' });
    const result = toQueueSong(apiSong);
    expect(result.url).toBe('/relay/api/v1/tracks/song-9/stream');
  });

  test('preserves imageUrl, userStarred, userRating', () => {
    const apiSong = createMockSong({ userStarred: true, userRating: 5 });
    const result = toQueueSong(apiSong);
    expect(result.imageUrl).toBeTruthy();
    expect(result.userStarred).toBe(true);
    expect(result.userRating).toBe(5);
  });
});
