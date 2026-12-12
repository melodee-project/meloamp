import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import BrowseSongs from '../pages/BrowseSongs';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { setupApiMock, cleanupApiMock } from '../test/apiMock';
import * as testUtils from '../test/testUtils';

const theme = createTheme({ palette: { mode: 'light' } });

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <I18nextProvider i18n={testUtils.testI18n}>
      <ThemeProvider theme={theme}>
        <MemoryRouter>
          {ui}
        </MemoryRouter>
      </ThemeProvider>
    </I18nextProvider>
  );
}

describe('BrowseSongs', () => {
  beforeEach(() => {
    setupApiMock();
  });

  afterEach(() => {
    cleanupApiMock();
  });

  test('renders page title', async () => {
    renderWithProviders(<BrowseSongs />);
    await testUtils.waitFor(() => {
      expect(screen.getByText('Tracks')).toBeInTheDocument();
    });
  });

  test('renders the Track list', async () => {
    renderWithProviders(<BrowseSongs />);
    expect(await screen.findByText('Song One')).toBeInTheDocument();
  });

  test('shows durations without inventing a Release position', async () => {
    renderWithProviders(<BrowseSongs />);
    expect(await screen.findByText('3:00')).toBeInTheDocument();
    expect(screen.getByText('3:20')).toBeInTheDocument();
    // A bare `Track` summary has no track number; never render `#0` or `#1`.
    expect(screen.queryByText(/#[0-9]\b/)).not.toBeInTheDocument();
  });

  test('omits the number when a bare Track has no Release position', async () => {
    setupRelayFetchMock({
      'GET /tracks': () => relayJson(200, {
        items: [{ id: 'track-1', title: 'Bare Track', durationMs: 180_000, favorite: false }],
        nextCursor: null,
      }),
    });
    renderWithProviders(<BrowseSongs />);
    expect(await screen.findByText('Bare Track')).toBeInTheDocument();
    expect(screen.queryByText(/#0\b/)).not.toBeInTheDocument();
    expect(screen.getByText('3:00')).toBeInTheDocument();
  });
});