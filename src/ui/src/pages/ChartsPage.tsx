/**
 * Curated release charts from `GET /api/v1/charts`.
 *
 * A chart is an ordered editorial collection of releases. Each item keeps the
 * printed artist/album and, when the item is linked to the catalog, exposes the
 * Release id so the row can open the release page.
 */

import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  List,
  ListItem,
  ListItemAvatar,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import { ArrowBack } from '@mui/icons-material';

import CoverArt from '../components/CoverArt';
import ErrorState from '../components/ErrorState';
import { useApiEffect } from '../hooks/useApiEffect';
import { getErrorMessage } from '../utils/errors';
import { melodeeApi } from '../melodee/api';
import { artworkUrlFor } from '../melodee/http';
import type { WireChartDetail, WireChartSummary } from '../melodee/wire';

export default function ChartsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [charts, setCharts] = useState<WireChartSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refetchToken, setRefetchToken] = useState(0);
  const [selected, setSelected] = useState<WireChartDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  useApiEffect(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const page = await melodeeApi.charts({ limit: 200 }, signal);
        if (signal.aborted) return;
        setCharts(page.items);
      } catch (cause) {
        if (signal.aborted) return;
        setError(getErrorMessage(cause, t('charts.loadError', 'Failed to load charts.')));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [refetchToken, t],
  );

  const openChart = useCallback(
    async (slug: string) => {
      setDetailLoading(true);
      setDetailError(null);
      try {
        setSelected(await melodeeApi.chart(slug));
      } catch (cause) {
        setDetailError(getErrorMessage(cause, t('charts.detailError', 'Failed to load chart.')));
      } finally {
        setDetailLoading(false);
      }
    },
    [t],
  );

  const header = (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 3 }}>
      <Typography variant="h4">{t('nav.charts')}</Typography>
    </Box>
  );

  if (error) {
    return (
      <Box>
        {header}
        <ErrorState message={error} onRetry={() => setRefetchToken((token) => token + 1)} fullPage={false} />
      </Box>
    );
  }

  if (selected) {
    return (
      <Box>
        <Button startIcon={<ArrowBack />} onClick={() => setSelected(null)} sx={{ mb: 2 }}>
          {t('charts.backToCharts', 'All charts')}
        </Button>
        <Typography variant="h4" gutterBottom>
          {selected.title}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: 'wrap' }}>
          {selected.year && <Chip size="small" label={selected.year} />}
          {selected.sourceName && <Chip size="small" label={selected.sourceName} variant="outlined" />}
          <Chip
            size="small"
            variant="outlined"
            label={t('charts.itemCount', { total: selected.itemCount })}
          />
        </Stack>
        {selected.description && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {selected.description}
          </Typography>
        )}

        {detailLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
            <CircularProgress />
          </Box>
        ) : detailError ? (
          <ErrorState message={detailError} onRetry={() => void openChart(selected.slug)} fullPage={false} />
        ) : (
          <List>
            {selected.items.map((item) => (
              <ListItem
                key={item.rank}
                sx={{ cursor: item.releaseId ? 'pointer' : 'default' }}
                onClick={() => item.releaseId && navigate(`/albums/${item.releaseId}`)}
                secondaryAction={
                  item.releaseId ? (
                    <Button size="small" onClick={() => navigate(`/albums/${item.releaseId}`)}>
                      {t('charts.openRelease', 'Open release')}
                    </Button>
                  ) : undefined
                }
              >
                <ListItemAvatar>
                  <CoverArt
                    src={artworkUrlFor(item.artworkUrl) ?? undefined}
                    alt={item.albumTitle}
                    size={56}
                    kind="album"
                  />
                </ListItemAvatar>
                <ListItemText
                  slotProps={{ primary: { component: 'div' }, secondary: { component: 'div' } }}
                  primary={
                    <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                      #{item.rank} {item.albumTitle}
                    </Typography>
                  }
                  secondary={
                    <Typography variant="body2" color="text.secondary">
                      {item.artistName}
                      {item.releaseYear ? ` · ${item.releaseYear}` : ''}
                    </Typography>
                  }
                />
              </ListItem>
            ))}
          </List>
        )}
      </Box>
    );
  }

  return (
    <Box>
      {header}
      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
          <CircularProgress />
        </Box>
      ) : charts.length === 0 ? (
        <Typography color="text.secondary">{t('charts.noCharts')}</Typography>
      ) : (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
          {charts.map((chart) => (
            <Card
              key={chart.slug}
              sx={{ width: 300, cursor: 'pointer', display: 'flex', flexDirection: 'column' }}
              onClick={() => void openChart(chart.slug)}
            >
              <CardContent sx={{ flexGrow: 1 }}>
                <Typography variant="h6" gutterBottom>
                  {chart.title}
                </Typography>
                <Stack direction="row" spacing={1} sx={{ mb: 1, flexWrap: 'wrap' }}>
                  {chart.year && <Chip size="small" label={chart.year} />}
                  {chart.sourceName && <Chip size="small" label={chart.sourceName} variant="outlined" />}
                  <Chip
                    size="small"
                    variant="outlined"
                    label={t('charts.itemCount', { total: chart.itemCount })}
                  />
                </Stack>
                {chart.description && (
                  <Typography variant="body2" color="text.secondary">
                    {chart.description}
                  </Typography>
                )}
              </CardContent>
            </Card>
          ))}
        </Box>
      )}
    </Box>
  );
}
