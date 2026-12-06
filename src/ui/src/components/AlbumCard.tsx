import React from 'react';
import { Box, Typography, Card, CardContent } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { Album } from '../apiModels';
import { useQueueStore } from '../queueStore';
import { melodeeApi } from '../melodee/api';
import { songFromMembership } from '../melodee/catalogView';
import { Favorite, PlayArrow } from '@mui/icons-material';
import { toQueueSong } from './toQueueSong';
import { useTranslation } from 'react-i18next';
import CoverArt from './CoverArt';

export default function AlbumCard({ album, compact }: { album: Album; compact?: boolean }) {
  const navigate = useNavigate();
  const playNow = useQueueStore((state) => state.playNow);
  const [hovered, setHovered] = React.useState(false);
  const { t } = useTranslation();

  // Size based on compact prop (25% smaller when compact)
  const imageSize = compact ? 225 : 300;
  const cardWidth = compact ? 245 : 320;

  // Handler for clicking the album image
  const handlePlayAlbum = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const release = await melodeeApi.release(album.id);
      const songs = release.tracks.map((membership) => songFromMembership(membership, release));
      if (songs.length === 0) return;
      playNow(songs.map(toQueueSong));
    } catch {
      // Playing an album is best-effort; the detail page reports failures.
    }
  };

  return (
    <Card
      sx={{ width: cardWidth, m: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', cursor: 'pointer' }}
      onClick={() => navigate(`/albums/${album.id}`)}
    >
      <Box
        sx={{ width: imageSize, height: imageSize, display: 'flex', alignItems: 'center', justifyContent: 'center', mt: 2, position: 'relative' }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <CoverArt
          src={album.imageUrl || album.thumbnailUrl}
          alt={album.name}
          size={imageSize}
          kind="album"
          onClick={handlePlayAlbum}
          sx={{ cursor: 'pointer', filter: hovered ? 'brightness(0.7)' : 'none', transition: 'filter 0.2s' }}
        />
        {album.userStarred && (
          <Favorite
            titleAccess={t('albumCard.favorite', 'Favorite release')}
            sx={{
              position: 'absolute',
              top: 8,
              right: 8,
              fontSize: 32,
              color: 'primary.main',
              filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.55))',
            }}
          />
        )}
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
        <Typography
          variant="subtitle1"
          noWrap
          title={album.name}
          sx={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            width: '100%',
            display: 'block',
            cursor: 'pointer',
          }}
          onClick={e => {
            e.stopPropagation();
            navigate(`/albums/${album.id}`);
          }}
        >
          {album.name}
        </Typography>
        <Typography variant="body2">{album.artist.name}</Typography>
        {album.releaseYear > 0 && (
          <Typography variant="caption" color="text.secondary">{album.releaseYear}</Typography>
        )}
        {(() => {
          const details = [
            album.songCount >= 0 ? t('albumCard.tracks', { count: album.songCount }) : '',
            album.durationFormatted,
          ]
            .filter(Boolean)
            .join(' | ');
          return details ? <Typography variant="body2">{details}</Typography> : null;
        })()}
      </CardContent>
    </Card>    
  );
}
