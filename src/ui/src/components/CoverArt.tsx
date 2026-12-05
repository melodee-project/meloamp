/**
 * A cover image with a deliberate placeholder.
 *
 * The API serves artwork per owner, but an artist, track or playlist may simply
 * have no image yet. A broken `<img>` is worse than the placeholder, so a failed
 * load falls back to a neutral tile with a kind-appropriate icon.
 * Stable source URLs use the browser's HTTP cache; lazy loading defers covers
 * farther down long lists until they approach the viewport.
 */
import React from 'react';
import { Box, CardMedia, type SxProps, type Theme } from '@mui/material';
import { AlbumOutlined, MusicNote, Person, QueueMusic } from '@mui/icons-material';

export type CoverKind = 'artist' | 'album' | 'track' | 'playlist';

interface CoverArtProps {
  src?: string | null;
  alt: string;
  size: number;
  kind?: CoverKind;
  shape?: 'square' | 'circle';
  onClick?: (event: React.MouseEvent) => void;
  sx?: SxProps<Theme>;
}

export default function CoverArt({
  src,
  alt,
  size,
  kind = 'track',
  shape = 'square',
  onClick,
  sx,
}: CoverArtProps) {
  const [broken, setBroken] = React.useState(false);
  const extra = Array.isArray(sx) ? sx : sx ? [sx] : [];
  const base = { width: size, height: size, borderRadius: shape === 'circle' ? '50%' : 1 };

  if (!src || broken) {
    const Icon =
      kind === 'artist' ? Person : kind === 'album' ? AlbumOutlined : kind === 'playlist' ? QueueMusic : MusicNote;
    return (
      <Box
        sx={[{ ...base, bgcolor: 'action.hover', display: 'flex', alignItems: 'center', justifyContent: 'center' }, ...extra]}
      >
        <Icon sx={{ fontSize: Math.round(size * 0.4), color: 'text.disabled' }} aria-label={alt} />
      </Box>
    );
  }

  return (
    <CardMedia
      component="img"
      image={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onClick={onClick}
      onError={() => setBroken(true)}
      sx={[{ ...base, objectFit: 'cover' }, ...extra]}
    />
  );
}
