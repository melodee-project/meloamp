/**
 * App.test.tsx - Core application tests
 * Tests authentication flow, navigation, and basic app rendering
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { setupApiMock, cleanupApiMock, getMockApi } from './test/apiMock';
import { relayJson, setupRelayFetchMock } from './test/relayFetchMock';
import { setupAuthenticatedUser, clearAuthentication } from './test/testUtils';
import App from './App';
import { updateUserSettings } from './settings';
import { clearSession, isAuthenticated } from './melodee/session';


// Setup and teardown for each test
beforeEach(() => {
  setupApiMock();
  clearAuthentication();
  window.history.replaceState({}, '', '/');
});

afterEach(() => {
  cleanupApiMock();
  clearAuthentication();
});

describe('App Authentication', () => {
  test('shows the server step when no Melodee server is configured', async () => {
    render(<App />);

    expect(await screen.findByLabelText(/server address/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /connect/i })).toBeInTheDocument();
    // Nothing behind the gate renders, so no catalog chrome appears.
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });

  test('shows the sign-in step when the server is configured but no credential exists', async () => {
    localStorage.setItem('melodee.serverUrl', 'https://melodee.example.test');
    render(<App />);

    expect(await screen.findByText(/sign in to melodee/i, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText('WQRS-4DP2')).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });

  test('renders the app once a device credential is present', async () => {
    setupAuthenticatedUser();
    render(<App />);

    await screen.findByRole('banner');
    expect(screen.getByRole('link', { name: /dashboard/i })).toBeInTheDocument();
  });

  // A refused bearer is dropped by the transport (covered in api.test.ts); here
  // the question is what the app does when the session store empties underneath
  // it: the application must come down and the sign-in step must take over.
  test('returns to the sign-in step when the credential is lost', async () => {
    setupAuthenticatedUser();
    render(<App />);

    await screen.findByRole('banner');
    act(() => clearSession());

    expect(await screen.findByText(/sign in to melodee/i)).toBeInTheDocument();
    expect(screen.getByText('WQRS-4DP2')).toBeInTheDocument();
    expect(isAuthenticated()).toBe(false);
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });

  test('signing out from the connection page forgets the server and returns to server selection', async () => {
    setupAuthenticatedUser();
    window.history.replaceState({}, '', '/melodee');
    render(<App />);

    const signOut = await screen.findByRole('button', { name: /sign out/i });
    fireEvent.click(signOut);

    // Signing out is also a "leave this server": the gate must not hold the old
    // address, otherwise it would start a new device grant for it immediately.
    expect(await screen.findByText(/which melodee server/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/server address/i)).toHaveValue('');
    expect(localStorage.getItem('melodee.serverUrl')).toBeNull();
    expect(isAuthenticated()).toBe(false);
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });

  test('signing out from the sidebar allows choosing a different server', async () => {
    setupAuthenticatedUser();
    render(<App />);

    await screen.findByRole('banner');
    fireEvent.click(screen.getByRole('button', { name: /log out/i }));

    const address = await screen.findByLabelText(/server address/i);
    expect(address).toHaveValue('');
    expect(localStorage.getItem('melodee.serverUrl')).toBeNull();
    expect(isAuthenticated()).toBe(false);

    // The fresh selection is a real choice, not the old address re-applied.
    fireEvent.change(address, { target: { value: 'https://another.example.test' } });
    fireEvent.click(screen.getByRole('button', { name: /connect/i }));

    expect(await screen.findByText(/sign in to melodee/i)).toBeInTheDocument();
    expect(screen.getByText(/another\.example\.test/)).toBeInTheDocument();
    expect(localStorage.getItem('melodee.serverUrl')).toBe('https://another.example.test/');
  });

  test('a server url the relay rejects keeps the app on the server step', async () => {
    const mock = getMockApi();
    mock.onPost('/relay/configure').reply(400, { error: { code: 'invalid_server_url', message: 'nope' } });

    render(<App />);

    fireEvent.change(await screen.findByLabelText(/server address/i), {
      target: { value: 'not-a-url' },
    });
    fireEvent.click(screen.getByRole('button', { name: /connect/i }));

    expect(await screen.findByText(/enter a server address/i)).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });
});

describe('App Navigation', () => {
  beforeEach(() => {
    setupAuthenticatedUser();
  });

  test('renders MeloAmp logo and title', async () => {
    render(<App />);

    expect(await screen.findByAltText(/meloamp logo/i)).toBeInTheDocument();
    expect(screen.getByText('MeloAmp')).toBeInTheDocument();
  });

  test('propagates theme changes to the document and app chrome', async () => {
    localStorage.setItem('userSettings', JSON.stringify({ theme: 'classic', mode: 'light' }));
    render(<App />);

    expect(await screen.findByRole('banner')).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe('classic');

    act(() => {
      updateUserSettings({ theme: 'retroWave', mode: 'dark' });
    });

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('retroWave');
    });
    expect(document.documentElement.dataset.themeMode).toBe('dark');

    const header = screen.getByRole('banner');
    expect(getComputedStyle(header).backgroundColor).toBe('rgb(45, 0, 54)');
  });

  test('renders main navigation links', async () => {
    render(<App />);
    
    await waitFor(() => {
      expect(screen.getByRole('link', { name: /dashboard/i })).toBeInTheDocument();
    });
    
    const navLinks = ['dashboard', 'artists', 'releases', 'playlists', 'tracks'];
    for (const linkName of navLinks) {
      const pattern = new RegExp(`^${linkName}$`, 'i');
      expect(screen.getByRole('link', { name: pattern })).toBeInTheDocument();
    }
  });

  test('renders search input in top bar', async () => {
    render(<App />);
    
    await waitFor(() => {
      expect(screen.getByPlaceholderText(/search/i)).toBeInTheDocument();
    });
  });

  test('edits and clears the top search while on the search page', async () => {
    window.history.replaceState({}, '', '/search?q=old');
    render(<App />);
    const header = await screen.findByRole('banner');
    const input = within(header).getByRole('textbox');
    fireEvent.change(input, { target: { value: 'new' } });
    expect(input).toHaveValue('new');
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(window.location.search).toBe('?q=new'));
    const pageInput = screen.getAllByPlaceholderText(/search artists/i).find(element => element !== input)!;
    await waitFor(() => expect(pageInput).toHaveValue('new'));
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(pageInput).toHaveValue('');
  });

  test('navigates to the search page once the top search settles', async () => {
    setupAuthenticatedUser();
    render(<App />);
    const header = await screen.findByRole('banner');
    const input = within(header).getByRole('textbox');

    fireEvent.change(input, { target: { value: 'a' } });
    fireEvent.change(input, { target: { value: 'am' } });
    fireEvent.change(input, { target: { value: 'amo' } });
    fireEvent.change(input, { target: { value: 'amon' } });

    await waitFor(() => expect(window.location.search).toBe('?q=amon'));
  });

  test('renders theme toggle button', async () => {
    render(<App />);
    
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /toggle light\/dark mode/i })).toBeInTheDocument();
    });
  });

  test('renders queue link', async () => {
    render(<App />);
    
    await waitFor(() => {
      expect(screen.getByRole('link', { name: /queue/i })).toBeInTheDocument();
    });
  });
});

describe('App Error Handling', () => {
  test('handles API errors gracefully during dashboard load', async () => {
    setupAuthenticatedUser();

    // The dashboard now reads the native catalog; fail that read.
    setupRelayFetchMock({
      'GET /artists': () => relayJson(500, { error: { code: 'internal', message: 'Server Error' } }),
    });

    render(<App />);

    // App should still render with error message displayed
    await waitFor(() => {
      expect(screen.getByText(/error/i)).toBeInTheDocument();
    });

    // Navigation should still work
    expect(screen.getByRole('link', { name: /dashboard/i })).toBeInTheDocument();
  });
});
