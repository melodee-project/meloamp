import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import BrowseAlbums from '../pages/BrowseAlbums';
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

describe('BrowseAlbums', () => {
  beforeEach(() => {
    setupApiMock();
  });

  afterEach(() => {
    cleanupApiMock();
  });

  test('renders page title', async () => {
    renderWithProviders(<BrowseAlbums />);
    await testUtils.waitFor(() => {
      expect(screen.getByText('Releases')).toBeInTheDocument();
    });
  });

  test('renders bare Release summaries without inventing totals', async () => {
    renderWithProviders(<BrowseAlbums />);
    expect(await screen.findByText('Album One')).toBeInTheDocument();
    expect(screen.getByText('Album Two')).toBeInTheDocument();
    // Melodee 1.7.0's `Release` summary publishes no Track count or duration;
    // the card must omit the line rather than claim "0 tracks".
    expect(screen.queryByText(/2 tracks/)).not.toBeInTheDocument();
    expect(screen.queryByText(/6:20/)).not.toBeInTheDocument();
    expect(screen.queryByText(/0 track/i)).not.toBeInTheDocument();
  });
});