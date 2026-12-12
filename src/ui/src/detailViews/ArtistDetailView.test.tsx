import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { ThemeProvider, createTheme } from '@mui/material';
import ArtistDetailView from './ArtistDetailView';
import { setupApiMock, cleanupApiMock } from '../test/apiMock';
import { MOCK_ARTIST_DETAIL } from '../test/melodeeFixtures';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { testI18n } from '../test/testUtils';

const theme = createTheme({ palette: { mode: 'light' } });

const renderWithProviders = (ui: React.ReactElement, { route = '/' } = {}) => render(
  <I18nextProvider i18n={testI18n}>
    <ThemeProvider theme={theme}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/artists/:id" element={ui} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>
  </I18nextProvider>
);

describe('ArtistDetailView', () => {
  beforeEach(() => {
    setupApiMock();
  });

  afterEach(() => {
    cleanupApiMock();
  });

  test('shows loading state initially', async () => {
    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    await screen.findAllByText('Artist One');
  });

  test('shows artist name after loading', async () => {
    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });
    expect((await screen.findAllByText('Artist One')).length).toBeGreaterThan(0);
  });

  test('displays the Releases section', async () => {
    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });
    await waitFor(() => {
      expect(screen.getByText('Releases')).toBeInTheDocument();
    });
  });

  test('initializes the controls from the nested listenerState without a state request', async () => {
    const relay = setupRelayFetchMock({
      'GET /artists/artist-1': () =>
        relayJson(200, {
          ...MOCK_ARTIST_DETAIL,
          listenerState: { favorite: true, rating: 2, disliked: true, pinned: true },
        }),
    });

    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });

    await screen.findAllByText('Artist One');
    const controls = screen.getByRole('group', { name: 'Listener controls' });
    expect(within(controls).getByRole('button', { name: 'Unfavorite' })).toBeInTheDocument();
    expect(within(controls).getByRole('button', { name: 'Remove Dislike' })).toBeInTheDocument();
    expect(within(controls).getByRole('button', { name: 'Unpin' })).toBeInTheDocument();
    expect(within(controls).getByRole('radio', { name: '2 Stars' })).toBeChecked();
    expect(relay.requests.filter((request) => request.path.includes('/listener-state'))).toEqual([]);
  });

  test('mutations call the artist listener routes', async () => {
    const relay = setupRelayFetchMock({
      'GET /artists/artist-1': () =>
        relayJson(200, {
          ...MOCK_ARTIST_DETAIL,
          listenerState: { favorite: true, rating: 2, disliked: true, pinned: true },
        }),
    });

    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });
    await screen.findAllByText('Artist One');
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

    fireEvent.click(within(controls).getByRole('radio', { name: '5 Stars' }));
    await waitFor(() => expect(within(controls).getByRole('radio', { name: '5 Stars' })).toBeChecked());

    expect(relay.requests).toEqual(expect.arrayContaining([
      expect.objectContaining({ method: 'DELETE', path: expect.stringMatching(/\/artists\/artist-1\/favorite$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/artists\/artist-1\/favorite$/) }),
      expect.objectContaining({ method: 'DELETE', path: expect.stringMatching(/\/artists\/artist-1\/dislike$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/artists\/artist-1\/dislike$/) }),
      expect.objectContaining({ method: 'DELETE', path: expect.stringMatching(/\/artists\/artist-1\/pin$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/artists\/artist-1\/pin$/) }),
      expect.objectContaining({ method: 'PUT', path: expect.stringMatching(/\/artists\/artist-1\/rating$/), body: { rating: 5 } }),
    ]));
  });

  test('surfaces a failed mutation and keeps the previous state', async () => {
    setupRelayFetchMock({
      'GET /artists/artist-1': () => relayJson(200, MOCK_ARTIST_DETAIL),
      'PUT /artists/artist-1/favorite': () =>
        relayJson(500, { error: { code: 'internal_error', message: 'Favorites are unavailable.' } }),
    });

    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });
    await screen.findAllByText('Artist One');
    const controls = screen.getByRole('group', { name: 'Listener controls' });

    fireEvent.click(within(controls).getByRole('button', { name: 'Favorite' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Favorites are unavailable.');
    expect(within(controls).getByRole('button', { name: 'Favorite' })).toBeInTheDocument();
  });

  test('does not invent Track totals on bare Release summaries', async () => {
    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });
    expect(await screen.findByText('Album One')).toBeInTheDocument();
    // `Release` summaries carry no `trackCount`/`totalDurationMs` in 1.7.0.
    expect(screen.queryByText(/2 tracks/)).not.toBeInTheDocument();
    expect(screen.queryByText(/6:20/)).not.toBeInTheDocument();
    expect(screen.queryByText(/0 songs/i)).not.toBeInTheDocument();
  });

  test('does not show a favorite heart for a bare Release summary', async () => {
    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });
    expect(await screen.findByText('Album One')).toBeInTheDocument();
    // Favorite state lives on `ReleaseDetail.listenerState`, not the summary.
    expect(screen.queryByRole('img', { name: 'Favorite release' })).not.toBeInTheDocument();
  });

  const relationship = (overrides: Record<string, unknown> = {}) => ({
    id: 'relationship-1',
    direction: 'outgoing',
    relationshipType: 'member_of',
    label: 'Member of',
    sourceArtistId: 'artist-1',
    targetArtistId: 'artist-2',
    relatedArtistId: 'artist-2',
    relatedArtistName: 'Related Artist',
    relatedArtistRetired: false,
    ended: true,
    verificationStatus: 'verified',
    startYear: 1989,
    endYear: 1997,
    createdAtMillis: 1,
    updatedAtMillis: 2,
    ...overrides,
  });

  test('renders verified relationships with label, dates and a link to the related Artist', async () => {
    const relay = setupRelayFetchMock({
      'GET /artists/artist-1': () => relayJson(200, MOCK_ARTIST_DETAIL),
      'GET /artists/artist-1/relationships': () => relayJson(200, { items: [relationship()] }),
      'GET /artists/artist-2': () =>
        relayJson(200, { ...MOCK_ARTIST_DETAIL, id: 'artist-2', name: 'Related Artist Detail' }),
    });

    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });

    expect(await screen.findByText('Related Artists')).toBeInTheDocument();
    expect(screen.getByText('Related Artist')).toBeInTheDocument();
    expect(screen.getByText(/Member of · 1989–1997/)).toBeInTheDocument();
    expect(relay.requests.some((request) => request.path.includes('/artists/artist-1/relationships'))).toBe(true);

    fireEvent.click(screen.getByText('Related Artist'));
    expect(await screen.findByText('Related Artist Detail')).toBeInTheDocument();
  });

  test('marks a retired related Artist and does not navigate to it', async () => {
    const relay = setupRelayFetchMock({
      'GET /artists/artist-1': () => relayJson(200, MOCK_ARTIST_DETAIL),
      'GET /artists/artist-1/relationships': () =>
        relayJson(200, { items: [relationship({ relatedArtistRetired: true })] }),
    });

    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });

    expect(await screen.findByText('Related Artists')).toBeInTheDocument();
    expect(screen.getByText('Retired')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Related Artist'));
    expect(screen.getAllByText('Artist One').length).toBeGreaterThan(0);
    expect(relay.requests.some((request) => request.path.includes('/artists/artist-2'))).toBe(false);
  });

  test('shows an ongoing relationship as "present" and falls back to the localised type', async () => {
    setupRelayFetchMock({
      'GET /artists/artist-1': () => relayJson(200, MOCK_ARTIST_DETAIL),
      'GET /artists/artist-1/relationships': () =>
        relayJson(200, {
          items: [
            relationship({
              label: '',
              relationshipType: 'collaborates_with',
              ended: false,
              startYear: 2001,
              endYear: undefined,
              notes: 'Several albums together',
            }),
          ],
        }),
    });

    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });

    expect(await screen.findByText(/Collaborates with · 2001–present · Several albums together/)).toBeInTheDocument();
  });

  test('hides the Related Artists section when the server returns none', async () => {
    setupRelayFetchMock({
      'GET /artists/artist-1': () => relayJson(200, MOCK_ARTIST_DETAIL),
      'GET /artists/artist-1/relationships': () => relayJson(200, { items: [] }),
    });

    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });

    expect((await screen.findAllByText('Artist One')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Related Artists')).not.toBeInTheDocument();
  });

  test.each([404, 500])('keeps the Artist page usable when relationships answer %s', async (status) => {
    setupRelayFetchMock({
      'GET /artists/artist-1': () => relayJson(200, MOCK_ARTIST_DETAIL),
      'GET /artists/artist-1/relationships': () =>
        relayJson(status, { error: { code: 'relationships_unavailable', message: 'Unavailable' } }),
    });

    renderWithProviders(<ArtistDetailView />, { route: '/artists/artist-1' });

    expect((await screen.findAllByText('Artist One')).length).toBeGreaterThan(0);
    expect(screen.getByText('Album One')).toBeInTheDocument();
    expect(screen.queryByText('Related Artists')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
