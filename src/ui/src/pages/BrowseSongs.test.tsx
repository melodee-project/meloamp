import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import BrowseSongs from '../pages/BrowseSongs';
import { melodeeApi } from '../melodee/api';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { setupApiMock, cleanupApiMock } from '../test/apiMock';
import * as testUtils from '../test/testUtils';
import { afterEach, vi } from 'vitest';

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
    vi.restoreAllMocks();
  });

  test('sends only contract-valid sort fields and the chosen direction', async () => {
    const spy = vi.spyOn(melodeeApi, 'tracks').mockResolvedValue({ items: [] });
    renderWithProviders(<BrowseSongs />);
    await testUtils.waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort: 'title', direction: 'asc' }),
      expect.anything(),
    );

    const choose = async (label: string) => {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sort by' }));
      fireEvent.click(await screen.findByRole('option', { name: label }));
    };

    await choose('Artist');
    await testUtils.waitFor(() =>
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: 'artist', direction: 'asc' }),
        expect.anything(),
      ),
    );
    await choose('Release');
    await testUtils.waitFor(() =>
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: 'release', direction: 'asc' }),
        expect.anything(),
      ),
    );
    await choose('Year');
    await testUtils.waitFor(() =>
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: 'year', direction: 'asc' }),
        expect.anything(),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Toggle sort direction' }));
    await testUtils.waitFor(() =>
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: 'year', direction: 'desc' }),
        expect.anything(),
      ),
    );

    const sent = spy.mock.calls.map(([params]) => params?.sort);
    expect(sent).not.toContain('album');
    expect(sent).not.toContain('duration');
    expect(sent).not.toContain('genre');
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