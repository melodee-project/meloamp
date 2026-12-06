import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { ThemeProvider, createTheme } from '@mui/material';
import SongDetailView from './SongDetailView';
import { setupApiMock, cleanupApiMock } from '../test/apiMock';
import { MOCK_TRACK_DETAIL } from '../test/melodeeFixtures';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { testI18n } from '../test/testUtils';

const theme = createTheme({ palette: { mode: 'light' } });

const renderWithProviders = (ui: React.ReactElement, { route = '/' } = {}) => render(
  <I18nextProvider i18n={testI18n}>
    <ThemeProvider theme={theme}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/songs/:id" element={ui} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>
  </I18nextProvider>
);

describe('SongDetailView', () => {
  beforeEach(() => {
    setupApiMock();
  });

  afterEach(() => {
    cleanupApiMock();
  });

  test('shows loading state initially', async () => {
    renderWithProviders(<SongDetailView />, { route: '/songs/track-1' });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    await screen.findByText('Song One');
  });

  test('shows song title after loading', async () => {
    renderWithProviders(<SongDetailView />, { route: '/songs/track-1' });
    await waitFor(() => {
      expect(screen.getByText('Song One')).toBeInTheDocument();
    });
  });

  test('initializes favorite, rating, dislike and pin from nested listenerState without a state request', async () => {
    const relay = setupRelayFetchMock({
      'GET /tracks/track-1': () =>
        relayJson(200, {
          ...MOCK_TRACK_DETAIL,
          listenerState: { favorite: true, rating: 3, disliked: true, pinned: true },
        }),
    });

    renderWithProviders(<SongDetailView />, { route: '/songs/track-1' });

    expect(await screen.findByText('Song One')).toBeInTheDocument();
    const controls = screen.getByRole('group', { name: 'Listener controls' });
    expect(within(controls).getByRole('button', { name: 'Unfavorite' })).toBeInTheDocument();
    expect(within(controls).getByRole('button', { name: 'Remove Dislike' })).toBeInTheDocument();
    expect(within(controls).getByRole('button', { name: 'Unpin' })).toBeInTheDocument();
    expect(within(controls).getByRole('radio', { name: '3 Stars' })).toBeChecked();
    expect(relay.requests.filter((request) => request.path.includes('/listener-state'))).toEqual([]);
  });

  test('mutations call the track listener routes', async () => {
    const relay = setupRelayFetchMock({
      'GET /tracks/track-1': () =>
        relayJson(200, {
          ...MOCK_TRACK_DETAIL,
          listenerState: { favorite: true, rating: 3, disliked: true, pinned: true },
        }),
    });

    renderWithProviders(<SongDetailView />, { route: '/songs/track-1' });
    await screen.findByText('Song One');
    const controls = screen.getByRole('group', { name: 'Listener controls' });

    fireEvent.click(within(controls).getByRole('button', { name: 'Unfavorite' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Favorite' })).toBeInTheDocument());
    fireEvent.click(within(controls).getByRole('button', { name: 'Favorite' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Unfavorite' })).toBeInTheDocument());

    fireEvent.click(within(controls).getByRole('button', { name: 'Remove Dislike' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Dislike' })).toBeInTheDocument());
    fireEvent.click(within(controls).getByRole('button', { name: 'Dislike' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Remove Dislike' })).toBeInTheDocument());

    fireEvent.click(within(controls).getByRole('button', { name: 'Unpin' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Pin' })).toBeInTheDocument());
    fireEvent.click(within(controls).getByRole('button', { name: 'Pin' }));
    await waitFor(() => expect(within(controls).getByRole('button', { name: 'Unpin' })).toBeInTheDocument());

    fireEvent.click(within(controls).getByRole('radio', { name: '4 Stars' }));
    await waitFor(() => expect(within(controls).getByRole('radio', { name: '4 Stars' })).toBeChecked());

    expect(relay.requests).toEqual(expect.arrayContaining([
      expect.objectContaining({ method: 'DELETE', path: expect.stringMatching(/\/tracks\/track-1\/favorite$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/tracks\/track-1\/favorite$/) }),
      expect.objectContaining({ method: 'DELETE', path: expect.stringMatching(/\/tracks\/track-1\/dislike$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/tracks\/track-1\/dislike$/) }),
      expect.objectContaining({ method: 'DELETE', path: expect.stringMatching(/\/tracks\/track-1\/pin$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/tracks\/track-1\/pin$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/tracks\/track-1\/rating$/), body: { rating: 4 } }),
    ]));
  });
});
