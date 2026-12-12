import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import PlaylistCard from './PlaylistCard';
import { createMockPlaylist } from '../test/testUtils';
import * as testUtils from '../test/testUtils';

const theme = createTheme({ palette: { mode: 'light' } });

const { mockNavigate } = vi.hoisted(() => ({ mockNavigate: vi.fn() }));
vi.mock('react-router-dom', async () => ({
  ...(await vi.importActual<typeof import('react-router-dom')>('react-router-dom')),
  useNavigate: () => mockNavigate,
}));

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

describe('PlaylistCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('renders playlist name', () => {
    const playlist = createMockPlaylist({ name: 'My Mix' });
    renderWithProviders(<PlaylistCard playlist={playlist} />);
    expect(screen.getByText('My Mix')).toBeInTheDocument();
  });

  test('renders song count', () => {
    const playlist = createMockPlaylist({ name: 'Test Playlist', songCount: 25 });
    renderWithProviders(<PlaylistCard playlist={playlist} />);
    expect(screen.getByText('Test Playlist')).toBeInTheDocument();
    expect(screen.getByText('25 tracks | 2:00:00')).toBeInTheDocument();
  });

  test('omits an empty duration instead of leaving a dangling separator', () => {
    const playlist = createMockPlaylist({ songCount: 3, durationFormatted: '' });
    renderWithProviders(<PlaylistCard playlist={playlist} />);
    expect(screen.getByText('3 tracks')).toBeInTheDocument();
  });

  test('does not claim a track count for a dynamic playlist', () => {
    const playlist = createMockPlaylist({ name: 'Smart Mix', kind: 'dynamic', songCount: 0 });
    renderWithProviders(<PlaylistCard playlist={playlist} />);
    expect(screen.getByText('Smart playlist')).toBeInTheDocument();
    expect(screen.queryByText(/0 tracks/)).not.toBeInTheDocument();
  });

  test('shows playlist thumbnail', () => {
    const playlist = createMockPlaylist({ name: 'Test Playlist', thumbnailUrl: 'https://example.com/thumb.jpg' });
    renderWithProviders(<PlaylistCard playlist={playlist} />);
    const img = screen.getByRole('img');
    expect(img).toBeInTheDocument();
  });
});