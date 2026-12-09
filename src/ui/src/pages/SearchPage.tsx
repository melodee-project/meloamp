import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Chip, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useDebouncedValue, SEARCH_DEBOUNCE_MS } from '../hooks/useDebouncedValue';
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
  const initialQuery = (query ?? urlQuery).trim();
  const [search, setSearch] = useState(initialQuery);
  // `submitted` is the one term every result section reads. It changes once per
  // settled query, not on every keystroke.
  const [submitted, setSubmitted] = useState(initialQuery);
  const [kinds, setKinds] = useState<Kind[]>(KINDS);
  const [recent, setRecent] = useState(readRecent);
  const debouncedSearch = useDebouncedValue(search, SEARCH_DEBOUNCE_MS);
  // The term the URL represents. Local commits update it before navigating;
  // external navigation updates it before syncing the input, so neither path
  // can bounce the other back to a stale query.
  const lastCommitted = useRef(urlQuery);
  // Set when the input went empty. The results stop at once, but the URL is
  // cleared by the settled query so a character typed in the meantime is not
  // overwritten by an intermediate navigation.
  const clearUrlPending = useRef(false);

  const remember = useCallback((term: string) => {
    if (!term) return;
    try {
      const next = [term, ...readRecent().filter((item) => item !== term)].slice(0, 10);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      setRecent(next);
    } catch {
      /* A locked-down webview may not expose storage; searching still works. */
    }
  }, []);

  const commit = useCallback(
    (term: string) => {
      const trimmed = term.trim();
      lastCommitted.current = trimmed;
      clearUrlPending.current = false;
      setSubmitted(trimmed);
      if (trimmed) remember(trimmed);
      const next = trimmed ? `${location.pathname}?q=${encodeURIComponent(trimmed)}` : location.pathname;
      if (`${location.pathname}${location.search}` !== next) navigate(next, { replace: true });
    },
    [location.pathname, location.search, navigate, remember],
  );

  // A URL change from outside this page (top-bar search, back/forward) is the
  // user's new intent. Adopt it immediately instead of waiting for the local
  // debounce, and never overwrite an input the user is currently editing.
  useEffect(() => {
    if (urlQuery === lastCommitted.current) return;
    lastCommitted.current = urlQuery;
    setSearch(urlQuery);
    setSubmitted(urlQuery);
    if (urlQuery) remember(urlQuery);
  }, [urlQuery, remember]);

  // Commit only once the input has actually settled. Comparing the debounced
  // value with the live value prevents a timer that was already in flight when
  // the URL changed from committing the superseded term.
  useEffect(() => {
    if (debouncedSearch !== search) return;
    const term = debouncedSearch.trim();
    // `submitted` is cleared immediately when the input is emptied so mounted
    // result loaders stop at once; the URL still has to follow the settled
    // input, hence the second comparison.
    if (term === submitted) {
      if (term === '' && clearUrlPending.current) commit('');
      return;
    }
    commit(term);
  }, [commit, debouncedSearch, search, submitted]);

  const submitNow = () => commit(search);

  return (
    <Box sx={{ p: 3 }}>
      <TextField
        fullWidth
        placeholder={t('search.placeholder')}
        value={search}
        onChange={(event) => {
          const value = event.target.value;
          setSearch(value);
          // Clearing is the one immediate case: stop the mounted result loaders
          // now instead of leaving stale rows on screen for the debounce
          // interval. The URL follows once the empty input has settled.
          if (!value.trim()) {
            clearUrlPending.current = true;
            setSubmitted('');
          } else {
            clearUrlPending.current = false;
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') submitNow();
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
