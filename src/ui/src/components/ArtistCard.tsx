import React from 'react';
import { Box, Typography, Card, CardContent } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { Artist } from '../apiModels';
import { useTranslation } from 'react-i18next';
import CoverArt from './CoverArt';

export default function ArtistCard({ artist, compact }: { artist: Artist; compact?: boolean }) {
  const navigate = useNavigate();
  const { t } = useTranslation();

  // Size based on compact prop (matches AlbumCard sizes)
  const imageSize = compact ? 225 : 300;
  const cardWidth = compact ? 245 : 320;

  return (
    <Card
      sx={{ width: cardWidth, m: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', cursor: 'pointer' }}
      onClick={() => navigate(`/artists/${artist.id}`)}
    >
      <Box sx={{ width: imageSize, height: imageSize, display: 'flex', alignItems: 'center', justifyContent: 'center', mt: 2 }}>
        <CoverArt
          src={artist.imageUrl || artist.thumbnailUrl}
          alt={artist.name}
          size={imageSize}
          kind="artist"
        />
      </Box>
      <CardContent sx={{ width: '100%', textAlign: 'center' }}>
        <Typography variant="h6">{artist.name}</Typography>
        {artist.albumCount > 0 && (
          <Typography variant="body2">{t('artistCard.albums', { count: artist.albumCount })}</Typography>
        )}
        {artist.songCount > 0 &&
          <Typography variant="body2">{t('artistCard.songs', { count: artist.songCount })}</Typography>
        }
      </CardContent>
    </Card>
  );
}
