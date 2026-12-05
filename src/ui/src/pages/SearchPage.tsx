import React, { useEffect, useState } from 'react';
import { Box, Button, Chip, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApiEffect } from '../hooks/useApiEffect';
import { useMelodeeCursorList } from '../hooks/useMelodeeCursorList';
import { melodeeApi } from '../melodee/api';
import { albumFromCatalog, artistFromCatalog, songFromCatalog } from '../melodee/catalogView';
import type { WireArtist, WireRelease, WireTrack } from '../melodee/wire';
import ArtistCard from '../components/ArtistCard';
import AlbumCard from '../components/AlbumCard';
import SongCard from '../components/SongCard';
import ErrorState from '../components/ErrorState';

type Kind = 'artists' | 'releases' | 'tracks';
const KINDS: Kind[] = ['artists', 'releases', 'tracks'];
const LABELS = { artists: 'search.artists', releases: 'search.albums', tracks: 'search.songs' };
const RECENT_KEY = 'meloamp_recent_searches';
function readRecent(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string').slice(0, 10)
      : [];
  } catch {
    return [];
  }
}

function SearchSection({ query, kind }: { query: string; kind: Kind }) {
  const { t } = useTranslation();
  const { items, loading, loadingMore, error, hasMore, loadMore, reload } = useMelodeeCursorList<
    WireArtist | WireRelease | WireTrack
  >({
    deps: [query, kind],
    load: async (params, signal) => {
      const result = await melodeeApi.search(query, kind, params, signal);
      return { items: result[kind], nextCursor: result.nextCursors[kind] ?? null };
    },
  });
  return (
    <Box sx={{ my: 3 }}>
      <Typography variant="h6">{t(LABELS[kind])}</Typography>
      {error && <ErrorState message={error} onRetry={reload} fullPage={false} />}
      {loading ? (
        <CircularProgress />
      ) : (
        <>
          {!error && items.length === 0 && (
            <Typography color="text.secondary">{t('native.noMatches')}</Typography>
          )}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
            {items.map((item) =>
              kind === 'artists' ? (
                <ArtistCard key={item.id} artist={artistFromCatalog(item as WireArtist)} compact />
              ) : kind === 'releases' ? (
                <AlbumCard key={item.id} album={albumFromCatalog(item as WireRelease)} compact />
              ) : (
                <SongCard key={item.id} song={songFromCatalog(item as WireTrack)} />
              ),
            )}
          </Box>
          {hasMore && (
            <Button onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? t('catalog.loadingMore') : t('catalog.loadMore')}
            </Button>
          )}
        </>
      )}
    </Box>
  );
}

export default function SearchPage({ query, onClose }: { query?: string; onClose?: () => void }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const urlQuery = params.get('q') ?? '';
  const [search, setSearch] = useState(query ?? urlQuery);
  const [submitted, setSubmitted] = useState('');
  const [kinds, setKinds] = useState<Kind[]>(KINDS);
  const [recent, setRecent] = useState(readRecent);
  useEffect(() => setSearch(query ?? urlQuery), [query, urlQuery]);
  useApiEffect(
    (signal) => {
      if (!search.trim()) {
        setSubmitted('');
        return;
      }
      const timeout = setTimeout(() => {
        if (signal.aborted) return;
        const term = search.trim();
        setSubmitted(term);
        const nextRecent = [term, ...readRecent().filter((item) => item !== term)].slice(0, 10);
        localStorage.setItem(RECENT_KEY, JSON.stringify(nextRecent));
        setRecent(nextRecent);
        if (urlQuery !== term)
          navigate(`${location.pathname}?q=${encodeURIComponent(term)}`, { replace: true });
      }, 350);
      signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
    },
    [search, urlQuery, location.pathname, navigate],
  );
  return (
    <Box sx={{ p: 3 }}>
      <TextField
        fullWidth
        placeholder={t('search.placeholder')}
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          // Cancel mounted result loaders immediately; they must never replace a newer query.
          setSubmitted('');
          if (!event.target.value) navigate(location.pathname, { replace: true });
        }}
      />
      <Stack direction="row" spacing={1} sx={{ my: 2 }}>
        {KINDS.map((kind) => (
          <Chip
            key={kind}
            label={t(LABELS[kind])}
            color={kinds.includes(kind) ? 'primary' : 'default'}
            onClick={() =>
              setKinds((current) =>
                current.includes(kind) ? current.filter((item) => item !== kind) : [...current, kind],
              )
            }
          />
        ))}
        {onClose && <Button onClick={onClose}>{t('common.close')}</Button>}
      </Stack>
      {!search && (
        <Stack direction="row" spacing={1}>
          {recent.map((term) => (
            <Chip key={term} label={term} onClick={() => setSearch(term)} />
          ))}
          {recent.length > 0 && (
            <Button
              onClick={() => {
                localStorage.removeItem(RECENT_KEY);
                setRecent([]);
              }}
            >
              {t('common.clear')}
            </Button>
          )}
        </Stack>
      )}
      {submitted && kinds.map((kind) => <SearchSection key={kind} query={submitted} kind={kind} />)}
    </Box>
  );
}
