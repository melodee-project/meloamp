import React from 'react';
import { Box, Typography, Card, CardContent } from '@mui/material';
import { Playlist } from '../apiModels';
import { useNavigate } from 'react-router-dom';
import { readPlaylistTracks } from '../melodee/playlistTracks';
import { useQueueStore } from '../queueStore';
import { PlayArrow } from '@mui/icons-material';
import { toQueueSong } from './toQueueSong';
import { useTranslation } from 'react-i18next';
import CoverArt from './CoverArt';

export default function PlaylistCard({ playlist, compact }: { playlist: Playlist; compact?: boolean }) {
  const navigate = useNavigate();
  const playNow = useQueueStore((state) => state.playNow);
  const [hovered, setHovered] = React.useState(false);
  const { t } = useTranslation();

  // Size based on compact prop (matches AlbumCard sizes)
  const imageSize = compact ? 225 : 300;
  const cardWidth = compact ? 245 : 320;
  // A dynamic playlist has no stored entries: its `songCount` is always zero
  // and its tracks only exist after evaluation, so the card must not claim a
  // track total it cannot know.
  const isDynamic = playlist.kind === 'dynamic';

  // Handler for clicking the playlist image
  const handlePlayPlaylist = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const { songs } = await readPlaylistTracks(playlist.id);
      if (songs.length === 0) return;
      // Map songs to include url property for the player
      const queueSongs = songs.map(toQueueSong);
      playNow(queueSongs); // Play the entire playlist at once
    } catch {
      // Optionally show error
    }
  };

  return (
    <Card
      sx={{ width: cardWidth, m: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', cursor: 'pointer' }}
      onClick={() => navigate(`/playlists/${playlist.id}`)}
    >
      <Box
        sx={{ width: imageSize, height: imageSize, display: 'flex', alignItems: 'center', justifyContent: 'center', mt: 2, position: 'relative' }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <CoverArt
          src={playlist.imageUrl || playlist.thumbnailUrl}
          alt={playlist.name}
          size={imageSize}
          kind="playlist"
          onClick={handlePlayPlaylist}
          sx={{ cursor: 'pointer', filter: hovered ? 'brightness(0.7)' : 'none', transition: 'filter 0.2s' }}
        />
        {hovered && (
          <Box sx={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            background: 'rgba(0,0,0,0.15)',
            borderRadius: 1,
          }}>
            <PlayArrow sx={{ fontSize: 40, color: 'white', opacity: 0.9 }} />
          </Box>
        )}
      </Box>
      <CardContent sx={{ width: '100%', textAlign: 'center' }}>
        <Typography variant="h6">{playlist.name}</Typography>
        <Typography variant="body2">
          {isDynamic
            ? t('playlistCard.smartPlaylist')
            : [t('playlistCard.songCount', { count: playlist.songCount }), playlist.durationFormatted]
              .filter(Boolean)
              .join(' | ')}
        </Typography>
      </CardContent>
    </Card>
  );
}
